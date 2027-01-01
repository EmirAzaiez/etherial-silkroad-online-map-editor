// @ts-nocheck
/**
 * o2-manifest.ts — JSON transport for the in-memory regionO2Data map.
 *
 * The .o2 serializer needs cross-region context: to serialize one region it
 * reads every neighbor's dirty mothers (for ref injection). So the client ships
 * the ENTIRE regionO2Data map (dirty AND clean regions), the server rebuilds it
 * as a Map, and runs the proprietary `serializeO2` per target region.
 *
 * This is plain data (no proprietary layout), safe in the client bundle. The
 * mother/ref field lists live here ONCE so the encode and decode sides cannot
 * drift — a forgotten field would produce divergent .o2 output (see plan risk 3).
 */

function encodePos(p) {
    return { x: p.x, y: p.y, z: p.z };
}

function encodeMother(m) {
    return {
        objID: m.objID,
        position: encodePos(m.position),
        isStatic: m.isStatic,
        yaw: m.yaw,
        uid: m.uid,
        short0: m.short0 ?? 0,
        isBig: m.isBig ? 1 : 0,
        isStruct: m.isStruct ?? 0,
        regionID: m.regionID,
        dirty: !!m.dirty,
        boundingRadius: m.boundingRadius || 0,
        originalCells: m.originalCells || null,
        lodGroup: m.lodGroup,
    };
}

function encodeRef(r) {
    return {
        objID: r.objID,
        position: encodePos(r.position),
        isStatic: r.isStatic,
        yaw: r.yaw,
        uid: r.uid,
        short0: r.short0 ?? 0,
        isBig: r.isBig ? 1 : 0,
        isStruct: r.isStruct ?? 0,
        regionID: r.regionID,
        stale: !!r.stale,
        zBlock: r.zBlock,
        xBlock: r.xBlock,
        lodGroup: r.lodGroup,
    };
}

/**
 * Build the full manifest: an array of [key, entry] pairs (key = "rx,ry").
 * @param {Map<string, O2Data>} regionO2Data
 */
export function buildO2Manifest(regionO2Data) {
    const out = [];
    for (const [key, o2Data] of regionO2Data) {
        if (!(o2Data?.mothers instanceof Map)) {
            // A malformed entry would otherwise serialize as an empty region and
            // wipe its objects on disk — fail loudly with the region named.
            throw new Error(`Region ${key} has malformed object data (missing mothers map) — reload the map and retry`);
        }
        const mothers = [];
        for (const [uid, m] of o2Data.mothers) {
            mothers.push([uid, encodeMother(m)]);
        }
        out.push([
            key,
            {
                fileRegionID: o2Data.fileRegionID,
                dirty: !!o2Data.dirty,
                mothers,
                foreignRefs: (o2Data.foreignRefs || []).map(encodeRef),
            },
        ]);
    }
    return out;
}

/**
 * Rebuild a regionO2Data-shaped Map from manifest fragments (server side).
 * @param {Array<Array>} pairs — concatenation of buildO2Manifest fragments.
 * @returns {Map<string, O2Data>}
 */
export function rebuildO2Map(pairs) {
    const map = new Map();
    for (const [key, entry] of pairs) {
        const mothers = new Map();
        for (const [uid, m] of entry.mothers) {
            mothers.set(typeof uid === 'string' ? Number(uid) : uid, m);
        }
        map.set(key, {
            fileRegionID: entry.fileRegionID,
            dirty: !!entry.dirty,
            rawBuffer: undefined, // forces full serialize, never zero-copy server-side
            mothers,
            foreignRefs: entry.foreignRefs || [],
        });
    }
    return map;
}
