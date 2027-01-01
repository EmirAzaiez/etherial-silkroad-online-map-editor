// @ts-nocheck
export function createTerrainToolTextureBrush({
    loader,
    terrainStore,
    textureController,
    setStatus,
    raycastTerrain,
    rebuildRegionTexture,
    REGION_SIZE,
    GRID_SIZE,
    CELL_SIZE,
}) {
    // The eyedropper records the scale it read alongside the texture it read it
    // from. Painting then reproduces exactly what was picked instead of leaving
    // whatever scale the destination vertex happened to carry. Only honoured
    // while the active texture is still the picked one — choosing another tile
    // from the palette drops back to "keep the destination's scale".
    let pickedScale = null;
    let pickedScaleFor = -1;

    function isInBrush(dx, dz, radius) {
        return dx * dx + dz * dz <= radius * radius;
    }

    function normalizeTextureId(textureID) {
        // .m stores textureID as 10 bits (bits 0-9). Upper 6 bits = textureScale.
        return textureID & 0x3ff;
    }

    function activeScale(activeTextureID) {
        return pickedScaleFor === activeTextureID ? pickedScale : null;
    }

    function setVertexTexture(vertex, textureID, scale) {
        if (!vertex) return false;
        const nextTextureID = normalizeTextureId(textureID);
        let changed = false;
        if (vertex.textureID !== nextTextureID) {
            vertex.textureID = nextTextureID;
            changed = true;
        }
        if (scale != null && vertex.textureScale !== scale) {
            vertex.textureScale = scale;
            changed = true;
        }
        return changed;
    }

    /**
     * Index a region's 36 blocks by (xBlock, zBlock).
     *
     * Every vertex lookup used to run `blocks.find(...)` — up to 9 of them per
     * painted vertex, over a 36-entry array, on every frame of a drag.
     */
    function blockIndex(meshData) {
        const map = new Map();
        for (const block of meshData.blocks) map.set(block.zBlock * 6 + block.xBlock, block);
        return map;
    }

    const blockAt = (index, bx, bz) => (bx < 0 || bx > 5 || bz < 0 || bz > 5 ? null : index.get(bz * 6 + bx) || null);

    /**
     * Vertex layout of the terrain geometry (see createTerrainMeshGPU):
     * a PlaneGeometry rotated -90° on X then scaled by -1 on X, so for
     * vertex i, with gx = i % 97 and gz = (i / 97 | 0):
     *     x = REGION_SIZE / 2 - gx * CELL_SIZE
     *     z = gz * CELL_SIZE - REGION_SIZE / 2
     * Verified against the real attribute before it is relied on.
     */
    function layoutMatches(posAttr) {
        const half = REGION_SIZE / 2;
        const EPS = 0.01;
        // Vertex 1 is (gx=1, gz=0) — enough to catch a flipped or unscaled plane.
        return Math.abs(posAttr.getX(1) - (half - CELL_SIZE)) < EPS
            && Math.abs(posAttr.getZ(1) + half) < EPS;
    }

    function pickTextureUnderCursor() {
        const hit = raycastTerrain();
        if (!hit) return;

        const worldX = hit.point.x;
        const worldZ = hit.point.z;

        for (const [, data] of loader.loadedRegions) {
            const mesh = data.terrain;
            if (!mesh || !data.meshData) continue;
            const localX = worldX - mesh.position.x;
            const localZ = worldZ - mesh.position.z;
            const half = REGION_SIZE / 2;
            if (localX < -half || localX > half || localZ < -half || localZ > half) continue;

            const posAttr = mesh.geometry.attributes.position;
            let closestIdx = -1;
            let closestDist = Infinity;
            for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
                const vx = posAttr.getX(i);
                const vz = posAttr.getZ(i);
                const dist = (vx - localX) ** 2 + (vz - localZ) ** 2;
                if (dist < closestDist) {
                    closestDist = dist;
                    closestIdx = i;
                }
            }
            if (closestIdx < 0) continue;

            const globalX = closestIdx % GRID_SIZE;
            const globalZ = Math.floor(closestIdx / GRID_SIZE);
            const bx = Math.min(5, Math.floor(globalX / 16));
            const bz = Math.min(5, Math.floor(globalZ / 16));
            const vxLocal = globalX - bx * 16;
            const vzLocal = globalZ - bz * 16;
            const block = blockAt(blockIndex(data.meshData), bx, bz);
            if (!block) continue;
            const vertex = block.vertices[vzLocal * 17 + vxLocal];
            if (!vertex) continue;

            const pickedTextureID = normalizeTextureId(vertex.textureID);
            pickedScale = vertex.textureScale ?? null;
            pickedScaleFor = pickedTextureID;
            textureController.setActiveTexture(pickedTextureID);
            setStatus(`Picked texture: ${pickedTextureID}`);
            return;
        }
    }

    function applyTextureBrush(worldX, worldZ) {
        const radius = terrainStore.getState().texRadius;
        const brushRadiusWorld = radius * CELL_SIZE;
        const activeTextureID = normalizeTextureId(textureController.getActiveTextureId());
        const scale = activeScale(activeTextureID);

        for (const [key, data] of loader.loadedRegions) {
            const mesh = data.terrain;
            if (!mesh || !data.meshData) continue;

            const localX = worldX - mesh.position.x;
            const localZ = worldZ - mesh.position.z;
            const half = REGION_SIZE / 2;

            if (localX < -half - brushRadiusWorld || localX > half + brushRadiusWorld) continue;
            if (localZ < -half - brushRadiusWorld || localZ > half + brushRadiusWorld) continue;

            const posAttr = mesh.geometry.attributes.position;

            // Only the vertices the brush disc can actually reach. Scanning all
            // 9409 of them for every loaded region, every frame of a drag, was
            // the single most expensive thing the texture tool did.
            let gxMin = 0, gxMax = GRID_SIZE - 1, gzMin = 0, gzMax = GRID_SIZE - 1;
            if (layoutMatches(posAttr)) {
                gxMin = Math.max(0, Math.ceil((half - localX - brushRadiusWorld) / CELL_SIZE));
                gxMax = Math.min(GRID_SIZE - 1, Math.floor((half - localX + brushRadiusWorld) / CELL_SIZE));
                gzMin = Math.max(0, Math.ceil((localZ - brushRadiusWorld + half) / CELL_SIZE));
                gzMax = Math.min(GRID_SIZE - 1, Math.floor((localZ + brushRadiusWorld + half) / CELL_SIZE));
                if (gxMin > gxMax || gzMin > gzMax) continue;
            }

            const index = blockIndex(data.meshData);
            let modified = false;

            for (let globalZ = gzMin; globalZ <= gzMax; globalZ++) {
                for (let globalX = gxMin; globalX <= gxMax; globalX++) {
                    const i = globalZ * GRID_SIZE + globalX;
                    const dx = posAttr.getX(i) - localX;
                    const dz = posAttr.getZ(i) - localZ;

                    if (!isInBrush(dx, dz, brushRadiusWorld)) continue;

                    const bx = Math.min(5, Math.floor(globalX / 16));
                    const bz = Math.min(5, Math.floor(globalZ / 16));
                    const vxLocal = globalX - bx * 16;
                    const vzLocal = globalZ - bz * 16;

                    const block = blockAt(index, bx, bz);
                    if (!block) continue;

                    const vertex = block.vertices[vzLocal * 17 + vxLocal];
                    if (setVertexTexture(vertex, activeTextureID, scale)) modified = true;

                    // A vertex on a block seam is stored once per adjacent block;
                    // every copy has to be written or the seam shows up in-game.
                    const onXMin = vxLocal === 0;
                    const onXMax = vxLocal === 16;
                    const onZMin = vzLocal === 0;
                    const onZMax = vzLocal === 16;
                    if (!onXMin && !onXMax && !onZMin && !onZMax) continue;

                    const write = (abx, abz, avx, avz) => {
                        const adj = blockAt(index, abx, abz);
                        if (!adj) return;
                        if (setVertexTexture(adj.vertices[avz * 17 + avx], activeTextureID, scale)) modified = true;
                    };

                    if (onXMin) write(bx - 1, bz, 16, vzLocal);
                    if (onXMax) write(bx + 1, bz, 0, vzLocal);
                    if (onZMin) write(bx, bz - 1, vxLocal, 16);
                    if (onZMax) write(bx, bz + 1, vxLocal, 0);
                    if (onXMin && onZMin) write(bx - 1, bz - 1, 16, 16);
                    if (onXMax && onZMin) write(bx + 1, bz - 1, 0, 16);
                    if (onXMin && onZMax) write(bx - 1, bz + 1, 16, 0);
                    if (onXMax && onZMax) write(bx + 1, bz + 1, 0, 0);
                }
            }

            if (!modified) continue;

            data.meshData.dirty = true;
            rebuildRegionTexture(key, data);

            propagateToNeighbors(key, data, index);
        }
    }

    /** Copy this region's border vertices into every neighbour that shares them. */
    function propagateToNeighbors(key, data, index) {
        const [rx, ry] = key.split(',').map(Number);

        const copy = (sv, dv) => {
            if (!sv || !dv) return false;
            let changed = false;
            if (dv.textureID !== sv.textureID) {
                dv.textureID = sv.textureID;
                changed = true;
            }
            if (dv.textureScale !== sv.textureScale) {
                dv.textureScale = sv.textureScale;
                changed = true;
            }
            return changed;
        };

        const edges = [
            { dx: -1, dz: 0, srcBx: 0, srcVx: 0, dstBx: 5, dstVx: 16, axis: 'x' },
            { dx: 1, dz: 0, srcBx: 5, srcVx: 16, dstBx: 0, dstVx: 0, axis: 'x' },
            { dx: 0, dz: -1, srcBz: 0, srcVz: 0, dstBz: 5, dstVz: 16, axis: 'z' },
            { dx: 0, dz: 1, srcBz: 5, srcVz: 16, dstBz: 0, dstVz: 0, axis: 'z' },
            // Corners. Without these the single vertex shared with the diagonal
            // region kept its old texture — a one-pixel seam at every region
            // corner you painted across.
            { dx: -1, dz: -1, corner: [0, 0, 0, 0, 5, 5, 16, 16] },
            { dx: 1, dz: -1, corner: [5, 0, 16, 0, 0, 5, 0, 16] },
            { dx: -1, dz: 1, corner: [0, 5, 0, 16, 5, 0, 16, 0] },
            { dx: 1, dz: 1, corner: [5, 5, 16, 16, 0, 0, 0, 0] },
        ];

        for (const edge of edges) {
            const nKey = `${rx + edge.dx},${ry + edge.dz}`;
            const nData = loader.loadedRegions.get(nKey);
            if (!nData?.meshData) continue;
            const nIndex = blockIndex(nData.meshData);
            let nModified = false;

            if (edge.corner) {
                const [sbx, sbz, svx, svz, dbx, dbz, dvx, dvz] = edge.corner;
                const srcBlock = blockAt(index, sbx, sbz);
                const dstBlock = blockAt(nIndex, dbx, dbz);
                if (srcBlock && dstBlock) {
                    if (copy(srcBlock.vertices[svz * 17 + svx], dstBlock.vertices[dvz * 17 + dvx])) nModified = true;
                }
            } else if (edge.axis === 'x') {
                for (let bz = 0; bz < 6; bz++) {
                    const srcBlock = blockAt(index, edge.srcBx, bz);
                    const dstBlock = blockAt(nIndex, edge.dstBx, bz);
                    if (!srcBlock || !dstBlock) continue;
                    for (let vz = 0; vz < 17; vz++) {
                        if (copy(srcBlock.vertices[vz * 17 + edge.srcVx], dstBlock.vertices[vz * 17 + edge.dstVx])) {
                            nModified = true;
                        }
                    }
                }
            } else {
                for (let bx = 0; bx < 6; bx++) {
                    const srcBlock = blockAt(index, bx, edge.srcBz);
                    const dstBlock = blockAt(nIndex, bx, edge.dstBz);
                    if (!srcBlock || !dstBlock) continue;
                    for (let vx = 0; vx < 17; vx++) {
                        if (copy(srcBlock.vertices[edge.srcVz * 17 + vx], dstBlock.vertices[edge.dstVz * 17 + vx])) {
                            nModified = true;
                        }
                    }
                }
            }

            if (nModified) {
                nData.meshData.dirty = true;
                rebuildRegionTexture(nKey, nData);
            }
        }
    }

    return {
        pickTextureUnderCursor,
        applyTextureBrush,
    };
}
