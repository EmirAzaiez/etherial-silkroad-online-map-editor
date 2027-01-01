// @ts-nocheck
import * as THREE from 'three';
import { applyNavmeshPlane, sampleTerrainHeight } from '@/shared/game/engine/terrain-triangulation';

function disposeGroup(group, scene) {
    scene.remove(group);
    group.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
    });
}

export function clearNavmeshOverlays(runtime, scene) {
    for (const [, group] of runtime.navmeshOverlays) {
        disposeGroup(group, scene);
    }
    runtime.navmeshOverlays.clear();
}

export function clearBridgeWarningMarkers(runtime, scene) {
    if (runtime.bridgeWarningMarkers) {
        disposeGroup(runtime.bridgeWarningMarkers, scene);
        runtime.bridgeWarningMarkers = null;
    }
}

export function updateNavmeshOverlays(runtime, { scene, loader }) {
    if (!runtime.navmeshEnabled) {
        clearNavmeshOverlays(runtime, scene);
        clearBridgeWarningMarkers(runtime, scene);
        return;
    }

    for (const [key, group] of runtime.navmeshOverlays) {
        const data = loader.loadedRegions.get(key);
        // Stale too once a save has regenerated and reloaded the region's navmesh.
        if (data && data.nvmData === group.userData.nvmData && data.terrain === group.userData.terrain) continue;
        disposeGroup(group, scene);
        runtime.navmeshOverlays.delete(key);
    }

    for (const [key, data] of loader.loadedRegions) {
        if (runtime.navmeshOverlays.has(key) || !data.nvmData || !data.terrain) continue;
        const group = buildNavmeshOverlay(data.nvmData, data.terrain);
        group.userData.nvmData = data.nvmData;
        group.userData.terrain = data.terrain;
        scene.add(group);
        runtime.navmeshOverlays.set(key, group);
    }

    // Disconnected-bridge warning markers — rebuilt every refresh from the last
    // save's diagnostics so they track the current state without per-region caching.
    clearBridgeWarningMarkers(runtime, scene);
    const markers = buildBridgeWarningMarkers(loader);
    if (markers) {
        scene.add(markers);
        runtime.bridgeWarningMarkers = markers;
    }
}

// reason → marker colour. islanded (can't get on at all) is the loud one.
const ISLANDED_COLOR = [1.0, 0.27, 0.27]; // red
const ONE_SIDED_COLOR = [0.91, 0.77, 0.28]; // gold

function buildBridgeWarningMarkers(loader) {
    const warnings = loader.bridgeWarnings;
    if (!Array.isArray(warnings) || warnings.length === 0) return null;

    const positions = [];
    const colors = [];
    for (const w of warnings) {
        const region = loader.loadedRegions.get(`${w.rx},${w.ry}`);
        if (!region || !region.terrain) continue; // region not in view → can't place
        const terrainMesh = region.terrain;
        const { toWorldX, toWorldZ } = createWorldTransformers(terrainMesh);
        const sampleHeight = createHeightSampler(terrainMesh, 12, region.nvmData);
        positions.push(toWorldX(w.posX), sampleHeight(w.posX, w.posZ), toWorldZ(w.posZ));
        const c = w.reason === 'one-sided' ? ONE_SIDED_COLOR : ISLANDED_COLOR;
        colors.push(c[0], c[1], c[2]);
    }
    if (positions.length === 0) return null;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));

    const material = new THREE.PointsMaterial({
        size: 16,
        sizeAttenuation: false,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
    });

    const points = new THREE.Points(geometry, material);
    points.renderOrder = 999;
    points.frustumCulled = false;
    points.raycast = () => {};

    const group = new THREE.Group();
    group.add(points);
    return group;
}

// Height as the game reads it (checkerboard triangles, lifted onto ice planes
// when the region's .nvm is given).
function createHeightSampler(terrainMesh, offset, nvmData = null) {
    const posAttr = terrainMesh.geometry.attributes.position;
    const heightAt = (gx, gz) => posAttr.getY(gz * 97 + gx);

    return (nvmX, nvmZ) => {
        const y = sampleTerrainHeight(heightAt, nvmX, nvmZ);
        return applyNavmeshPlane(y, nvmX, nvmZ, nvmData?.planeType, nvmData?.planeHeight) + offset;
    };
}

function createWorldTransformers(terrainMesh) {
    const tx = terrainMesh.position.x;
    const tz = terrainMesh.position.z;

    return {
        toWorldX: (nvmX) => tx + 960 - nvmX,
        toWorldZ: (nvmZ) => tz + nvmZ - 960,
    };
}

function buildCellMesh(nvmData, toWorldX, toWorldZ, sampleHeight) {
    const { cells, openCellCount } = nvmData;
    if (cells.length === 0) return null;

    const vertCount = cells.length * 4;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices = new Uint32Array(cells.length * 6);

    for (let i = 0; i < cells.length; i += 1) {
        const cell = cells[i];
        const walkable = i < openCellCount;
        const r = walkable ? 0.2 : 0.9;
        const g = walkable ? 0.8 : 0.2;
        const b = walkable ? 0.3 : 0.2;

        const x0 = toWorldX(cell.max.x);
        const x1 = toWorldX(cell.min.x);
        const z0 = toWorldZ(cell.min.z);
        const z1 = toWorldZ(cell.max.z);

        const vi = i * 4;
        positions[vi * 3] = x0;
        positions[vi * 3 + 1] = sampleHeight(cell.max.x, cell.min.z);
        positions[vi * 3 + 2] = z0;
        positions[(vi + 1) * 3] = x1;
        positions[(vi + 1) * 3 + 1] = sampleHeight(cell.min.x, cell.min.z);
        positions[(vi + 1) * 3 + 2] = z0;
        positions[(vi + 2) * 3] = x1;
        positions[(vi + 2) * 3 + 1] = sampleHeight(cell.min.x, cell.max.z);
        positions[(vi + 2) * 3 + 2] = z1;
        positions[(vi + 3) * 3] = x0;
        positions[(vi + 3) * 3 + 1] = sampleHeight(cell.max.x, cell.max.z);
        positions[(vi + 3) * 3 + 2] = z1;

        for (let j = 0; j < 4; j += 1) {
            colors[(vi + j) * 3] = r;
            colors[(vi + j) * 3 + 1] = g;
            colors[(vi + j) * 3 + 2] = b;
        }

        const ii = i * 6;
        indices[ii] = vi;
        indices[ii + 1] = vi + 1;
        indices[ii + 2] = vi + 2;
        indices[ii + 3] = vi;
        indices[ii + 4] = vi + 2;
        indices[ii + 5] = vi + 3;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    const material = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.25,
        depthTest: false,
        side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 998;
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    return mesh;
}

function buildLineSegments(edges, toWorldX, toWorldZ, sampleHeight, config) {
    if (edges.length === 0) return null;

    const positions = new Float32Array(edges.length * 2 * 3);
    const colors = new Float32Array(edges.length * 2 * 3);

    for (let i = 0; i < edges.length; i += 1) {
        const edge = edges[i];
        const vi = i * 6;
        positions[vi] = toWorldX(edge.min.x);
        positions[vi + 1] = sampleHeight(edge.min.x, edge.min.z);
        positions[vi + 2] = toWorldZ(edge.min.z);
        positions[vi + 3] = toWorldX(edge.max.x);
        positions[vi + 4] = sampleHeight(edge.max.x, edge.max.z);
        positions[vi + 5] = toWorldZ(edge.max.z);

        const color = config.getColor(edge);
        colors[vi] = color.r;
        colors[vi + 1] = color.g;
        colors[vi + 2] = color.b;
        colors[vi + 3] = color.r;
        colors[vi + 4] = color.g;
        colors[vi + 5] = color.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: config.opacity,
        depthTest: false,
    });

    const lines = new THREE.LineSegments(geometry, material);
    lines.renderOrder = 998;
    lines.frustumCulled = false;
    lines.raycast = () => {};
    return lines;
}

export function buildNavmeshOverlay(nvmData, terrainMesh) {
    const group = new THREE.Group();
    const { toWorldX, toWorldZ } = createWorldTransformers(terrainMesh);

    const cellMesh = buildCellMesh(nvmData, toWorldX, toWorldZ, createHeightSampler(terrainMesh, 3, nvmData));
    if (cellMesh) group.add(cellMesh);

    const internalLines = buildLineSegments(
        nvmData.internalEdges,
        toWorldX,
        toWorldZ,
        createHeightSampler(terrainMesh, 5, nvmData),
        {
            opacity: 0.6,
            getColor: (edge) => ((edge.flag & 2) !== 0 ? { r: 0.67, g: 0.27, b: 1.0 } : { r: 0.91, g: 0.77, b: 0.28 }),
        },
    );
    if (internalLines) group.add(internalLines);

    const globalLines = buildLineSegments(
        nvmData.globalEdges,
        toWorldX,
        toWorldZ,
        createHeightSampler(terrainMesh, 7, nvmData),
        {
            opacity: 0.8,
            getColor: (edge) => {
                const blocked = (edge.flag & 2) !== 0;
                const deadEnd = edge.regions && (edge.regions[0] === -1 || edge.regions[1] === -1);
                if (blocked) return { r: 0.67, g: 0.27, b: 1.0 };
                if (deadEnd) return { r: 1.0, g: 0.27, b: 0.27 };
                return { r: 0.28, g: 0.77, b: 0.91 };
            },
        },
    );
    if (globalLines) group.add(globalLines);

    return group;
}
