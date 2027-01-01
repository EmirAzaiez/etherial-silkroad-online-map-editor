// @ts-nocheck
import * as THREE from 'three';
import { useComposeBiomeStore } from '@/features/editor/map/state/compose-biome-store';
import { useTextureBiomesStore } from '@/features/editor/map/state/texture-biomes-store';
import { pointInPolygonXZ, regionsIntersectingPolygon } from '@/features/editor/map/tools/polygon-area';
import { REGION_SIZE, GRID_SIZE } from '@/shared/game/engine/constants';
import { computeBiomeLocal } from '@/features/editor/map/tools/compose/compose-local';

// NOTE: the biome brain — slope strata thresholds, the stable hash,
// weighted-palette picking and the layer fallback order — lives in
// compose/biome-strata.ts and runs in this tab. This file keeps the render
// work: gathering geometry, applying the per-vertex texture assignments, seam
// propagation and texture rebuilds.

// Same propagateSeam as path-tool, inlined so this file is self-contained.
// Mirrors a painted vertex onto its duplicate at block/region seams so the
// stitched neighbours look continuous.
function makePropagateSeam(loader) {
    return function propagateSeam({ data, bx, bz, vxLocal, vzLocal, textureId, neighbourRegions }) {
        const blocks = data.meshData.blocks;
        const findBlock = (x, z) => blocks.find((entry) => entry.xBlock === x && entry.zBlock === z);

        const set = (vertex) => {
            if (vertex && (vertex.textureID & 0x3ff) !== textureId) {
                vertex.textureID = textureId;
                data.meshData.dirty = true;
            }
        };

        if (vxLocal === 0 && bx > 0) {
            const adj = findBlock(bx - 1, bz);
            if (adj) set(adj.vertices[vzLocal * 17 + 16]);
        }
        if (vxLocal === 16 && bx < 5) {
            const adj = findBlock(bx + 1, bz);
            if (adj) set(adj.vertices[vzLocal * 17]);
        }
        if (vzLocal === 0 && bz > 0) {
            const adj = findBlock(bx, bz - 1);
            if (adj) set(adj.vertices[16 * 17 + vxLocal]);
        }
        if (vzLocal === 16 && bz < 5) {
            const adj = findBlock(bx, bz + 1);
            if (adj) set(adj.vertices[vxLocal]);
        }
        if (vxLocal === 0 && vzLocal === 0 && bx > 0 && bz > 0) {
            const adj = findBlock(bx - 1, bz - 1);
            if (adj) set(adj.vertices[16 * 17 + 16]);
        }
        if (vxLocal === 16 && vzLocal === 0 && bx < 5 && bz > 0) {
            const adj = findBlock(bx + 1, bz - 1);
            if (adj) set(adj.vertices[16 * 17]);
        }
        if (vxLocal === 0 && vzLocal === 16 && bx > 0 && bz < 5) {
            const adj = findBlock(bx - 1, bz + 1);
            if (adj) set(adj.vertices[16]);
        }
        if (vxLocal === 16 && vzLocal === 16 && bx < 5 && bz < 5) {
            const adj = findBlock(bx + 1, bz + 1);
            if (adj) set(adj.vertices[0]);
        }

        const [rxStr, ryStr] = neighbourRegions.regionKey.split(',');
        const rx = +rxStr;
        const ry = +ryStr;
        const tryNeighbour = (drx, dry, bxN, bzN, vxN, vzN) => {
            const key = `${rx + drx},${ry + dry}`;
            const nData = loader.loadedRegions.get(key);
            if (!nData?.meshData) return;
            const nBlock = nData.meshData.blocks.find((b) => b.xBlock === bxN && b.zBlock === bzN);
            if (!nBlock) return;
            const v = nBlock.vertices[vzN * 17 + vxN];
            if (v && (v.textureID & 0x3ff) !== textureId) {
                v.textureID = textureId;
                nData.meshData.dirty = true;
                neighbourRegions.touched.add(key);
            }
        };

        if (bx === 0 && vxLocal === 0) tryNeighbour(-1, 0, 5, bz, 16, vzLocal);
        if (bx === 5 && vxLocal === 16) tryNeighbour(1, 0, 0, bz, 0, vzLocal);
        if (bz === 0 && vzLocal === 0) tryNeighbour(0, -1, bx, 5, vxLocal, 16);
        if (bz === 5 && vzLocal === 16) tryNeighbour(0, 1, bx, 0, vxLocal, 0);
    };
}

// Compose Biome tool — draw a closed polygon, then paint every terrain vertex
// inside it with a texture sampled from the active biome's weighted palette.
// Companion to Compose Objects (scatter) and Compose Path (corridor); shares
// the polygon-area util and the same Preview/Apply UX.
export function createComposeBiomeTool({
    scene,
    loader,
    setStatus,
    rebuildRegionTexture,
    beginBrushUndo,
    endBrushUndo,
    raycastTerrain,
}) {
    const propagateSeam = makePropagateSeam(loader);

    // ── Polygon visualization (markers + edges + closing dashed edge) ────
    let polylineMesh = null;
    let pointMarkersMesh = null;
    let closeEdgeMesh = null;
    function disposePolygonVisual() {
        for (const m of [polylineMesh, pointMarkersMesh, closeEdgeMesh]) {
            if (m) {
                m.parent?.remove(m);
                m.geometry?.dispose();
                m.material?.dispose();
            }
        }
        polylineMesh = null;
        pointMarkersMesh = null;
        closeEdgeMesh = null;
    }
    function refreshPolygonVisual() {
        disposePolygonVisual();
        const pts = useComposeBiomeStore.getState().polygonPoints;
        if (pts.length === 0) return;

        const markerGeom = new THREE.BufferGeometry();
        const markerArr = new Float32Array(pts.length * 3);
        for (let i = 0; i < pts.length; i++) {
            markerArr[i * 3] = pts[i].x;
            markerArr[i * 3 + 1] = pts[i].y + 3;
            markerArr[i * 3 + 2] = pts[i].z;
        }
        markerGeom.setAttribute('position', new THREE.BufferAttribute(markerArr, 3));
        pointMarkersMesh = new THREE.Points(
            markerGeom,
            new THREE.PointsMaterial({
                color: 0xe8c547,
                size: 10,
                sizeAttenuation: false,
                depthTest: false,
                transparent: true,
            }),
        );
        pointMarkersMesh.renderOrder = 998;
        scene.add(pointMarkersMesh);

        if (pts.length >= 2) {
            const lineGeom = new THREE.BufferGeometry();
            const lineArr = new Float32Array(pts.length * 3);
            for (let i = 0; i < pts.length; i++) {
                lineArr[i * 3] = pts[i].x;
                lineArr[i * 3 + 1] = pts[i].y + 2;
                lineArr[i * 3 + 2] = pts[i].z;
            }
            lineGeom.setAttribute('position', new THREE.BufferAttribute(lineArr, 3));
            polylineMesh = new THREE.Line(
                lineGeom,
                new THREE.LineBasicMaterial({
                    color: 0xe8c547,
                    depthTest: false,
                    transparent: true,
                    opacity: 0.85,
                }),
            );
            polylineMesh.renderOrder = 999;
            scene.add(polylineMesh);
        }

        if (pts.length >= 3) {
            const first = pts[0];
            const last = pts[pts.length - 1];
            const closeGeom = new THREE.BufferGeometry();
            closeGeom.setAttribute(
                'position',
                new THREE.BufferAttribute(
                    new Float32Array([last.x, last.y + 2, last.z, first.x, first.y + 2, first.z]),
                    3,
                ),
            );
            closeEdgeMesh = new THREE.Line(
                closeGeom,
                new THREE.LineDashedMaterial({
                    color: 0xe8c547,
                    dashSize: 6,
                    gapSize: 4,
                    depthTest: false,
                    transparent: true,
                    opacity: 0.7,
                }),
            );
            closeEdgeMesh.computeLineDistances();
            closeEdgeMesh.renderOrder = 999;
            scene.add(closeEdgeMesh);
        }
    }

    // ── Preview overlay (green dots over the painted vertices) ──────────
    let previewMesh = null;
    function clearPreview() {
        if (previewMesh && previewMesh.parent) previewMesh.parent.remove(previewMesh);
        if (previewMesh) {
            previewMesh.geometry?.dispose();
            previewMesh.material?.dispose();
        }
        previewMesh = null;
    }
    function renderPreview(points) {
        clearPreview();
        if (!points || points.length === 0) return;
        const geom = new THREE.BufferGeometry();
        const arr = new Float32Array(points.length * 3);
        for (let i = 0; i < points.length; i++) {
            arr[i * 3] = points[i].x;
            arr[i * 3 + 1] = points[i].y + 1;
            arr[i * 3 + 2] = points[i].z;
        }
        geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        previewMesh = new THREE.Points(
            geom,
            new THREE.PointsMaterial({
                color: 0x6ad88f,
                size: 6,
                sizeAttenuation: false,
                transparent: true,
                opacity: 0.7,
                depthTest: false,
            }),
        );
        previewMesh.renderOrder = 997;
        scene.add(previewMesh);
    }

    // ── Vertex iterator: every loaded-region vertex inside the polygon ──
    function forEachVertexInPolygon(polygon, cb) {
        const regions = regionsIntersectingPolygon(polygon, loader, REGION_SIZE);
        for (const { key } of regions) {
            const data = loader.loadedRegions.get(key);
            if (!data?.terrain || !data.meshData) continue;
            const mesh = data.terrain;
            const posAttr = mesh.geometry.attributes.position;

            const blockMap = new Map();
            for (const b of data.meshData.blocks) blockMap.set(`${b.xBlock},${b.zBlock}`, b);

            for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
                const localX = posAttr.getX(i);
                const localZ = posAttr.getZ(i);
                const wX = mesh.position.x + localX;
                const wZ = mesh.position.z + localZ;
                if (!pointInPolygonXZ(wX, wZ, polygon)) continue;

                const globalX = i % GRID_SIZE;
                const globalZ = Math.floor(i / GRID_SIZE);
                const bx = Math.min(5, Math.floor(globalX / 16));
                const bz = Math.min(5, Math.floor(globalZ / 16));
                const vxLocal = globalX - bx * 16;
                const vzLocal = globalZ - bz * 16;
                const block = blockMap.get(`${bx},${bz}`);
                if (!block) continue;
                const vertex = block.vertices[vzLocal * 17 + vxLocal];
                if (!vertex) continue;

                cb({
                    regionKey: key,
                    data,
                    posAttr,
                    meshIndex: i,
                    vertex,
                    bx,
                    bz,
                    vxLocal,
                    vzLocal,
                    worldX: wX,
                    worldZ: wZ,
                    y: posAttr.getY(i) + mesh.position.y,
                });
            }
        }
    }

    // Validate that a biome is selected and known to the store. The record is
    // what the strata resolution runs on, and what names the undo action.
    function resolveBiome() {
        const s = useComposeBiomeStore.getState();
        if (!s.activeBiomeId) {
            return { error: 'No biome selected — pick one in the dropdown.' };
        }
        const biome = useTextureBiomesStore.getState().findById(s.activeBiomeId);
        if (!biome) {
            return { error: `Biome id "${s.activeBiomeId}" not found in library — try re-selecting it.` };
        }
        return { biome, activeBiomeId: s.activeBiomeId, seed: s.seed | 0 };
    }

    // Raw 97×97 height grid for the server (posAttr.getY ordering — byte-identical
    // to the old slopeAtMeshVertex input). Plain terrain geometry, not secret.
    function extractRegionHeights(mesh) {
        const posAttr = mesh.geometry.attributes.position;
        const heights = new Float32Array(GRID_SIZE * GRID_SIZE);
        for (let i = 0; i < heights.length; i++) heights[i] = posAttr.getY(i);
        return heights;
    }

    // Map a grid vertex index back to its block-local coordinates — the same
    // mapping forEachVertexInPolygon uses, so server meshIndex values resolve to
    // the identical vertex object the old in-tool loop mutated.
    function resolveVertex(data, meshIndex) {
        const globalX = meshIndex % GRID_SIZE;
        const globalZ = Math.floor(meshIndex / GRID_SIZE);
        const bx = Math.min(5, Math.floor(globalX / 16));
        const bz = Math.min(5, Math.floor(globalZ / 16));
        const vxLocal = globalX - bx * 16;
        const vzLocal = globalZ - bz * 16;
        const block = data.meshData.blocks.find((b) => b.xBlock === bx && b.zBlock === bz);
        if (!block) return null;
        const vertex = block.vertices[vzLocal * 17 + vxLocal];
        if (!vertex) return null;
        return { vertex, bx, bz, vxLocal, vzLocal };
    }

    async function preview() {
        const s = useComposeBiomeStore.getState();
        if (!s.polygonPoints || s.polygonPoints.length < 3) {
            setStatus('Compose Biome: drop at least 3 polygon points first');
            return;
        }
        const resolved = resolveBiome();
        if (resolved.error) {
            setStatus(`Compose Biome: ${resolved.error}`);
            return;
        }

        useComposeBiomeStore.getState().setBusy(true);
        try {
            const touched = [];
            const regionsTouched = new Set();
            forEachVertexInPolygon(s.polygonPoints, (info) => {
                touched.push({ x: info.worldX, y: info.y, z: info.worldZ });
                regionsTouched.add(info.regionKey);
            });
            renderPreview(touched);
            useComposeBiomeStore.getState().setPreview({
                vertexCount: touched.length,
                regionsTouched: Array.from(regionsTouched),
            });
            setStatus(
                `Compose Biome preview: ${touched.length} vertex/vertices across ${regionsTouched.size} region(s)`,
            );
        } finally {
            useComposeBiomeStore.getState().setBusy(false);
        }
    }

    async function apply() {
        const s = useComposeBiomeStore.getState();
        if (!s.polygonPoints || s.polygonPoints.length < 3) {
            setStatus('Compose Biome: draw a polygon first (≥3 points)');
            return;
        }
        const resolved = resolveBiome();
        if (resolved.error) {
            setStatus(`Compose Biome: ${resolved.error}`);
            return;
        }
        useComposeBiomeStore.getState().setBusy(true);
        let begun = false;
        try {
            // Gather terrain grids for every region the polygon touches and ask the
            // server which texture each inside-vertex should get (the proprietary
            // slope-strata + hashed-palette logic). mesh.position is used as the
            // region world offset so the server's per-vertex world coords match the
            // old in-tool loop byte-for-byte.
            const regionPayload = [];
            for (const { key } of regionsIntersectingPolygon(s.polygonPoints, loader, REGION_SIZE)) {
                const data = loader.loadedRegions.get(key);
                if (!data?.terrain?.geometry || !data.meshData) continue;
                regionPayload.push({
                    key,
                    worldX: data.terrain.position.x,
                    worldZ: data.terrain.position.z,
                    heights: extractRegionHeights(data.terrain),
                });
            }
            if (regionPayload.length === 0) {
                setStatus('Compose Biome: nothing to paint');
                return;
            }

            const result = await computeBiomeLocal({
                polygon: s.polygonPoints,
                activeBiomeId: resolved.activeBiomeId,
                biome: resolved.biome,
                seed: resolved.seed,
                regions: regionPayload,
            });

            beginBrushUndo?.(`Compose Biome paint (${resolved.biome.name})`, 'texture');
            begun = true;

            const regionsTouched = new Set();
            const neighbourTouched = new Set();
            let vertexCount = 0;

            for (const { key, meshIndex, textureID } of result.updates) {
                const data = loader.loadedRegions.get(key);
                if (!data?.meshData) continue;
                const resolvedV = resolveVertex(data, meshIndex);
                if (!resolvedV) continue;
                const { vertex, bx, bz, vxLocal, vzLocal } = resolvedV;
                if ((vertex.textureID & 0x3ff) !== textureID) {
                    vertex.textureID = textureID;
                    data.meshData.dirty = true;
                }
                regionsTouched.add(key);
                vertexCount++;
                propagateSeam({
                    data,
                    bx,
                    bz,
                    vxLocal,
                    vzLocal,
                    textureId: textureID,
                    neighbourRegions: { regionKey: key, touched: neighbourTouched },
                });
            }

            const allRegionKeys = new Set([...regionsTouched, ...neighbourTouched]);
            for (const key of allRegionKeys) {
                const data = loader.loadedRegions.get(key);
                if (data) await rebuildRegionTexture(key, data);
            }

            endBrushUndo?.();

            clearPreview();
            useComposeBiomeStore.getState().setPreview(null);
            setStatus(
                `Compose Biome: painted ${vertexCount} vertex/vertices across ${allRegionKeys.size} region(s)`,
            );
        } catch (err) {
            console.error('compose-biome: apply failed', err);
            if (begun) endBrushUndo?.();
            setStatus(`Compose Biome apply failed: ${err.message || err}`);
        } finally {
            useComposeBiomeStore.getState().setBusy(false);
        }
    }

    function addPolygonPoint(p) {
        useComposeBiomeStore.getState().addPolygonPoint(p);
        refreshPolygonVisual();
    }
    function removeLastPolygonPoint() {
        useComposeBiomeStore.getState().removeLastPolygonPoint();
        refreshPolygonVisual();
    }
    function clearPolygon() {
        useComposeBiomeStore.getState().clearPolygon();
        disposePolygonVisual();
        clearPreview();
    }

    return {
        name: 'biome',
        enter: () => {
            setStatus(
                'Compose Biome — click on the terrain to drop polygon points (need ≥3), then Preview/Apply',
            );
            refreshPolygonVisual();
        },
        exit: () => {
            clearPreview();
            disposePolygonVisual();
            // Polygon points persist across mode toggles — same behaviour as
            // Compose Objects — so a brief tool peek doesn't wipe selection.
            useComposeBiomeStore.getState().setPreview(null);
        },
        update: () => {},

        onLeftClick: () => {
            const hit = raycastTerrain?.();
            if (!hit) return;
            addPolygonPoint({ x: hit.point.x, y: hit.point.y, z: hit.point.z });
        },

        addPolygonPoint,
        removeLastPolygonPoint,
        clearPolygon,
        preview,
        apply,
        clearPreview: () => {
            clearPreview();
            useComposeBiomeStore.getState().setPreview(null);
        },
    };
}
