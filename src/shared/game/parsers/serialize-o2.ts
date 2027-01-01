// @ts-nocheck
/**
 * Client-safe inspection for JMXVMAPO1001 (.o2 object placement files).
 *
 * Only the pure `shouldSerializeRegion` predicate the save flow needs to decide
 * which regions to re-serialize. The binary writer (`serializeO2` and its
 * helpers) lives in `./o2-serialize`.
 */

import { regionXFromID, regionYFromID } from './o2';

const REGION_SIZE = 1920;

/**
 * Returns true if this region needs to be re-serialized — either because
 * its own state changed (dirty), or because a neighbor's dirty mother has
 * a bbox extending into this region (will inject a cross-region ref).
 *
 * Used by the save flow to expand the dirtyKeys set so cascading
 * cross-region changes propagate correctly.
 */
export function shouldSerializeRegion(o2Data, allRegions) {
    if (o2Data.dirty) return true;
    return _anyDirtyNeighbor(o2Data, allRegions);
}

function _anyDirtyNeighbor(o2Data, allRegions) {
    if (!allRegions || o2Data.fileRegionID == null) return false;
    const fileRx = regionXFromID(o2Data.fileRegionID);
    const fileRz = regionYFromID(o2Data.fileRegionID);
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nKey = `${fileRx + dx},${fileRz + dz}`;
            const neighbor = allRegions.get(nKey);
            if (!neighbor?.mothers) continue;
            for (const m of neighbor.mothers.values()) {
                if (!m.dirty) continue;
                const r = m.boundingRadius || 0;
                if (r <= 0) continue;
                // Does this mother's bbox actually extend INTO our region?
                const ourLocalX = m.position.x + dx * REGION_SIZE;
                const ourLocalZ = m.position.z + dz * REGION_SIZE;
                if (ourLocalX + r < 0 || ourLocalX - r > REGION_SIZE) continue;
                if (ourLocalZ + r < 0 || ourLocalZ - r > REGION_SIZE) continue;
                return true;
            }
        }
    }
    return false;
}
