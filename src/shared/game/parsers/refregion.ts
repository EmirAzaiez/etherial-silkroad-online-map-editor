// @ts-nocheck
/**
 * Parser, serializer, and SQL generator for refregion.txt (SRO textdata format).
 *
 * File format: tab-separated values, header/metadata lines then data rows.
 *
 * Columns (21 total):
 *   0: wRegionID        — (Z << 8) | X
 *   1: X                — region X coordinate
 *   2: Z                — region Z coordinate
 *   3: ContinentName    — group identifier (e.g. "Europe", "FORT_HT_AREA")
 *   4: AreaName          — sub-area name
 *   5: IsBattleField    — 0 or 1
 *   6: Climate          — climate type (int)
 *   7: MaxCapacity      — max player count
 *   8: AssocObjID       — associated object ID
 *   9: AssocServer      — associated server
 *  10: AssocFile256     — associated file path
 *  11-18: LinkedRegion_1..8 — 8 neighbors clockwise from North
 *  19-20: LinkedRegion_9..10 — unused (always 0)
 */

const COLUMN_NAMES = [
    'wRegionID',
    'X',
    'Z',
    'ContinentName',
    'AreaName',
    'IsBattleField',
    'Climate',
    'MaxCapacity',
    'AssocObjID',
    'AssocServer',
    'AssocFile256',
    'LinkedRegion_1',
    'LinkedRegion_2',
    'LinkedRegion_3',
    'LinkedRegion_4',
    'LinkedRegion_5',
    'LinkedRegion_6',
    'LinkedRegion_7',
    'LinkedRegion_8',
    'LinkedRegion_9',
    'LinkedRegion_10',
];

const MIN_DATA_COLUMNS = 11;

// Clockwise from North: [dx, dz]
const NEIGHBOR_OFFSETS = [
    [0, 1], // 1: N
    [1, 1], // 2: NE
    [1, 0], // 3: E
    [1, -1], // 4: SE
    [0, -1], // 5: S
    [-1, -1], // 6: SW
    [-1, 0], // 7: W
    [-1, 1], // 8: NW
];

/**
 * Parse refregion.txt content.
 * @param {string} text - Raw file content
 * @returns {{ headerLines: string[], entries: Map<number, object> }}
 */
export function parseRefRegion(text) {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const headerLines = [];
    const entries = new Map();

    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.length === 0) {
            headerLines.push(line);
            continue;
        }

        const cols = trimmed.split('\t');
        const firstVal = parseInt(cols[0], 10);

        if (!isNaN(firstVal) && cols.length >= MIN_DATA_COLUMNS) {
            const intOrZero = (s) => {
                const v = parseInt(s, 10);
                return isNaN(v) ? 0 : v;
            };
            const entry = {
                wRegionID: firstVal,
                X: intOrZero(cols[1]) || firstVal & 0xff,
                Z: intOrZero(cols[2]) || (firstVal >> 8) & 0xff,
                ContinentName: cols[3] || '',
                AreaName: cols[4] || '',
                IsBattleField: intOrZero(cols[5]),
                Climate: intOrZero(cols[6]),
                MaxCapacity: intOrZero(cols[7]),
                AssocObjID: intOrZero(cols[8]),
                AssocServer: intOrZero(cols[9]),
                AssocFile256: cols[10] || '',
                LinkedRegion_1: intOrZero(cols[11]),
                LinkedRegion_2: intOrZero(cols[12]),
                LinkedRegion_3: intOrZero(cols[13]),
                LinkedRegion_4: intOrZero(cols[14]),
                LinkedRegion_5: intOrZero(cols[15]),
                LinkedRegion_6: intOrZero(cols[16]),
                LinkedRegion_7: intOrZero(cols[17]),
                LinkedRegion_8: intOrZero(cols[18]),
                LinkedRegion_9: intOrZero(cols[19]),
                LinkedRegion_10: intOrZero(cols[20]),
            };
            entries.set(entry.wRegionID, entry);
        } else {
            headerLines.push(line);
        }
    }

    return { headerLines, entries };
}

/**
 * Remove, in place, the field regions that mapinfo.mfo marks inactive.
 *
 * The game server loads one .nvm per _RefRegion row and refuses to start when
 * one is missing ("FAIL TO LOAD <id>(x:.., z:..)"). The editor only generates a
 * .nvm for regions active in mapinfo.mfo, so a row for an inactive region is a
 * guaranteed crash. Dungeon/instance regions (bit 15 set) are not in the mfo
 * and are kept. Without a loaded mfo nothing is removed.
 *
 * @returns {number[]} the removed wRegionIDs
 */
export function dropRegionsInactiveInMfo(entries, mapInfo) {
    if (typeof mapInfo?.hasRegion !== 'function') return [];
    const removed = [];
    for (const id of [...entries.keys()]) {
        if (id & 0x8000) continue;
        if (!mapInfo.hasRegion(id & 0xff, (id >> 8) & 0x7f)) {
            entries.delete(id);
            removed.push(id);
        }
    }
    return removed;
}

/** Short human list of region IDs for warnings: "17275(x:123,z:67) …". */
export function describeRegionIDs(ids, max = 5) {
    const shown = ids.slice(0, max).map((id) => `${id}(x:${id & 0xff},z:${(id >> 8) & 0x7f})`);
    return shown.join(' ') + (ids.length > max ? ` (+${ids.length - max})` : '');
}

/**
 * Recompute LinkedRegion_1..10 for all entries based on which neighbors exist.
 */
export function computeLinkedRegions(entries) {
    const ids = new Set(entries.keys());
    for (const entry of entries.values()) {
        for (let i = 0; i < 8; i++) {
            const [dx, dz] = NEIGHBOR_OFFSETS[i];
            const nx = entry.X + dx,
                nz = entry.Z + dz;
            if (nx < 0 || nx > 255 || nz < 0 || nz > 127) {
                entry[`LinkedRegion_${i + 1}`] = 0;
            } else {
                const nid = (nz << 8) | nx;
                entry[`LinkedRegion_${i + 1}`] = ids.has(nid) ? nid : 0;
            }
        }
        entry.LinkedRegion_9 = 0;
        entry.LinkedRegion_10 = 0;
    }
}

/**
 * Serialize entries back to refregion.txt format.
 * Recomputes linked regions before serializing.
 */
export function serializeRefRegion(data) {
    const { headerLines, entries } = data;
    computeLinkedRegions(entries);

    const lines = [...headerLines];
    const sorted = [...entries.values()].sort((a, b) => a.wRegionID - b.wRegionID);

    for (const e of sorted) {
        lines.push(COLUMN_NAMES.map((col) => e[col] ?? 0).join('\t'));
    }

    return lines.join('\r\n');
}

/**
 * Create a default RefRegion entry for (x, z).
 * @param {number} x - Region X (0-255)
 * @param {number} z - Region Z (0-127), corresponds to MFO y
 */
export function createDefaultEntry(x, z) {
    return {
        wRegionID: (z << 8) | x,
        X: x,
        Z: z,
        ContinentName: 'TOREPLACE',
        AreaName: 'field',
        IsBattleField: 1,
        Climate: 1001,
        MaxCapacity: 200,
        AssocObjID: 0,
        AssocServer: 0,
        AssocFile256: '',
        LinkedRegion_1: 0,
        LinkedRegion_2: 0,
        LinkedRegion_3: 0,
        LinkedRegion_4: 0,
        LinkedRegion_5: 0,
        LinkedRegion_6: 0,
        LinkedRegion_7: 0,
        LinkedRegion_8: 0,
        LinkedRegion_9: 0,
        LinkedRegion_10: 0,
    };
}

/**
 * Build entries from continent assignments.
 * @param {Map<number, string>} assignments  — regionID → continentName
 * @param {Map<string, object>} continents   — name → { areaName, maxCapacity, ... }
 * @returns {Map<number, object>}
 */
export function buildEntriesFromAssignments(assignments, continents) {
    const entries = new Map();
    for (const [regionID, continentName] of assignments) {
        const x = regionID & 0xff;
        const z = (regionID >> 8) & 0xff;
        const props = continents.get(continentName) || {};
        entries.set(regionID, {
            wRegionID: regionID,
            X: x,
            Z: z,
            ContinentName: continentName,
            AreaName: props.areaName ?? continentName.toLowerCase(),
            IsBattleField: props.isBattleField ?? 0,
            Climate: props.climate ?? 0,
            MaxCapacity: props.maxCapacity ?? 200,
            AssocObjID: props.assocObjID ?? 0,
            AssocServer: props.assocServer ?? 0,
            AssocFile256: props.assocFile256 ?? '',
            LinkedRegion_1: 0,
            LinkedRegion_2: 0,
            LinkedRegion_3: 0,
            LinkedRegion_4: 0,
            LinkedRegion_5: 0,
            LinkedRegion_6: 0,
            LinkedRegion_7: 0,
            LinkedRegion_8: 0,
            LinkedRegion_9: 0,
            LinkedRegion_10: 0,
        });
    }
    computeLinkedRegions(entries);
    return entries;
}

/**
 * Extract continent group definitions from parsed entries.
 * @param {Map<number, object>} entries
 * @returns {Map<string, object>}
 */
export function extractContinents(entries) {
    const continents = new Map();
    for (const entry of entries.values()) {
        const name = entry.ContinentName;
        if (!name || continents.has(name)) continue;
        continents.set(name, {
            areaName: entry.AreaName || name.toLowerCase(),
            isBattleField: entry.IsBattleField || 0,
            climate: entry.Climate || 0,
            maxCapacity: entry.MaxCapacity || 200,
            assocObjID: entry.AssocObjID || 0,
            assocServer: entry.AssocServer || 0,
            assocFile256: entry.AssocFile256 || '',
        });
    }
    return continents;
}

/**
 * Generate SQL comparing current entries against original entries.
 */
export function generateSQL(currentEntries, originalEntries, continents) {
    const stmts = [];
    const cols =
        'wRegionID, X, Z, ContinentName, AreaName, IsBattleField, Climate, MaxCapacity, AssocObjID, AssocServer, AssocFile256, LinkedRegion_1, LinkedRegion_2, LinkedRegion_3, LinkedRegion_4, LinkedRegion_5, LinkedRegion_6, LinkedRegion_7, LinkedRegion_8, LinkedRegion_9, LinkedRegion_10';

    // DELETE: in original but not in current
    for (const id of originalEntries.keys()) {
        if (!currentEntries.has(id)) {
            stmts.push(`DELETE FROM _RefRegion WHERE wRegionID = ${id};`);
        }
    }

    // New entries: IF EXISTS → UPDATE, ELSE → INSERT
    for (const [id, e] of currentEntries) {
        if (!originalEntries.has(id)) {
            stmts.push(_upsertRefRegion(e, cols));
        }
    }

    // Changed entries: IF EXISTS → UPDATE, ELSE → INSERT
    for (const [id, cur] of currentEntries) {
        const orig = originalEntries.get(id);
        if (!orig) continue;
        if (
            cur.ContinentName !== orig.ContinentName ||
            cur.AreaName !== orig.AreaName ||
            cur.IsBattleField !== orig.IsBattleField ||
            cur.Climate !== orig.Climate ||
            cur.MaxCapacity !== orig.MaxCapacity ||
            cur.AssocObjID !== orig.AssocObjID ||
            cur.AssocServer !== orig.AssocServer ||
            cur.AssocFile256 !== orig.AssocFile256
        ) {
            stmts.push(_upsertRefRegion(cur, cols));
        }
    }

    // _RefInstance_World_Region
    if (continents && currentEntries.size > 0) {
        stmts.push('');
        stmts.push('-- _RefInstance_World_Region');
        for (const [id, entry] of currentEntries) {
            const cont = continents.get(entry.ContinentName);
            const worldID = cont?.worldID || 1;
            stmts.push(
                `IF NOT EXISTS (SELECT 1 FROM _RefInstance_World_Region WHERE WorldID = ${worldID} AND RegionID = ${id}) ` +
                    `INSERT INTO _RefInstance_World_Region (WorldID, RegionID) VALUES (${worldID}, ${id});`,
            );
        }
    }

    // _RefRegionBindAssocServer
    if (currentEntries.size > 0) {
        const areaNames = _collectUniqueContinentNames(currentEntries);
        stmts.push('');
        stmts.push('-- _RefRegionBindAssocServer');
        for (const area of areaNames) {
            stmts.push(_upsertBindAssocServer(area));
        }
    }

    return stmts.join('\n');
}

/**
 * Generate full SQL export for _RefRegion (all entries).
 * Each row: IF EXISTS → UPDATE, ELSE → INSERT.
 */
export function generateFullSQL(currentEntries, continents) {
    const stmts = [];
    const cols =
        'wRegionID, X, Z, ContinentName, AreaName, IsBattleField, Climate, MaxCapacity, AssocObjID, AssocServer, AssocFile256, LinkedRegion_1, LinkedRegion_2, LinkedRegion_3, LinkedRegion_4, LinkedRegion_5, LinkedRegion_6, LinkedRegion_7, LinkedRegion_8, LinkedRegion_9, LinkedRegion_10';

    stmts.push('-- _RefRegion');

    const sorted = [...currentEntries.values()].sort((a, b) => a.wRegionID - b.wRegionID);
    for (const e of sorted) {
        stmts.push(_upsertRefRegion(e, cols));
    }

    // -- _RefInstance_World_Region
    if (continents && currentEntries.size > 0) {
        const tbl2 = '[SRO_VT_SHARD].[dbo].[_RefInstance_World_Region]';
        stmts.push('');
        stmts.push('-- _RefInstance_World_Region');
        for (const [id, entry] of [...currentEntries].sort((a, b) => a[0] - b[0])) {
            const cont = continents.get(entry.ContinentName);
            const worldID = cont?.worldID || 1;
            stmts.push(
                `IF EXISTS (SELECT 1 FROM ${tbl2} WHERE WorldID = ${worldID} AND RegionID = ${id}) UPDATE ${tbl2} SET WorldID = ${worldID}, RegionID = ${id} WHERE WorldID = ${worldID} AND RegionID = ${id}; ELSE INSERT INTO ${tbl2} (WorldID, RegionID) VALUES (${worldID}, ${id});`,
            );
        }
    }

    // -- _RefRegionBindAssocServer
    if (currentEntries.size > 0) {
        const areaNames = _collectUniqueContinentNames(currentEntries);
        stmts.push('');
        stmts.push('-- _RefRegionBindAssocServer');
        for (const area of areaNames) {
            stmts.push(_upsertBindAssocServer(area));
        }
    }

    return stmts.join('\n');
}

/** Upsert a single _RefRegion row: IF EXISTS → UPDATE, ELSE → INSERT */
function _upsertRefRegion(e, cols) {
    const tbl = '[SRO_VT_SHARD].[dbo].[_RefRegion]';
    const vals = `${e.wRegionID}, ${e.X}, ${e.Z}, '${esc(e.ContinentName)}', '${esc(e.AreaName)}', ${e.IsBattleField}, ${e.Climate}, ${e.MaxCapacity}, ${e.AssocObjID}, ${e.AssocServer}, '${esc(e.AssocFile256)}', ${e.LinkedRegion_1}, ${e.LinkedRegion_2}, ${e.LinkedRegion_3}, ${e.LinkedRegion_4}, ${e.LinkedRegion_5}, ${e.LinkedRegion_6}, ${e.LinkedRegion_7}, ${e.LinkedRegion_8}, ${e.LinkedRegion_9}, ${e.LinkedRegion_10}`;
    const sets = `X=${e.X}, Z=${e.Z}, ContinentName='${esc(e.ContinentName)}', AreaName='${esc(e.AreaName)}', IsBattleField=${e.IsBattleField}, Climate=${e.Climate}, MaxCapacity=${e.MaxCapacity}, AssocObjID=${e.AssocObjID}, AssocServer=${e.AssocServer}, AssocFile256='${esc(e.AssocFile256)}', LinkedRegion_1=${e.LinkedRegion_1}, LinkedRegion_2=${e.LinkedRegion_2}, LinkedRegion_3=${e.LinkedRegion_3}, LinkedRegion_4=${e.LinkedRegion_4}, LinkedRegion_5=${e.LinkedRegion_5}, LinkedRegion_6=${e.LinkedRegion_6}, LinkedRegion_7=${e.LinkedRegion_7}, LinkedRegion_8=${e.LinkedRegion_8}, LinkedRegion_9=${e.LinkedRegion_9}, LinkedRegion_10=${e.LinkedRegion_10}`;
    return `IF EXISTS (SELECT 1 FROM ${tbl} WHERE wRegionID = ${e.wRegionID}) UPDATE ${tbl} SET ${sets} WHERE wRegionID = ${e.wRegionID}; ELSE INSERT INTO ${tbl} (${cols}) VALUES (${vals});`;
}

/** Upsert a _RefRegionBindAssocServer row */
function _upsertBindAssocServer(continentName) {
    const tbl = '[SRO_VT_SHARD].[dbo].[_RefRegionBindAssocServer]';
    return `IF EXISTS (SELECT 1 FROM ${tbl} WHERE AreaName = '${esc(continentName)}') UPDATE ${tbl} SET AssocServer = 1 WHERE AreaName = '${esc(continentName)}'; ELSE INSERT INTO ${tbl} (AreaName, AssocServer) VALUES ('${esc(continentName)}', 1);`;
}

/** Collect unique ContinentName values from entries */
function _collectUniqueContinentNames(entries) {
    const names = new Set();
    for (const e of entries.values()) {
        if (e.ContinentName) names.add(e.ContinentName);
    }
    return [...names].sort();
}

function esc(s) {
    return String(s).replace(/'/g, "''");
}

export { COLUMN_NAMES, NEIGHBOR_OFFSETS };
