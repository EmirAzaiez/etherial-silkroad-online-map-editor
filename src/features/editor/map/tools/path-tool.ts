// @ts-nocheck
import * as THREE from 'three';
import { usePathStore } from '@/features/editor/map/state/path-store';
import { usePathBiomesStore } from '@/features/editor/map/state/path-biomes-store';
import { REGION_SIZE, GRID_SIZE, CELL_SIZE } from '@/shared/game/engine/constants';
import { computePathLocal } from '@/features/editor/map/tools/compose/compose-local';

// Path tool — draw a polyline corridor across the terrain and paint it with a
// layered preset (main / submain / border / subborder). Interaction:
//   • Left-click on the terrain → append a point.
//   • Right-click is camera; use the panel's "Undo last point" / "Clear".
//   • Preview button highlights the corridor without committing.
//   • Apply button paints terrain vertices and writes the change.
//
// The band layout, stippled selection and noise wobble live in
// compose/path-strata.ts + path-compute.ts and run in this tab. This module
// keeps the geometry side: drawing, the THREE preview/markers, applying the
// per-vertex texture/height results, seam propagation and undo.

// True if no segment in the list has any points yet. Convenience guard so
// callers don't have to flatten manually.
function isEmptyAllSegments(segments) {
    for (const s of segments) if (s.length > 0) return false;
    return true;
}

// Grid vertex index → (block, vertex, block-local coords). Mirrors the old
// forEachAffectedVertex mapping; generic mesh topology, not secret.
function resolveVertex(data, i) {
    const blocks = data.meshData.blocks;
    const globalX = i % GRID_SIZE;
    const globalZ = Math.floor(i / GRID_SIZE);
    const bx = Math.min(5, Math.floor(globalX / 16));
    const bz = Math.min(5, Math.floor(globalZ / 16));
    const vxLocal = globalX - bx * 16;
    const vzLocal = globalZ - bz * 16;
    const block = blocks.find((b) => b.xBlock === bx && b.zBlock === bz);
    if (!block) return null;
    const vertex = block.vertices[vzLocal * 17 + vxLocal];
    if (!vertex) return null;
    return { block, vertex, bx, bz, vxLocal, vzLocal };
}

// Read the raw 97×97 height grid off a region's THREE geometry (posAttr.getY(i))
// — the little-endian Float32 transport the server compute reads back.
function extractRegionHeights(mesh) {
    const posAttr = mesh.geometry.attributes.position;
    const h = new Float32Array(GRID_SIZE * GRID_SIZE);
    for (let i = 0; i < h.length; i++) h[i] = posAttr.getY(i);
    return h;
}

export function createPathTool({
    scene,
    loader,
    setStatus,
    rebuildRegionTexture,
    beginBrushUndo,
    endBrushUndo,
    raycastTerrain,
    syncBorderVertices,
    recomputeNormalsPartial,
}) {
    // One Line + one Points per segment. Disposed all-at-once on refresh; this
    // keeps the code simple at the cost of recreating geometry on every click,
    // which is fine for the handful of points a user drops.
    let segmentMeshes = []; // [{ line?, markers? }, ...]
    let corridorMesh = null;

    function disposeLine() {
        for (const m of segmentMeshes) {
            if (m.line) {
                m.line.parent?.remove(m.line);
                m.line.geometry?.dispose();
                m.line.material?.dispose();
            }
            if (m.markers) {
                m.markers.parent?.remove(m.markers);
                m.markers.geometry?.dispose();
                m.markers.material?.dispose();
            }
        }
        segmentMeshes = [];
    }

    function disposeCorridor() {
        if (corridorMesh) {
            corridorMesh.parent?.remove(corridorMesh);
            corridorMesh.geometry?.dispose();
            corridorMesh.material?.dispose();
            corridorMesh = null;
        }
    }

    function refreshLineVisual() {
        disposeLine();
        const segments = usePathStore.getState().segments;

        for (let segIdx = 0; segIdx < segments.length; segIdx++) {
            const points = segments[segIdx];
            if (points.length === 0) continue;
            // Dim previously-closed segments slightly so the current one (last)
            // reads as the active stroke.
            const isCurrent = segIdx === segments.length - 1;
            const color = 0xe8c547;
            const opacity = isCurrent ? 0.85 : 0.6;
            const meshes = {};

            const markerGeom = new THREE.BufferGeometry();
            const arr = new Float32Array(points.length * 3);
            for (let i = 0; i < points.length; i++) {
                arr[i * 3] = points[i].x;
                arr[i * 3 + 1] = points[i].y + 3;
                arr[i * 3 + 2] = points[i].z;
            }
            markerGeom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
            meshes.markers = new THREE.Points(
                markerGeom,
                new THREE.PointsMaterial({
                    color,
                    size: 10,
                    sizeAttenuation: false,
                    depthTest: false,
                    transparent: true,
                    opacity,
                }),
            );
            meshes.markers.renderOrder = 998;
            scene.add(meshes.markers);

            if (points.length >= 2) {
                const lineGeom = new THREE.BufferGeometry();
                const lineArr = new Float32Array(points.length * 3);
                for (let i = 0; i < points.length; i++) {
                    lineArr[i * 3] = points[i].x;
                    lineArr[i * 3 + 1] = points[i].y + 2;
                    lineArr[i * 3 + 2] = points[i].z;
                }
                lineGeom.setAttribute('position', new THREE.BufferAttribute(lineArr, 3));
                meshes.line = new THREE.Line(
                    lineGeom,
                    new THREE.LineBasicMaterial({
                        color,
                        depthTest: false,
                        transparent: true,
                        opacity,
                    }),
                );
                meshes.line.renderOrder = 999;
                scene.add(meshes.line);
            }

            segmentMeshes.push(meshes);
        }
    }

    function renderCorridorPreview(touched) {
        disposeCorridor();
        if (!touched || touched.length === 0) return;
        const geom = new THREE.BufferGeometry();
        const arr = new Float32Array(touched.length * 3);
        for (let i = 0; i < touched.length; i++) {
            arr[i * 3] = touched[i].worldX;
            arr[i * 3 + 1] = touched[i].y + 1;
            arr[i * 3 + 2] = touched[i].worldZ;
        }
        geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        const mat = new THREE.PointsMaterial({
            color: 0x6ad88f,
            size: 6,
            sizeAttenuation: false,
            depthTest: false,
            transparent: true,
            opacity: 0.7,
        });
        corridorMesh = new THREE.Points(geom, mat);
        corridorMesh.renderOrder = 997;
        scene.add(corridorMesh);
    }

    function propagateSeam({ data, bx, bz, vxLocal, vzLocal, textureId, neighbourRegions }) {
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
    }

    // Resolve the selected path biome + user overrides into the raw inputs the
    // corridor compute needs. Returns null if no biome is selected.
    function resolvePathInputs() {
        const s = usePathStore.getState();
        const biome = usePathBiomesStore.getState().findById(s.activeBiomeId);
        if (!biome) return null;
        return {
            biome,
            activeBiomeId: s.activeBiomeId,
            params: {
                widthCellsOverride: s.widthCellsOverride ?? null,
                borderCellsOverride: s.borderCellsOverride ?? null,
                submainMixRate: s.submainMixRate ?? 0.25,
                subborderRate: s.subborderRate ?? 0.5,
                noiseAmount: s.noiseAmount ?? 0,
            },
            carve: !!s.carveTerrain,
        };
    }

    // Loaded regions whose AABB might intersect the corridor, each with its raw
    // height grid for upload. The margin is a generous, non-secret over-estimate
    // of the corridor's reach (the server still bounds-filters exactly); it only
    // bounds which regions we bother uploading.
    function corridorRegions(segments, biome) {
        const s = usePathStore.getState();
        const widthCells = Math.max(1, s.widthCellsOverride ?? biome.widthCells ?? 3);
        const margin = widthCells * CELL_SIZE * 1.5 + 50;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, any = false;
        for (const seg of segments) {
            for (const p of seg) {
                any = true;
                if (p.x < minX) minX = p.x;
                if (p.x > maxX) maxX = p.x;
                if (p.z < minZ) minZ = p.z;
                if (p.z > maxZ) maxZ = p.z;
            }
        }
        if (!any) return [];
        minX -= margin; maxX += margin; minZ -= margin; maxZ += margin;

        const out = [];
        const half = REGION_SIZE / 2;
        for (const [key, data] of loader.loadedRegions) {
            const mesh = data.terrain;
            if (!mesh || !data.meshData) continue;
            const rMinX = mesh.position.x - half;
            const rMaxX = mesh.position.x + half;
            const rMinZ = mesh.position.z - half;
            const rMaxZ = mesh.position.z + half;
            if (maxX < rMinX || minX > rMaxX) continue;
            if (maxZ < rMinZ || minZ > rMaxZ) continue;
            out.push({
                key,
                worldX: mesh.position.x,
                worldY: mesh.position.y,
                worldZ: mesh.position.z,
                heights: extractRegionHeights(mesh),
            });
        }
        return out;
    }

    async function preview() {
        const s = usePathStore.getState();
        if (isEmptyAllSegments(s.segments)) {
            setStatus('Path: drop at least one point first');
            return;
        }
        const inputs = resolvePathInputs();
        if (!inputs) {
            setStatus('Path: pick a biome first');
            return;
        }
        usePathStore.getState().setBusy(true);
        try {
            const regions = corridorRegions(s.segments, inputs.biome);
            const result = await computePathLocal({
                segments: s.segments,
                activeBiomeId: inputs.activeBiomeId,
                biome: inputs.biome,
                params: inputs.params,
                carve: false,
                regions,
            });

            const touched = [];
            const regionsTouched = new Set();
            for (const u of result.paint) {
                const data = loader.loadedRegions.get(u.key);
                if (!data?.terrain) continue;
                const mesh = data.terrain;
                const posAttr = mesh.geometry.attributes.position;
                touched.push({
                    worldX: mesh.position.x + posAttr.getX(u.meshIndex),
                    worldZ: mesh.position.z + posAttr.getZ(u.meshIndex),
                    y: posAttr.getY(u.meshIndex) + mesh.position.y,
                });
                regionsTouched.add(u.key);
            }
            renderCorridorPreview(touched);
            usePathStore.getState().setPreview({
                vertexCount: touched.length,
                regionsTouched: Array.from(regionsTouched),
            });
            setStatus(
                `Path preview: ${touched.length} vertex/vertices across ${regionsTouched.size} region(s)`,
            );
        } catch (err) {
            setStatus(`Path preview failed: ${err.message}`);
        } finally {
            usePathStore.getState().setBusy(false);
        }
    }

    async function apply() {
        const s = usePathStore.getState();
        if (isEmptyAllSegments(s.segments)) {
            setStatus('Path: drop at least one point first');
            return;
        }
        const inputs = resolvePathInputs();
        if (!inputs) {
            setStatus('Path: pick a biome first');
            return;
        }
        usePathStore.getState().setBusy(true);
        let carveBegun = false;
        let paintBegun = false;
        try {
            const regions = corridorRegions(s.segments, inputs.biome);
            const result = await computePathLocal({
                segments: s.segments,
                activeBiomeId: inputs.activeBiomeId,
                biome: inputs.biome,
                params: inputs.params,
                carve: inputs.carve,
                regions,
            });

            // Carve pass — committed as its own undo action because the brush
            // undo system snapshots a single mode (heights OR textures) per
            // action. Two undo presses to revert a carve+paint Apply; the user
            // only sees the heights pass if they opted in via the panel.
            if (inputs.carve && result.carve.length > 0) {
                beginBrushUndo?.(`Path carve (${inputs.biome.name})`, 'terrain');
                carveBegun = true;
                const carvedMeshes = new Set();
                for (const u of result.carve) {
                    const data = loader.loadedRegions.get(u.key);
                    if (!data?.terrain) continue;
                    const posAttr = data.terrain.geometry.attributes.position;
                    if (posAttr.getY(u.meshIndex) !== u.newY) {
                        posAttr.setY(u.meshIndex, u.newY);
                        carvedMeshes.add(data.terrain);
                        // Save only writes dirty regions: a height-only carve
                        // (no texture change in the paint pass) was dropped.
                        if (data.meshData) data.meshData.dirty = true;
                    }
                }
                for (const mesh of carvedMeshes) {
                    mesh.geometry.attributes.position.needsUpdate = true;
                }
                if (carvedMeshes.size > 0) {
                    syncBorderVertices?.(carvedMeshes);
                    // Full-region normal recompute — same pattern as the undo
                    // restore path. Cheap enough for the handful of regions a
                    // typical path crosses.
                    for (const mesh of carvedMeshes) {
                        recomputeNormalsPartial?.(mesh.geometry, 0, GRID_SIZE - 1, 0, GRID_SIZE - 1);
                    }
                }
                endBrushUndo?.();
                carveBegun = false;
            }

            beginBrushUndo?.(`Path paint (${inputs.biome.name})`, 'texture');
            paintBegun = true;

            const regionsTouched = new Set();
            const neighbourTouched = new Set();
            let vertexCount = 0;

            for (const u of result.paint) {
                const data = loader.loadedRegions.get(u.key);
                if (!data?.meshData) continue;
                const rv = resolveVertex(data, u.meshIndex);
                if (!rv) continue;
                if ((rv.vertex.textureID & 0x3ff) !== u.textureID) {
                    rv.vertex.textureID = u.textureID;
                    data.meshData.dirty = true;
                }
                regionsTouched.add(u.key);
                vertexCount++;
                propagateSeam({
                    data,
                    bx: rv.bx,
                    bz: rv.bz,
                    vxLocal: rv.vxLocal,
                    vzLocal: rv.vzLocal,
                    textureId: u.textureID,
                    neighbourRegions: { regionKey: u.key, touched: neighbourTouched },
                });
            }

            const allRegionKeys = new Set([...regionsTouched, ...neighbourTouched]);
            for (const key of allRegionKeys) {
                const data = loader.loadedRegions.get(key);
                if (data) await rebuildRegionTexture(key, data);
            }

            endBrushUndo?.();
            paintBegun = false;

            disposeCorridor();
            usePathStore.getState().setPreview(null);
            setStatus(`Path: painted ${vertexCount} vertex/vertices across ${allRegionKeys.size} region(s)`);
        } catch (err) {
            if (carveBegun) endBrushUndo?.();
            if (paintBegun) endBrushUndo?.();
            setStatus(`Path apply failed: ${err.message}`);
        } finally {
            usePathStore.getState().setBusy(false);
        }
    }

    function clearPoints() {
        usePathStore.getState().clearPoints();
        disposeLine();
        disposeCorridor();
    }

    function undoLastPoint() {
        usePathStore.getState().removeLastPoint();
        refreshLineVisual();
        disposeCorridor();
    }

    function clearPreviewVisual() {
        disposeCorridor();
        usePathStore.getState().setPreview(null);
    }

    // Close the current segment and open a fresh one — lets the user "lift the
    // pen" without losing already-placed points. The corridor preview is
    // invalidated because adding a new segment would render stale visuals.
    function finishSegment() {
        usePathStore.getState().finishSegment();
        refreshLineVisual();
        disposeCorridor();
    }

    return {
        name: 'path',
        enter: () => {
            setStatus('Path tool — click on the terrain to drop points (Enter = finish segment), then Apply');
            refreshLineVisual();
        },
        exit: () => {
            disposeLine();
            disposeCorridor();
            usePathStore.getState().clearPoints();
            usePathStore.getState().setPreview(null);
        },
        update: () => {},

        onLeftClick: () => {
            const hit = raycastTerrain?.();
            if (!hit) return;
            usePathStore.getState().addPoint({ x: hit.point.x, y: hit.point.y, z: hit.point.z });
            refreshLineVisual();
        },

        // Enter closes the current segment so subsequent clicks start a new
        // polyline. Space is reserved for the fly camera, so we use Enter.
        onKeyDown: (e) => {
            if (e.key === 'Enter') {
                e.preventDefault?.();
                finishSegment();
            }
        },

        clearPoints,
        undoLastPoint,
        finishSegment,
        preview,
        apply,
        clearPreview: clearPreviewVisual,
    };
}
