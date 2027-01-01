// @ts-nocheck
/**
 * V2 Parser for JMXVMAPO1001 (.o2 object placement files)
 *
 * In-memory model is NORMALIZED:
 *  - mothers: Map<uid, MotherObject>     — one entry per unique home object
 *  - foreignRefs: ForeignRef[]           — cross-region refs (regionID != fileRegionID)
 *
 * Byte-exact preservation is supported via per-mother `originalCells` and per-ref
 * `stale` flag. Untouched objects round-trip identically to Joymax.
 *
 * Cross-region duplicates are GENERATED at save time, not stored in memory.
 *
 * MotherObject shape:
 *  { objID, uid, regionID (== fileRegionID), position {x,y,z}, yaw, isStatic,
 *    isBig, isStruct, short0, lodGroup, boundingRadius?, originalCells?, dirty }
 *
 * ForeignRef shape (a cross-region ref FROM another region's mother, stored in
 * this file's cells):
 *  { objID, uid, regionID (the SOURCE/home region), position, yaw, isStatic,
 *    isBig, isStruct, short0, lodGroup, xBlock, zBlock, stale }
 */

const O2_SIGNATURE = 'JMXVMAPO1001';
const REGION_SIZE = 1920;
const BLOCK_SIZE = 320;

/**
 * Split a regionID back into the (x, y) pair the map folders and the loader's
 * "rx,ry" keys use.
 *
 * The Y byte is masked with 0xff, NOT 0x7f. The loader builds every regionID as
 * `(regionY << 8) | regionX` from the raw folder number, so masking bit 7 away
 * maps dungeon regions (y >= 128) onto the wrong folder — and onto a different
 * region key than the one they were stored under, which is how neighbour
 * lookups silently missed. Both spellings existed side by side in this
 * codebase; this is the one that round-trips.
 */
export function regionXFromID(regionID) {
    return regionID & 0xff;
}

export function regionYFromID(regionID) {
    return (regionID >> 8) & 0xff;
}

/** The loader's `regionO2Data` / `loadedRegions` key for a regionID. */
export function regionKeyFromID(regionID) {
    return `${regionXFromID(regionID)},${regionYFromID(regionID)}`;
}

export function parseO2(arrayBuffer, fileRegionID = null) {
    const rawBuffer = arrayBuffer.slice(0);
    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('ascii');
    let offset = 0;

    function readUint32() { const v = view.getUint32(offset, true); offset += 4; return v; }
    function readUint16() { const v = view.getUint16(offset, true); offset += 2; return v; }
    function readInt16()  { const v = view.getInt16(offset, true);  offset += 2; return v; }
    function readFloat()  { const v = view.getFloat32(offset, true);offset += 4; return v; }
    function readUint8()  { const v = view.getUint8(offset);        offset += 1; return v; }

    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (signature !== O2_SIGNATURE) {
        throw new Error(`Invalid .o2 signature: "${signature}"`);
    }
    offset = 12;

    const mothers = new Map(); // uid → MotherObject
    const foreignRefs = []; // cross-region refs

    for (let zBlock = 0; zBlock < 6; zBlock++) {
        for (let xBlock = 0; xBlock < 6; xBlock++) {
            for (let lodGroup = 0; lodGroup < 4; lodGroup++) {
                const count = readUint16();
                for (let i = 0; i < count; i++) {
                    const objID = readUint32();
                    const posX = readFloat();
                    const posY = readFloat();
                    const posZ = readFloat();
                    const isStatic = readInt16();
                    const yaw = readFloat();
                    const uid = readUint16();
                    const short0 = readUint16();
                    const isBig = readUint8();
                    const isStruct = readUint8();
                    const regionID = readUint16();

                    // Mother = record whose regionID matches the file's region.
                    // If fileRegionID is unknown, default to first-seen regionID per uid.
                    const isMother = fileRegionID == null || regionID === fileRegionID;

                    if (isMother) {
                        let mother = mothers.get(uid);
                        if (!mother) {
                            mother = {
                                objID,
                                uid,
                                regionID,
                                position: { x: posX, y: posY, z: posZ },
                                yaw,
                                isStatic,
                                isBig,
                                isStruct,
                                short0,
                                lodGroup,
                                originalCells: [],
                                dirty: false,
                            };
                            mothers.set(uid, mother);
                        }
                        // Record this cell as one of the mother's original placements
                        mother.originalCells.push([xBlock, zBlock, lodGroup]);
                    } else {
                        // Cross-region ref FROM another region's mother
                        foreignRefs.push({
                            objID,
                            uid,
                            regionID,
                            position: { x: posX, y: posY, z: posZ },
                            yaw,
                            isStatic,
                            isBig,
                            isStruct,
                            short0,
                            lodGroup,
                            xBlock,
                            zBlock,
                            stale: false,
                        });
                    }
                }
            }
        }
    }

    const o2Data = {
        signature,
        fileRegionID,
        mothers,
        foreignRefs,
        rawBuffer,
        dirty: false,
    };
    _attachEntriesGetter(o2Data);
    return o2Data;
}

/**
 * Adds a synthesized `entries` getter for backward-compat with V1 callers
 * that iterate `o2Data.entries`. Returns a flat array of all records
 * (mothers expanded by their cells + foreignRefs).
 *
 * NOTE: reassigning `o2Data.entries = newArray` is NOT supported in V2.
 * Mutations like push/filter on the returned array are lost (it's freshly
 * synthesized on each access).
 */
function _attachEntriesGetter(o2Data) {
    Object.defineProperty(o2Data, 'entries', {
        enumerable: false,
        configurable: true,
        get() {
            const out = [];
            for (const m of o2Data.mothers.values()) {
                const cells =
                    m.originalCells && m.originalCells.length > 0
                        ? m.originalCells
                        : [[
                              Math.max(0, Math.min(5, Math.floor(m.position.x / BLOCK_SIZE))),
                              Math.max(0, Math.min(5, Math.floor(m.position.z / BLOCK_SIZE))),
                              m.lodGroup,
                          ]];
                for (const [xBlock, zBlock, lodGroup] of cells) {
                    out.push({
                        objID: m.objID,
                        position: m.position,
                        isStatic: m.isStatic,
                        yaw: m.yaw,
                        uid: m.uid,
                        short0: m.short0 ?? 0,
                        isBig: m.isBig ? 1 : 0,
                        isStruct: m.isStruct ?? 0,
                        regionID: m.regionID,
                        xBlock,
                        zBlock,
                        lodGroup,
                    });
                }
            }
            for (const ref of o2Data.foreignRefs) {
                if (ref.stale) continue;
                out.push({
                    objID: ref.objID,
                    position: ref.position,
                    isStatic: ref.isStatic,
                    yaw: ref.yaw,
                    uid: ref.uid,
                    short0: ref.short0 ?? 0,
                    isBig: ref.isBig ? 1 : 0,
                    isStruct: ref.isStruct ?? 0,
                    regionID: ref.regionID,
                    xBlock: ref.xBlock,
                    zBlock: ref.zBlock,
                    lodGroup: ref.lodGroup,
                });
            }
            return out;
        },
    });
}

/**
 * Create a brand-new empty o2Data (used when a region had no .o2 file yet).
 */
export function createEmptyO2Data(fileRegionID = null) {
    const o2Data = {
        signature: O2_SIGNATURE,
        fileRegionID,
        mothers: new Map(),
        foreignRefs: [],
        rawBuffer: null,
        dirty: true,
    };
    _attachEntriesGetter(o2Data);
    return o2Data;
}

/**
 * Deep-clone a region's o2Data for a copy/paste into a different region slot.
 * Mothers are re-homed to the new region ID and marked dirty so the save
 * serializer recomputes their cells and injects cross-region refs into the
 * destination's neighbors. foreignRefs are dropped — they describe the SOURCE
 * location's neighbors; the destination's refs are regenerated at save time.
 */
export function cloneO2DataForRegion(o2Data, newFileRegionID) {
    const out = createEmptyO2Data(newFileRegionID);
    if (o2Data?.mothers) {
        for (const m of o2Data.mothers.values()) {
            out.mothers.set(m.uid, {
                ...m,
                position: { ...m.position },
                regionID: newFileRegionID,
                originalCells: m.originalCells ? m.originalCells.map((c) => [...c]) : [],
                dirty: true,
            });
        }
    }
    return out;
}

/**
 * Returns the list of mother objects in this region. Replaces the old
 * getUniqueObjects() function. Each mother is unique (no duplicates).
 */
export function getMothers(o2Data) {
    return [...o2Data.mothers.values()];
}

/**
 * Backward-compat: getUniqueObjects used to return objects with hostBlocks/lodGroups.
 * Now we expose mothers directly, but also synthesize hostBlocks/lodGroups from
 * originalCells for any callers that still read those fields.
 */
export function getUniqueObjects(o2Data) {
    const out = [];
    for (const m of o2Data.mothers.values()) {
        const hostBlocks = [];
        const lodGroups = [];
        const cells = m.originalCells || [];
        for (const [x, z, lod] of cells) {
            const bk = `${x},${z}`;
            if (!hostBlocks.includes(bk)) hostBlocks.push(bk);
            if (!lodGroups.includes(lod)) lodGroups.push(lod);
        }
        // Fallback: if no originalCells (new mother), use home block from position
        if (hostBlocks.length === 0) {
            const xBlock = Math.max(0, Math.min(5, Math.floor(m.position.x / BLOCK_SIZE)));
            const zBlock = Math.max(0, Math.min(5, Math.floor(m.position.z / BLOCK_SIZE)));
            hostBlocks.push(`${xBlock},${zBlock}`);
            lodGroups.push(m.lodGroup);
        }
        out.push({
            ...m,
            hostBlocks,
            lodGroups,
        });
    }
    return out;
}

/**
 * Add a brand-new mother to a region. No cell calculation — that's done at
 * save time by the serializer (bbox + 3x3 min).
 */
export function addMother(o2Data, motherData) {
    const mother = {
        objID: motherData.objID,
        uid: motherData.uid,
        regionID: motherData.regionID,
        position: { ...motherData.position },
        yaw: motherData.yaw ?? 0,
        isStatic: motherData.isStatic ?? -1,
        isBig: motherData.isBig ? 1 : 0,
        isStruct: motherData.isStruct ?? 0,
        short0: motherData.short0 ?? 0,
        lodGroup: motherData.lodGroup ?? 2,
        boundingRadius: motherData.boundingRadius ?? 0,
        originalCells: null, // new mother → no preserved placement
        dirty: true,
    };
    o2Data.mothers.set(mother.uid, mother);
    o2Data.dirty = true;
    return mother;
}

/**
 * Update fields of an existing mother. Marks it dirty so the serializer
 * recomputes its cells from the new position/bbox.
 *
 * @returns the mother when a field actually changed, `null` when the mother
 *          doesn't exist OR when every value was already what it is now.
 *          Callers use that null to skip follow-up work (cross-region ref
 *          rebuilds) for objects that were merely re-synced, not moved.
 */
export function updateMother(o2Data, uid, updates) {
    const mother = o2Data.mothers.get(uid);
    if (!mother) return null;

    // Only a real change may dirty the mother. syncObjectToO2 re-pushes the
    // live transform of EVERY object in a dirty region on save and on unload,
    // so an unconditional dirty flag threw away Joymax's byte-exact
    // originalCells for thousands of objects nobody touched — and made every
    // one of them fire a cross-region ref purge.
    let changed = false;
    const set = (field, value) => {
        if (mother[field] === value) return;
        mother[field] = value;
        changed = true;
    };

    if (updates.position) {
        const p = updates.position;
        if (mother.position.x !== p.x || mother.position.y !== p.y || mother.position.z !== p.z) {
            mother.position = { ...p };
            changed = true;
        }
    }
    if (updates.yaw !== undefined) set('yaw', updates.yaw);
    // The radius is derived from the mesh, not authored: a parsed mother has
    // none, so counting it as a change dirtied every untouched object on its
    // first re-sync and threw its originalCells away. Keep it for the next
    // real change without dirtying anything.
    if (updates.boundingRadius !== undefined) mother.boundingRadius = updates.boundingRadius;
    if (updates.lodGroup !== undefined) set('lodGroup', updates.lodGroup);
    if (updates.isBig !== undefined) set('isBig', updates.isBig);
    if (updates.isStruct !== undefined) set('isStruct', updates.isStruct);
    if (updates.isStatic !== undefined) set('isStatic', updates.isStatic);
    if (updates.short0 !== undefined) set('short0', updates.short0);

    if (!changed) return null;

    mother.dirty = true;
    mother.originalCells = null; // any change invalidates byte-exact preservation
    o2Data.dirty = true;
    return mother;
}

/**
 * Remove a mother from a region. The serializer will skip it on save, and
 * cross-region refs in neighbors should be marked stale (handled by caller).
 */
export function removeMother(o2Data, uid) {
    const had = o2Data.mothers.delete(uid);
    if (had) o2Data.dirty = true;
    return had;
}

/**
 * Mark all foreignRefs in this region that point to the given (uid, objID,
 * homeRegionID) as stale. The serializer will then drop them and regenerate
 * fresh refs from the home region's mother (if it's dirty and still extends
 * into this region).
 *
 * Returns the number of refs marked stale.
 */
export function markForeignRefsStale(o2Data, uid, objID, homeRegionID) {
    let n = 0;
    for (const ref of o2Data.foreignRefs) {
        if (ref.uid === uid && ref.objID === objID && ref.regionID === homeRegionID && !ref.stale) {
            ref.stale = true;
            n++;
        }
    }
    if (n > 0) o2Data.dirty = true;
    return n;
}

/**
 * After a save wrote `.o2` files, make the in-memory model match those bytes.
 *
 * The serializer bakes two things into a file that the model never learned:
 * the cells it computed for dirty mothers, and the cross-region refs it
 * injected into neighbours. A neighbour's `foreignRefs` therefore never held
 * the refs of an object placed or moved this session, so deleting or moving
 * that object after a save found nothing to mark stale, and its copy stayed
 * in the neighbour's file for good.
 *
 * A mother is adopted clean (its written cells become its originalCells) only
 * when the bytes hold exactly its current record and every neighbour its bbox
 * reaches was written in the same save. Otherwise it stays dirty so a later
 * save still injects the refs that neighbour is missing; the serializer drops
 * the adopted copies of such a mother (see `_supersededByDirtyHome`).
 *
 * @param {Map<string, {o2Data, buffer: ArrayBuffer}>} written — region key →
 *        the o2Data that was serialized and the exact bytes written for it.
 * @returns the number of mothers adopted clean.
 */
export function adoptWrittenO2(written) {
    let adopted = 0;
    for (const { o2Data, buffer } of written.values()) {
        if (!o2Data?.mothers || o2Data.fileRegionID == null || !(buffer instanceof ArrayBuffer)) continue;
        let disk;
        try {
            disk = parseO2(buffer, o2Data.fileRegionID);
        } catch (err) {
            console.warn('[O2] could not re-read a written file:', err?.message ?? err);
            continue;
        }
        for (const mother of o2Data.mothers.values()) {
            const onDisk = disk.mothers.get(mother.uid);
            if (!onDisk || !_isWrittenCopyOf(onDisk, mother)) continue;
            if (mother.dirty && !_reachedNeighborsWritten(mother, o2Data.fileRegionID, written)) continue;
            // Positions stay the in-memory doubles: the float32 round-trip is
            // what the serializer writes anyway, and rounding them here would
            // read back as a move on the next sync.
            mother.originalCells = onDisk.originalCells;
            mother.dirty = false;
            adopted++;
        }
        o2Data.foreignRefs = disk.foreignRefs;
    }
    return adopted;
}

function _isWrittenCopyOf(onDisk, mother) {
    return (
        onDisk.objID === mother.objID &&
        onDisk.regionID === mother.regionID &&
        onDisk.position.x === Math.fround(mother.position.x) &&
        onDisk.position.y === Math.fround(mother.position.y) &&
        onDisk.position.z === Math.fround(mother.position.z) &&
        onDisk.yaw === Math.fround(mother.yaw) &&
        onDisk.isStatic === ((mother.isStatic << 16) >> 16) &&
        onDisk.isBig === (mother.isBig ? 1 : 0) &&
        onDisk.isStruct === ((mother.isStruct ?? 0) & 0xff) &&
        onDisk.short0 === ((mother.short0 ?? 0) & 0xffff) &&
        onDisk.lodGroup === mother.lodGroup
    );
}

// Same reach test as the serializer's `_injectNeighborRefs`, seen from the
// home side: the file at (home - d) gets a ref when the mother, shifted by d
// regions, overlaps it.
function _reachedNeighborsWritten(mother, homeRegionID, written) {
    const r = mother.boundingRadius || 0;
    if (r <= 0) return true;
    const homeRx = regionXFromID(homeRegionID);
    const homeRz = regionYFromID(homeRegionID);
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const x = mother.position.x + dx * REGION_SIZE;
            const z = mother.position.z + dz * REGION_SIZE;
            if (x + r < 0 || x - r > REGION_SIZE) continue;
            if (z + r < 0 || z - r > REGION_SIZE) continue;
            if (!written.has(`${homeRx - dx},${homeRz - dz}`)) return false;
        }
    }
    return true;
}

// ─── Backward-compat shims for V1 callers ──────────────────────
// These map old function names to the new model. As callers are migrated to
// the new API (addMother/updateMother/removeMother), these can be removed.

/**
 * @deprecated Use addMother instead.
 */
export function addO2Object(o2Data, { objID, position, yaw, uid, regionID, isBig, isStruct, lodGroup, boundingRadius, short0, isStatic }) {
    return addMother(o2Data, {
        objID,
        uid,
        regionID,
        position,
        yaw,
        isStatic: isStatic ?? -1,
        isBig,
        isStruct,
        short0: short0 ?? 0,
        lodGroup,
        boundingRadius,
    });
}

/**
 * @deprecated Use updateMother(o2Data, uid, {...}) instead.
 */
export function updateO2Object(o2Data, uid, objID, newPosition, newYaw, boundingRadius, regionID = null) {
    const mother = o2Data.mothers.get(uid);
    if (!mother) return false;
    if (objID != null && mother.objID !== objID) return false;
    if (regionID != null && mother.regionID !== regionID) return false;
    // Truthy only when something actually moved — see updateMother.
    return Boolean(updateMother(o2Data, uid, {
        position: newPosition,
        yaw: newYaw,
        boundingRadius,
    }));
}

/**
 * @deprecated Use removeMother(o2Data, uid) instead. The regionID/objID filters
 * are honored for safety but only one mother per uid should exist in V2.
 */
export function deleteO2Object(o2Data, uid, objID = null, regionID = null) {
    const mother = o2Data.mothers.get(uid);
    if (!mother) return;
    if (objID != null && mother.objID !== objID) return;
    if (regionID != null && mother.regionID !== regionID) return;
    removeMother(o2Data, uid);
}
