// @ts-nocheck
import * as THREE from 'three';
import {
    applyNavmeshPlane,
    isMainDiagonalTile,
    sampleTerrainHeight,
} from '@/shared/game/engine/terrain-triangulation';

function disposeTileOverlay(overlay, scene) {
    scene.remove(overlay.mesh);
    overlay.mesh.geometry.dispose();
    overlay.mesh.material.dispose();
}

function getWalkabilityColor(walkability) {
    return walkability === 2
        ? { r: 0.1, g: 0.95, b: 0.3 }
        : walkability === 1
          ? { r: 0.2, g: 0.8, b: 0.3 }
          : { r: 0.9, g: 0.2, b: 0.2 };
}

// Height as the game reads it (checkerboard triangles, lifted onto ice planes).
function createHeightSampler(terrainMesh, nvmTileSize, nvmData) {
    const posAttr = terrainMesh.geometry.attributes.position;
    const heightAt = (gx, gz) => posAttr.getY(gz * 97 + gx);
    const scale = 20 / nvmTileSize;

    return (nvmX, nvmZ) => {
        const x = nvmX * scale;
        const z = nvmZ * scale;
        const y = sampleTerrainHeight(heightAt, x, z);
        return applyNavmeshPlane(y, x, z, nvmData?.planeType, nvmData?.planeHeight) + 2;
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

export function clearNvmTileOverlays(runtime, scene) {
    for (const [, overlay] of runtime.nvmTileOverlays) {
        disposeTileOverlay(overlay, scene);
    }
    runtime.nvmTileOverlays.clear();
}

export function updateNvmTileOverlays(runtime, { scene, loader, nvmTileSize }) {
    for (const [key, overlay] of runtime.nvmTileOverlays) {
        const data = loader.loadedRegions.get(key);
        // Also rebuilt when the region's navmesh was replaced: a save
        // regenerates it and reloads it into memory, and the overlay kept
        // showing what was painted rather than what the regen produced.
        if (data && data.nvmData === overlay.nvmData && data.terrain === overlay.terrain) continue;
        disposeTileOverlay(overlay, scene);
        runtime.nvmTileOverlays.delete(key);
    }

    for (const [key, data] of loader.loadedRegions) {
        if (runtime.nvmTileOverlays.has(key) || !data.nvmData || !data.terrain) continue;
        const overlay = buildNvmTileOverlay(data.nvmData, data.terrain, nvmTileSize);
        overlay.nvmData = data.nvmData;
        overlay.terrain = data.terrain;
        scene.add(overlay.mesh);
        runtime.nvmTileOverlays.set(key, overlay);
    }
}

export function buildNvmTileOverlay(nvmData, terrainMesh, nvmTileSize) {
    const { toWorldX, toWorldZ } = createWorldTransformers(terrainMesh);
    const sampleHeight = createHeightSampler(terrainMesh, nvmTileSize, nvmData);
    const tileCount = 96 * 96;
    const positions = new Float32Array(tileCount * 4 * 3);
    const colors = new Float32Array(tileCount * 4 * 3);
    const indices = new Uint32Array(tileCount * 6);

    for (let row = 0; row < 96; row += 1) {
        for (let col = 0; col < 96; col += 1) {
            const tileIndex = row * 96 + col;
            const color = getWalkabilityColor(nvmData.walkability[tileIndex]);
            const nvmX0 = col * nvmTileSize;
            const nvmX1 = (col + 1) * nvmTileSize;
            const nvmZ0 = row * nvmTileSize;
            const nvmZ1 = (row + 1) * nvmTileSize;

            const vi = tileIndex * 4;
            positions[vi * 3] = toWorldX(nvmX1);
            positions[vi * 3 + 1] = sampleHeight(nvmX1, nvmZ0);
            positions[vi * 3 + 2] = toWorldZ(nvmZ0);
            positions[(vi + 1) * 3] = toWorldX(nvmX0);
            positions[(vi + 1) * 3 + 1] = sampleHeight(nvmX0, nvmZ0);
            positions[(vi + 1) * 3 + 2] = toWorldZ(nvmZ0);
            positions[(vi + 2) * 3] = toWorldX(nvmX0);
            positions[(vi + 2) * 3 + 1] = sampleHeight(nvmX0, nvmZ1);
            positions[(vi + 2) * 3 + 2] = toWorldZ(nvmZ1);
            positions[(vi + 3) * 3] = toWorldX(nvmX1);
            positions[(vi + 3) * 3 + 1] = sampleHeight(nvmX1, nvmZ1);
            positions[(vi + 3) * 3 + 2] = toWorldZ(nvmZ1);

            for (let j = 0; j < 4; j += 1) {
                colors[(vi + j) * 3] = color.r;
                colors[(vi + j) * 3 + 1] = color.g;
                colors[(vi + j) * 3 + 2] = color.b;
            }

            // Same diagonal as the game's terrain tile: vi = (1,0), vi+1 = (0,0),
            // vi+2 = (0,1), vi+3 = (1,1).
            const ii = tileIndex * 6;
            if (isMainDiagonalTile(col, row)) {
                indices[ii] = vi + 1;
                indices[ii + 1] = vi + 2;
                indices[ii + 2] = vi + 3;
                indices[ii + 3] = vi + 1;
                indices[ii + 4] = vi + 3;
                indices[ii + 5] = vi;
            } else {
                indices[ii] = vi;
                indices[ii + 1] = vi + 1;
                indices[ii + 2] = vi + 2;
                indices[ii + 3] = vi;
                indices[ii + 4] = vi + 2;
                indices[ii + 5] = vi + 3;
            }
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const colorAttr = new THREE.BufferAttribute(colors, 3);
    geometry.setAttribute('color', colorAttr);
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    const material = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.3,
        depthTest: false,
        side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 997;
    mesh.frustumCulled = false;
    mesh.raycast = () => {};

    return { mesh, colorAttr };
}

export function updateNvmOverlayColors(overlay, walkability) {
    for (let i = 0; i < walkability.length; i += 1) {
        updateNvmTileColor(overlay, i, walkability[i]);
    }
}

export function updateNvmTileColor(overlay, tileIndex, walkability) {
    const color = getWalkabilityColor(walkability);
    const vi = tileIndex * 4;
    for (let j = 0; j < 4; j += 1) {
        overlay.colorAttr.setXYZ(vi + j, color.r, color.g, color.b);
    }
    overlay.colorAttr.needsUpdate = true;
}
