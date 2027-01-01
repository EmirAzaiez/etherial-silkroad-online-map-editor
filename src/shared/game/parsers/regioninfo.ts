// @ts-nocheck
/**
 * Parser + serializer for regioninfo.txt
 *
 * Format (tab-separated, euc-kr encoded):
 *   Zone header: #TOWN or #FIELD  KoreanName  [folder]
 *   Region entries: rx  ry  shape  [extra coords for RECT]
 *   Blank lines separate zones
 *
 * Shape can be:
 *   "ALL" — entire region
 *   "RECT" x1 y1 x2 y2 — sub-region rectangle (game units 0–1920)
 *
 * The Korean zone name links to effectenvsnd.txt <1> profile names.
 */

// Store raw bytes for lossless re-serialization
let _rawText = null;

/**
 * Parse regioninfo.txt content.
 * @param {string} text - Decoded file content
 * @returns {{ zones: Array<{ type: string, name: string, folder: string, regions: Array<{ rx: number, ry: number, shape: string, rect?: {x1:number,y1:number,x2:number,y2:number} }> }> }}
 */
export function parseRegionInfo(text) {
    _rawText = text;
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const zones = [];
    let currentZone = null;

    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (trimmed.length === 0) continue;

        // Zone header: #TOWN or #FIELD
        if (trimmed.startsWith('#TOWN') || trimmed.startsWith('#FIELD')) {
            const parts = lines[i].split('\t').filter((p) => p.length > 0);
            const type = parts[0].trim(); // #TOWN or #FIELD
            const name = parts.length > 1 ? parts[1].trim() : '';
            const folder = parts.length > 2 ? parts[2].trim() : '';
            currentZone = { type, name, folder, regions: [] };
            zones.push(currentZone);
            continue;
        }

        // Region entry (starts with a number)
        if (currentZone && /^\d/.test(trimmed)) {
            const parts = trimmed.split(/\s+/);
            const rx = parseInt(parts[0]);
            const ry = parseInt(parts[1]);
            const shape = parts[2] || 'ALL';

            const entry = { rx, ry, shape };
            if (shape === 'RECT' && parts.length >= 7) {
                entry.rect = {
                    x1: parseInt(parts[3]),
                    y1: parseInt(parts[4]),
                    x2: parseInt(parts[5]),
                    y2: parseInt(parts[6]),
                };
            }
            currentZone.regions.push(entry);
        }
    }

    return { zones };
}

/**
 * Serialize regioninfo data back to text.
 * @param {{ zones: Array }} data
 * @returns {string}
 */
export function serializeRegionInfo(data) {
    const lines = [];

    for (const zone of data.zones) {
        // Blank line before zone
        lines.push('\t\t\t\t\t\t\t');

        // Zone header
        let header = zone.type + '\t' + zone.name;
        if (zone.folder) {
            header += '\t' + zone.folder;
        }
        // Pad with tabs to match original format
        while (header.split('\t').length < 8) header += '\t';
        lines.push(header);

        // Region entries
        for (const r of zone.regions) {
            let line;
            if (r.shape === 'RECT' && r.rect) {
                line = `${r.rx}\t${r.ry}\t${r.shape}\t${r.rect.x1}\t${r.rect.y1}\t${r.rect.x2}\t${r.rect.y2}\t`;
            } else {
                line = `${r.rx}\t${r.ry}\t${r.shape}\t\t\t\t\t`;
            }
            lines.push(line);
        }
    }

    let output = lines.join('\n');
    if (!output.endsWith('\n')) output += '\n';
    return output;
}

/**
 * Build a map of regionID → zone name(s) for quick lookup.
 * A region can belong to multiple zones; last zone wins (for display).
 * @param {{ zones: Array }} data
 * @returns {Map<number, string>} regionID → zone name
 */
export function buildRegionZoneMap(data) {
    const map = new Map();
    for (const zone of data.zones) {
        for (const r of zone.regions) {
            const id = (r.ry << 8) | r.rx;
            map.set(id, zone.name);
        }
    }
    return map;
}
