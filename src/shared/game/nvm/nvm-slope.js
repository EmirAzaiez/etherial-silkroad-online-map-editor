'use strict';

/**
 * The terrain slope rule of the navmesh generator, on its own so the collision
 * brush can show what a regen will make of a tile without pulling the whole
 * engine (nvm-engine.js is loaded lazily) into the editor bundle.
 *
 * Joymax's rule, recovered from the stock navmeshes (Data/navmesh against the
 * stock Map/*.m, 1500 regions, ~13M tiles, zero mismatch): a tile is blocked
 * when the terrain between ANY two of its four corners rises steeper than 50°,
 * i.e. |Δh| / distance > tan(50°) on one of its 4 sides (distance 20) or on one
 * of its 2 diagonals (distance 20·√2). The old rule here (max - min over the
 * tile >= 20·tan(60°)) left every slope between 50° and 60° walkable.
 */

/**
 * .m tile flags. The game server only reads bit 0 of the .nvm copy (blocked).
 * Joymax's generator writes the .m flag into the .nvm unchanged, plus bit 0
 * when the slope blocks the tile: no .m bit makes a steep tile walkable (bit 1
 * is set on ~180k stock tiles, 35k of them steep and blocked).
 * "Forced walkable" is an editor override, so it lives on a bit no stock map
 * uses (stock uses bits 0, 1, 3, 8, 9, 10; the client only reads the low byte
 * for a debug overlay). It used to be bit 1, which unblocked every stock tile
 * carrying it on the next regen.
 */
export const TILE_FLAG_BLOCKED = 0x01;
export const TILE_FLAG_FORCE_WALKABLE = 0x10;

const TILE_SIZE = 20;
const MAX_RISE_SIDE = TILE_SIZE * Math.tan((50 * Math.PI) / 180); // 23.835
const MAX_RISE_DIAGONAL = MAX_RISE_SIDE * Math.SQRT2;

/**
 * True when a tile with these four corner heights is too steep to walk on.
 * Only applies to tiles without bit 0 (blocked) or the editor's forced-walkable
 * bit (TILE_FLAG_FORCE_WALKABLE): those win over the slope.
 */
export function isTileTooSteep(h00, h10, h01, h11) {
  return (
    Math.abs(h10 - h00) > MAX_RISE_SIDE ||
    Math.abs(h11 - h01) > MAX_RISE_SIDE ||
    Math.abs(h01 - h00) > MAX_RISE_SIDE ||
    Math.abs(h11 - h10) > MAX_RISE_SIDE ||
    Math.abs(h11 - h00) > MAX_RISE_DIAGONAL ||
    Math.abs(h01 - h10) > MAX_RISE_DIAGONAL
  );
}
