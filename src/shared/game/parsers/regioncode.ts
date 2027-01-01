// @ts-nocheck
/**
 * Parser and serializer for regioncode.txt (cp949/euc-kr tab-separated).
 *
 * Format (4 columns, tab-separated):
 *   Col 0: Service     — always 1
 *   Col 1: Region ID   — wRegionID (Z<<8 | X)
 *   Col 2: Code Name   — e.g. "RN_CH_JANGAN" or "xxx"
 *   Col 3: Sound Ref   — name of sound profile from effectenvsnd.txt, or "xxx"
 *
 * Lines starting with "//" are header/comment lines.
 */

/**
 * Parse regioncode.txt content.
 * @param {string} text - Decoded file content
 * @returns {{ headerLines: string[], entries: Map<number, {service:number, regionID:number, codeName:string, soundRef:string}> }}
 */
export function parseRegionCode(text) {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const headerLines = [];
    const entries = new Map();

    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.length === 0 || trimmed.startsWith('//')) {
            headerLines.push(line);
            continue;
        }

        const cols = trimmed.split('\t');
        const service = parseInt(cols[0], 10);
        const regionID = parseInt(cols[1], 10);

        if (isNaN(service) || isNaN(regionID)) {
            headerLines.push(line);
            continue;
        }

        entries.set(regionID, {
            service: service,
            regionID: regionID,
            codeName: cols[2] || 'xxx',
            soundRef: cols[3] || 'xxx',
        });
    }

    return { headerLines, entries };
}

/**
 * Serialize regioncode data back to tab-separated text.
 * @param {{ headerLines: string[], entries: Map<number, {service:number, regionID:number, codeName:string, soundRef:string}> }} data
 * @returns {string}
 */
export function serializeRegionCode(data) {
    const { headerLines, entries } = data;
    const lines = [...headerLines];

    const sorted = [...entries.values()].sort((a, b) => a.regionID - b.regionID);
    for (const e of sorted) {
        lines.push(`${e.service}\t${e.regionID}\t${e.codeName}\t${e.soundRef}`);
    }

    return lines.join('\r\n');
}
