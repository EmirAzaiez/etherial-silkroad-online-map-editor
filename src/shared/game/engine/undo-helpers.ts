// @ts-nocheck
import { GRID_SIZE, REGION_SIZE } from './constants';
import { recomputeNormalsPartial } from './terrain-utils';

const VERTS_PER_BLOCK = 17 * 17;
const TILES_PER_BLOCK = 16 * 16;

/**
 * Create undo helper functions for terrain/texture/navmesh brush operations.
 */
export function createUndoHelpers(undoManager, loader, syncBorderVertices, rebuildRegionTexture, navmeshTool, refreshShadowVisual) {
    let _brushActive = false;

    /**
     * Regions a brush stroke can reach.
     *
     * A stroke used to snapshot EVERY loaded region. With the default load
     * radius the editor keeps a 15x15 neighbourhood alive, so one mouse-down
     * copied ~8 MB of heights (or ~5 MB of texture IDs) for 225 regions of
     * which the brush touches two or three — twice per stroke, fifty strokes
     * deep. That is where the tab's memory went.
     *
     * `area` is {worldX, worldZ, radius} in world units; callers that can't
     * describe their footprint (whole-region ops, path/compose passes) pass
     * nothing and still get the old all-regions behaviour.
     */
    function regionsInStrokeArea(area) {
        const out = [];
        const half = REGION_SIZE / 2;
        for (const [key, data] of loader.loadedRegions) {
            if (area && data.terrain) {
                const dx = Math.abs(area.worldX - data.terrain.position.x) - half;
                const dz = Math.abs(area.worldZ - data.terrain.position.z) - half;
                const reach = area.radius || 0;
                if (dx > reach || dz > reach) continue;
            }
            out.push([key, data]);
        }
        return out;
    }

    /** Snapshot all vertex Y values for a terrain mesh */
    function snapshotTerrainHeights(mesh) {
        const posAttr = mesh.geometry.attributes.position;
        const arr = new Float32Array(posAttr.count);
        for (let i = 0; i < posAttr.count; i++) arr[i] = posAttr.getY(i);
        return arr;
    }

    /** Restore vertex Y values and recompute normals */
    function restoreTerrainHeights(mesh, heights) {
        const posAttr = mesh.geometry.attributes.position;
        for (let i = 0; i < heights.length; i++) posAttr.setY(i, heights[i]);
        posAttr.needsUpdate = true;
        recomputeNormalsPartial(mesh.geometry, 0, GRID_SIZE - 1, 0, GRID_SIZE - 1);
    }

    /**
     * Snapshot textureIDs (and the textureScale that shares their 16 bits in
     * the .m) for all blocks in a region. The texture brush writes the picked
     * scale too, so undoing the IDs alone left the scale change in the file.
     * Typed arrays, not arrays of plain JS arrays: a textureID is 10 bits,
     * and the boxed version cost roughly four times the memory for the same
     * data — multiplied by every loaded region and every history slot.
     */
    function snapshotTextureIDs(meshData) {
        const blocks = meshData.blocks;
        const textureIDs = new Uint16Array(blocks.length * VERTS_PER_BLOCK);
        const textureScales = new Uint8Array(blocks.length * VERTS_PER_BLOCK);
        let off = 0;
        for (const block of blocks) {
            const verts = block.vertices;
            for (let i = 0; i < verts.length; i++) {
                textureIDs[off + i] = verts[i].textureID;
                textureScales[off + i] = verts[i].textureScale ?? 0;
            }
            off += VERTS_PER_BLOCK;
        }
        return { textureIDs, textureScales };
    }

    /** Restore textureIDs + textureScales for all blocks in a region */
    function restoreTextureIDs(meshData, snap) {
        const blocks = meshData.blocks;
        let off = 0;
        for (const block of blocks) {
            const verts = block.vertices;
            for (let i = 0; i < verts.length; i++) {
                verts[i].textureID = snap.textureIDs[off + i];
                if (snap.textureScales) verts[i].textureScale = snap.textureScales[off + i];
            }
            off += VERTS_PER_BLOCK;
        }
        meshData.dirty = true;
    }

    /**
     * Snapshot everything an NVM paint touches.
     *
     * Walkability alone was not enough: the brush also writes the collision
     * bits into meshData.blocks[].tiles[].flag (that is what actually reaches
     * the .m file) and into nvmData.tileFlags. Undoing only the walkability
     * array rolled back the overlay while leaving the map file painted, so
     * what you saw and what you saved drifted apart permanently.
     */
    function snapshotNvm(data) {
        const snap = { walkability: new Uint8Array(data.nvmData.walkability) };
        if (data.nvmData.tileFlags) snap.tileFlags = new Uint8Array(data.nvmData.tileFlags);
        if (data.meshData?.blocks) {
            const blocks = data.meshData.blocks;
            const meshTileFlags = new Uint8Array(blocks.length * TILES_PER_BLOCK);
            let off = 0;
            for (const block of blocks) {
                const tiles = block.tiles;
                for (let i = 0; i < tiles.length; i++) meshTileFlags[off + i] = tiles[i].flag;
                off += TILES_PER_BLOCK;
            }
            snap.meshTileFlags = meshTileFlags;
        }
        return snap;
    }

    function restoreNvm(data, snap) {
        // In place when possible — overlays and the brush hold on to this array.
        if (data.nvmData.walkability?.length === snap.walkability.length) {
            data.nvmData.walkability.set(snap.walkability);
        } else {
            data.nvmData.walkability = new Uint8Array(snap.walkability);
        }
        if (snap.tileFlags && data.nvmData.tileFlags) {
            data.nvmData.tileFlags.set(snap.tileFlags);
        }
        // forcedWalkable is exactly "walkability === 2" (see
        // initializeNvmWalkability), so rebuild it rather than store it twice.
        const forced = new Set();
        for (let i = 0; i < data.nvmData.walkability.length; i++) {
            if (data.nvmData.walkability[i] === 2) forced.add(i);
        }
        data.nvmData.forcedWalkable = forced;

        if (snap.meshTileFlags && data.meshData?.blocks) {
            const blocks = data.meshData.blocks;
            let off = 0;
            for (const block of blocks) {
                const tiles = block.tiles;
                for (let i = 0; i < tiles.length; i++) {
                    const flag = snap.meshTileFlags[off + i];
                    tiles[i].flag = flag;
                    tiles[i].blocked = (flag & 1) === 1;
                }
                off += TILES_PER_BLOCK;
            }
            data.meshData.dirty = true;
        }
    }

    /** Snapshot the 96×96 lightmap byte grid for a region. */
    function snapshotLightmap96(lightmap) {
        return new Uint8Array(lightmap.lightmap96);
    }

    /** Set the restore function for snapshot-based undo */
    undoManager.restoreFn = (snapshots) => {
        const restoredTerrainMeshes = [];
        for (const [, snap] of snapshots) {
            if (snap.type === 'extra') {
                snap.apply(snap.state);
                continue;
            }
            const data = loader.loadedRegions.get(snap.regionKey);
            if (!data) continue;

            if (snap.type === 'terrain') {
                if (data.terrain) {
                    restoreTerrainHeights(data.terrain, snap.heights);
                    restoredTerrainMeshes.push(data.terrain);
                    if (data.meshData) data.meshData.dirty = true;
                }
            } else if (snap.type === 'texture') {
                if (data.meshData) {
                    restoreTextureIDs(data.meshData, snap);
                    rebuildRegionTexture(snap.regionKey, data);
                }
            } else if (snap.type === 'navmesh') {
                if (data.nvmData) {
                    restoreNvm(data, snap);
                    const overlay = navmeshTool.getNvmTileOverlay(snap.regionKey);
                    if (overlay) navmeshTool.updateNvmOverlayColors(overlay, data.nvmData.walkability);
                }
            } else if (snap.type === 'shadow') {
                if (data.lightmap) {
                    data.lightmap.lightmap96 = new Uint8Array(snap.lightmap96);
                    data.lightmap._dirty = true;
                    if (data.meshData) data.meshData.dirty = true;
                    if (refreshShadowVisual) refreshShadowVisual(data);
                }
            }
        }
        // Sync borders after terrain restore. This takes the restored THREE
        // meshes — it used to be handed region-key strings, which made every
        // iteration hit the `!mesh.userData` guard and the whole pass a no-op.
        if (restoredTerrainMeshes.length > 0) syncBorderVertices(restoredTerrainMeshes);
    };

    /**
     * Begin a brush-stroke undo action, snapshotting affected regions.
     * @param {string} label
     * @param {'terrain'|'height'|'texture'|'navmesh'|'shadow'} snapshotMode
     * @param {{worldX:number, worldZ:number, radius:number}} [area]
     *        Brush footprint in world units. Omit for whole-map operations.
     * @param {Array<{key:string, capture:Function, apply:Function}>} [extras]
     *        State the region snapshots don't cover (water blocks, object Y):
     *        capture() returns a value, apply(value) puts it back. Captured
     *        here and again at endBrushUndo, like the region snapshots.
     */
    function beginBrushUndo(label, snapshotMode, area = null, extras = null) {
        if (!_brushActive) {
            _brushActive = true;
            undoManager.beginAction(label);
        }

        // Runs on every frame of the stroke, not just the first: dragging the
        // brush into a region that wasn't under the cursor at mouse-down still
        // has to be captured. undoManager.hasSnapshot() makes the repeat scans
        // free — a region is only ever copied once per stroke.
        for (const [key, data] of regionsInStrokeArea(area)) {
            if (snapshotMode === 'texture') {
                if (data.meshData && !undoManager.hasSnapshot(`tex:${key}`)) {
                    undoManager.snapshot(`tex:${key}`, {
                        type: 'texture',
                        regionKey: key,
                        ...snapshotTextureIDs(data.meshData),
                    });
                }
            } else if (snapshotMode === 'navmesh') {
                if (data.nvmData && !undoManager.hasSnapshot(`nvm:${key}`)) {
                    undoManager.snapshot(`nvm:${key}`, {
                        type: 'navmesh',
                        regionKey: key,
                        ...snapshotNvm(data),
                    });
                }
            } else if (snapshotMode === 'shadow') {
                if (data.lightmap?.lightmap96 && !undoManager.hasSnapshot(`shadow:${key}`)) {
                    undoManager.snapshot(`shadow:${key}`, {
                        type: 'shadow',
                        regionKey: key,
                        lightmap96: snapshotLightmap96(data.lightmap),
                    });
                }
            } else {
                if (data.terrain && !undoManager.hasSnapshot(`terrain:${key}`)) {
                    undoManager.snapshot(`terrain:${key}`, {
                        type: 'terrain',
                        regionKey: key,
                        heights: snapshotTerrainHeights(data.terrain),
                    });
                }
            }
        }

        for (const extra of extras ?? []) {
            if (undoManager.hasSnapshot(`extra:${extra.key}`)) continue;
            undoManager.snapshot(`extra:${extra.key}`, {
                type: 'extra',
                capture: extra.capture,
                apply: extra.apply,
                state: extra.capture(),
            });
        }
    }

    /** End a brush-stroke undo action, capturing final state */
    function endBrushUndo() {
        if (!_brushActive) return;
        _brushActive = false;

        undoManager.commitAction((beforeMap) => {
            const afterMap = new Map();
            for (const [key, snap] of beforeMap) {
                const data = loader.loadedRegions.get(snap.regionKey);
                if (snap.type === 'terrain' && data?.terrain) {
                    afterMap.set(key, {
                        type: 'terrain',
                        regionKey: snap.regionKey,
                        heights: snapshotTerrainHeights(data.terrain),
                    });
                } else if (snap.type === 'texture' && data?.meshData) {
                    afterMap.set(key, {
                        type: 'texture',
                        regionKey: snap.regionKey,
                        ...snapshotTextureIDs(data.meshData),
                    });
                } else if (snap.type === 'navmesh' && data?.nvmData) {
                    afterMap.set(key, {
                        type: 'navmesh',
                        regionKey: snap.regionKey,
                        ...snapshotNvm(data),
                    });
                } else if (snap.type === 'shadow' && data?.lightmap) {
                    afterMap.set(key, {
                        type: 'shadow',
                        regionKey: snap.regionKey,
                        lightmap96: snapshotLightmap96(data.lightmap),
                    });
                } else if (snap.type === 'extra') {
                    afterMap.set(key, { ...snap, state: snap.capture() });
                }
            }
            return afterMap;
        });
    }

    return { beginBrushUndo, endBrushUndo };
}
