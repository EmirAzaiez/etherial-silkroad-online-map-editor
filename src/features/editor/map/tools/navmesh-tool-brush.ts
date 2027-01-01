// @ts-nocheck
import { updateNvmTileColor } from '@/features/editor/map/tools/navmesh-tool-overlays';
import { isTileTooSteep, TILE_FLAG_BLOCKED, TILE_FLAG_FORCE_WALKABLE } from '@/shared/game/nvm/nvm-slope';

function nextTileFlag(currentFlag, paintValue) {
    if (paintValue === 2) return (currentFlag | TILE_FLAG_FORCE_WALKABLE) & ~TILE_FLAG_BLOCKED;
    if (paintValue === 1) return currentFlag & ~(TILE_FLAG_BLOCKED | TILE_FLAG_FORCE_WALKABLE);
    return (currentFlag | TILE_FLAG_BLOCKED) & ~TILE_FLAG_FORCE_WALKABLE;
}

/**
 * Write the painted collision state into the .m tile flag.
 * Returns true when something actually changed.
 */
function applyWalkabilityToTileFlag(tile, nvmData, tileIndex, paintValue) {
    const currentFlag = tile?.flag ?? nvmData.tileFlags?.[tileIndex] ?? 0;
    const nextFlag = nextTileFlag(currentFlag, paintValue);

    let changed = false;
    if (tile && (tile.flag !== nextFlag || tile.blocked !== (paintValue === 0))) {
        tile.flag = nextFlag;
        tile.blocked = paintValue === 0;
        changed = true;
    }
    if (nvmData.tileFlags && nvmData.tileFlags[tileIndex] !== nextFlag) {
        nvmData.tileFlags[tileIndex] = nextFlag;
        changed = true;
    }
    return changed;
}

/**
 * What the navmesh regen will make of a tile painted "Walkable". That mode
 * clears both flags and lets the terrain decide (Forced Walkable is the
 * override), so a tile steeper than the regen's slope limit stays blocked.
 * It used to be drawn green anyway and only turned out blocked in game.
 */
function walkableVerdict(terrain, col, row) {
    // The terrain geometry, not meshData: brush edits only reach meshData at
    // save (loader.syncTerrainHeights), and the save is what the regen reads.
    const pos = terrain.geometry.attributes.position;
    const h = (x, z) => pos.getY(z * 97 + x);
    return isTileTooSteep(h(col, row), h(col + 1, row), h(col, row + 1), h(col + 1, row + 1)) ? 0 : 1;
}

/**
 * Paint the brush at a world position. Returns how many tiles painted
 * "Walkable" stay blocked because of the slope, so the tool can say so.
 */
export function applyNvmBrush(runtime, { loader, regionSize, nvmTileSize, navmeshStore }, worldX, worldZ) {
    const radius = navmeshStore.getState().brushRadius;
    const brushRadiusWorld = radius * nvmTileSize;
    const paintValue = runtime.nvmPaintMode === 'forced' ? 2 : runtime.nvmPaintMode === 'walkable' ? 1 : 0;
    let steepTiles = 0;

    for (const [key, data] of loader.loadedRegions) {
        const mesh = data.terrain;
        if (!mesh || !data.nvmData) continue;

        const tx = mesh.position.x;
        const tz = mesh.position.z;
        const localX = worldX - tx;
        const localZ = worldZ - tz;
        const half = regionSize / 2;
        if (localX < -half - brushRadiusWorld || localX > half + brushRadiusWorld) continue;
        if (localZ < -half - brushRadiusWorld || localZ > half + brushRadiusWorld) continue;

        const overlay = runtime.nvmTileOverlays.get(key);
        if (!overlay) continue;

        let modified = false;

        for (let row = 0; row < 96; row += 1) {
            for (let col = 0; col < 96; col += 1) {
                const nvmCX = (col + 0.5) * nvmTileSize;
                const nvmCZ = (row + 0.5) * nvmTileSize;
                const tileCenterX = tx + 960 - nvmCX;
                const tileCenterZ = tz + nvmCZ - 960;
                const dx = tileCenterX - worldX;
                const dz = tileCenterZ - worldZ;
                const dist = Math.sqrt(dx * dx + dz * dz);

                if (dist > brushRadiusWorld) continue;

                const tileIndex = row * 96 + col;
                const blockX = Math.floor(col / 16);
                const blockZ = Math.floor(row / 16);
                const lx = col % 16;
                const lz = row % 16;
                const block = data.meshData?.blocks.find((b) => b.xBlock === blockX && b.zBlock === blockZ);
                const shown = paintValue === 1 ? walkableVerdict(mesh, col, row) : paintValue;
                if (paintValue === 1 && shown === 0) steepTiles += 1;

                if (data.nvmData.walkability[tileIndex] !== shown) {
                    data.nvmData.walkability[tileIndex] = shown;
                    updateNvmTileColor(overlay, tileIndex, shown);

                    if (!data.nvmData.forcedWalkable) data.nvmData.forcedWalkable = new Set();
                    if (paintValue === 2) {
                        data.nvmData.forcedWalkable.add(tileIndex);
                    } else {
                        data.nvmData.forcedWalkable.delete(tileIndex);
                    }
                    modified = true;
                }

                // Outside the walkability guard on purpose. Walkability is
                // derived from slope as well as from flags, so a tile the
                // terrain already made unwalkable reads as "blocked" before
                // you paint it blocked — and the .m flag never got written.
                // The tile then looked painted in the editor and shipped
                // unpainted, which is only visible once you're in-game.
                if (block) {
                    const tile = block.tiles[lz * 16 + lx];
                    if (applyWalkabilityToTileFlag(tile, data.nvmData, tileIndex, paintValue)) {
                        data.meshData.dirty = true;
                    }
                }
            }
        }

        if (modified) overlay.colorAttr.needsUpdate = true;
    }
    return steepTiles;
}
