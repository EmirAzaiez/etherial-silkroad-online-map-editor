// @ts-nocheck
import * as THREE from 'three';
import { REGION_SIZE, GRID_SIZE, CELL_SIZE, BLOCK_SIZE } from './constants';
import { refitBoundsTree } from './bvh';

/**
 * Recompute vertex normals only for vertices in the given AABB (with 1-cell padding).
 * Much faster than geo.computeVertexNormals() which processes all ~9400 verts.
 * Shared with TerrainTool (brush painting) and undo (restoreTerrainHeights).
 */
export function recomputeNormalsPartial(geo, rMin, rMax, cMin, cMax) {
    const posAttr = geo.attributes.position;
    const normAttr = geo.attributes.normal;
    if (!normAttr) {
        geo.computeVertexNormals();
        return;
    }

    // Pad by 1 so neighboring normals stay correct
    const r0 = Math.max(0, rMin - 1);
    const r1 = Math.min(GRID_SIZE - 1, rMax + 1);
    const c0 = Math.max(0, cMin - 1);
    const c1 = Math.min(GRID_SIZE - 1, cMax + 1);

    // Central-difference normals for X-flipped heightfield (scale(-1,1,1) in terrain.js).
    // The X flip reverses triangle winding → backfaces. With DoubleSide, the shader
    // negates normals for backfaces, so we must produce downward-pointing normals
    // to match what computeVertexNormals() generates from the flipped index buffer.
    const twoCS = 2 * CELL_SIZE;
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const idx = r * GRID_SIZE + c;
            const hL = posAttr.getY(r * GRID_SIZE + Math.max(0, c - 1));
            const hR = posAttr.getY(r * GRID_SIZE + Math.min(GRID_SIZE - 1, c + 1));
            const hD = posAttr.getY(Math.max(0, r - 1) * GRID_SIZE + c);
            const hU = posAttr.getY(Math.min(GRID_SIZE - 1, r + 1) * GRID_SIZE + c);

            const nx = hL - hR;
            const ny = -twoCS;
            const nz = hU - hD;

            const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
            normAttr.setXYZ(idx, nx / len, ny / len, nz / len);
        }
    }
    normAttr.needsUpdate = true;

    // Heights changed → keep the raycast BVH in sync (cheap refit, topology unchanged).
    refitBoundsTree(geo);
}

/**
 * After modifying terrain heights, sync shared border vertices between adjacent regions.
 * Used by the path tool's carve pass and by undo (restoreFn); the smooth brush
 * mirrors shared vertices itself.
 * Border mappings (after scale(-1,1,1) X mirror):
 *   Z axis: my row 0 = neighbor(ry-1) row 96, my row 96 = neighbor(ry+1) row 0
 *   X axis: my col 0 = neighbor(rx-1) col 96, my col 96 = neighbor(rx+1) col 0
 *
 * Every region whose border actually moves is marked dirty — a height copied
 * onto a clean neighbour would otherwise never reach its .m file.
 */
export function createSyncBorderVertices(loader) {
    // mesh.userData.regionX/regionY are OFFSETS from the map centre (the
    // createTerrainMesh callers pass x - centerX), while loadedRegions is keyed
    // by the real region coords. Building neighbour keys from userData made
    // every lookup miss and the whole pass a no-op, so the real key is taken
    // from the map entry that owns the mesh.
    function regionKeysByMesh(meshes) {
        const wanted = new Set(meshes);
        const out = new Map();
        for (const [key, data] of loader.loadedRegions) {
            if (data.terrain && wanted.has(data.terrain)) out.set(data.terrain, key);
        }
        return out;
    }

    return function syncBorderVertices(modifiedMeshes) {
        const meshes = [...modifiedMeshes];
        const keyByMesh = regionKeysByMesh(meshes);
        // Build set of modified region keys for quick lookup
        const modifiedKeys = new Set(keyByMesh.values());

        const synced = new Set();

        for (const mesh of meshes) {
            const myKey = keyByMesh.get(mesh);
            if (!myKey) continue;
            const [regionX, regionY] = myKey.split(',').map(Number);
            const myData = loader.loadedRegions.get(myKey);
            const posAttr = mesh.geometry.attributes.position;
            let myChanged = false;

            const borders = [
                { nKey: `${regionX},${regionY - 1}`, myRow: 0, theirRow: GRID_SIZE - 1, axis: 'z' },
                { nKey: `${regionX},${regionY + 1}`, myRow: GRID_SIZE - 1, theirRow: 0, axis: 'z' },
                { nKey: `${regionX - 1},${regionY}`, myCol: 0, theirCol: GRID_SIZE - 1, axis: 'x' },
                { nKey: `${regionX + 1},${regionY}`, myCol: GRID_SIZE - 1, theirCol: 0, axis: 'x' },
                // Diagonal neighbours share a single corner vertex.
                ...[
                    [-1, -1],
                    [1, -1],
                    [-1, 1],
                    [1, 1],
                ].map(([dx, dy]) => ({
                    nKey: `${regionX + dx},${regionY + dy}`,
                    myRow: dy < 0 ? 0 : GRID_SIZE - 1,
                    theirRow: dy < 0 ? GRID_SIZE - 1 : 0,
                    myCol: dx < 0 ? 0 : GRID_SIZE - 1,
                    theirCol: dx < 0 ? GRID_SIZE - 1 : 0,
                    axis: 'corner',
                })),
            ];

            for (const b of borders) {
                const pairKey = [myKey, b.nKey].sort().join('|');
                if (synced.has(pairKey)) continue;
                synced.add(pairKey);

                const nd = loader.loadedRegions.get(b.nKey);
                if (!nd || !nd.terrain) continue;
                const nPosAttr = nd.terrain.geometry.attributes.position;

                const bothModified = modifiedKeys.has(b.nKey);
                let theirChanged = false;

                const syncPair = (myIdx, theirIdx) => {
                    const mine = posAttr.getY(myIdx);
                    const theirs = nPosAttr.getY(theirIdx);
                    if (mine === theirs) return;
                    if (bothModified) {
                        const avg = (mine + theirs) / 2;
                        posAttr.setY(myIdx, avg);
                        myChanged = true;
                        if (avg !== theirs) {
                            nPosAttr.setY(theirIdx, avg);
                            theirChanged = true;
                        }
                    } else {
                        nPosAttr.setY(theirIdx, mine);
                        theirChanged = true;
                    }
                };

                if (b.axis === 'z') {
                    for (let c = 0; c < GRID_SIZE; c++) {
                        syncPair(b.myRow * GRID_SIZE + c, b.theirRow * GRID_SIZE + c);
                    }
                } else if (b.axis === 'x') {
                    for (let r = 0; r < GRID_SIZE; r++) {
                        syncPair(r * GRID_SIZE + b.myCol, r * GRID_SIZE + b.theirCol);
                    }
                } else {
                    syncPair(b.myRow * GRID_SIZE + b.myCol, b.theirRow * GRID_SIZE + b.theirCol);
                }

                if (!theirChanged) continue;
                nPosAttr.needsUpdate = true;
                // Border heights moved on the neighbor → fix its normals along
                // that edge (also refits its BVH) and make sure it is saved.
                if (b.axis === 'z') {
                    recomputeNormalsPartial(nd.terrain.geometry, b.theirRow, b.theirRow, 0, GRID_SIZE - 1);
                } else if (b.axis === 'x') {
                    recomputeNormalsPartial(nd.terrain.geometry, 0, GRID_SIZE - 1, b.theirCol, b.theirCol);
                } else {
                    recomputeNormalsPartial(nd.terrain.geometry, b.theirRow, b.theirRow, b.theirCol, b.theirCol);
                }
                if (nd.meshData) nd.meshData.dirty = true;
            }
            if (myChanged) {
                // My border row/col was averaged: re-shade it (refits my BVH
                // too) and save it.
                posAttr.needsUpdate = true;
                recomputeNormalsPartial(mesh.geometry, 0, GRID_SIZE - 1, 0, GRID_SIZE - 1);
                if (myData?.meshData) myData.meshData.dirty = true;
            }
        }
    };
}

/** Rebuild the composite texture for a region after texture painting. */
export function createRebuildRegionTexture(loader) {
    const rebuildTokens = new Map();

    function buildGpuTerrainTextures(gpuData) {
        const { arrayData, layerCount, indexMapData, brightnessData, texSize, gridSize } = gpuData;

        const tileTexArray = new THREE.DataArrayTexture(arrayData, texSize, texSize, layerCount);
        tileTexArray.format = THREE.RGBAFormat;
        tileTexArray.type = THREE.UnsignedByteType;
        tileTexArray.minFilter = THREE.LinearMipmapLinearFilter;
        tileTexArray.magFilter = THREE.LinearFilter;
        tileTexArray.wrapS = THREE.RepeatWrapping;
        tileTexArray.wrapT = THREE.RepeatWrapping;
        tileTexArray.generateMipmaps = true;
        tileTexArray.colorSpace = THREE.SRGBColorSpace;
        tileTexArray.needsUpdate = true;

        const indexTex = new THREE.DataTexture(
            indexMapData,
            gridSize,
            gridSize,
            THREE.RedFormat,
            THREE.UnsignedByteType,
        );
        indexTex.minFilter = THREE.NearestFilter;
        indexTex.magFilter = THREE.NearestFilter;
        indexTex.needsUpdate = true;

        const brightTex = new THREE.DataTexture(
            brightnessData,
            gridSize,
            gridSize,
            THREE.RedFormat,
            THREE.UnsignedByteType,
        );
        brightTex.minFilter = THREE.LinearFilter;
        brightTex.magFilter = THREE.LinearFilter;
        brightTex.needsUpdate = true;

        return { tileTexArray, indexTex, brightTex, gridSize };
    }

    function applyGpuTerrainTextures(material, gpuData) {
        const { tileTexArray, indexTex, brightTex, gridSize } = buildGpuTerrainTextures(gpuData);

        material.uniforms.uTileTextures?.value?.dispose?.();
        material.uniforms.uIndexMap?.value?.dispose?.();
        material.uniforms.uBrightnessMap?.value?.dispose?.();

        material.uniforms.uTileTextures.value = tileTexArray;
        material.uniforms.uIndexMap.value = indexTex;
        material.uniforms.uBrightnessMap.value = brightTex;
        if (material.uniforms.uGridSize) material.uniforms.uGridSize.value = gridSize;
        if (material.uniforms.uTileCount) material.uniforms.uTileCount.value = gridSize - 1;
        material.needsUpdate = true;
    }

    return async function rebuildRegionTexture(regionKey, data) {
        if (!data.terrain || !data.meshData) return;

        const rebuildToken = (rebuildTokens.get(regionKey) || 0) + 1;
        rebuildTokens.set(regionKey, rebuildToken);

        const mat = data.terrain.material;
        if (mat?.uniforms?.uTileTextures?.value && mat?.uniforms?.uIndexMap?.value) {
            const gpuData = await loader._buildTerrainGPUData(data.meshData);
            if (rebuildTokens.get(regionKey) !== rebuildToken) return;
            if (gpuData) {
                applyGpuTerrainTextures(mat, gpuData);
                return;
            }
        }

        const textureCanvas = await loader._buildCompositeTexture(data.meshData);
        if (rebuildTokens.get(regionKey) !== rebuildToken) return;
        if (!textureCanvas) return;

        // Update existing material's texture
        if (mat.map) {
            mat.map.image = textureCanvas;
            mat.map.needsUpdate = true;
        } else {
            const texture = new THREE.CanvasTexture(textureCanvas);
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            texture.magFilter = THREE.LinearFilter;
            texture.colorSpace = THREE.SRGBColorSpace;
            mat.map = texture;
            mat.vertexColors = false;
            mat.needsUpdate = true;
        }
    };
}
