// @ts-nocheck
/**
 * Parser for tile2d.ifo (texture definition table)
 *
 * Format (text, line by line):
 *   Line 1: Signature "JMXV2DTI1001"
 *   Line 2: Entry count
 *   Lines 3+: TileIndex TileType "TileCategory" "TileFile" [3D-Grass...]
 *
 * TileType is a hex value mapping to terrain material:
 *   0=Dirt, 1=Sand, 2=Ashfield, 3=Stone, 4=Metal, 5=Wood,
 *   6=Mud, 7=Water, 8=DeepWater, 9=Snow, 10=Grass, 11=LongGrass,
 *   12=Forest, 13=Cloud
 *
 * 3D-Grass (optional): {modelIndex,count} pairs, e.g. {1159,2} {1816,36}
 *
 * Returns a sparse array indexed by texture ID.
 */

export const TILE_TYPES = [
    { value: 0x00, label: 'Dirt' },
    { value: 0x01, label: 'Sand' },
    { value: 0x02, label: 'Ashfield' },
    { value: 0x03, label: 'Stone' },
    { value: 0x04, label: 'Metal' },
    { value: 0x05, label: 'Wood' },
    { value: 0x06, label: 'Mud' },
    { value: 0x07, label: 'Water' },
    { value: 0x08, label: 'DeepWater' },
    { value: 0x09, label: 'Snow' },
    { value: 0x0a, label: 'Grass' },
    { value: 0x0b, label: 'LongGrass' },
    { value: 0x0c, label: 'Forest' },
    { value: 0x0d, label: 'Cloud' },
];

// Store raw lines for lossless re-serialization (preserves 3D-Grass etc.)
let _rawLines = null;
let _rawEntryCount = 0;

export function parseTile2D(text) {
    _rawLines = text.split('\n');
    const lines = _rawLines.map((l) => l.trim()).filter((l) => l.length > 0);

    if (!lines[0].startsWith('JMXV2DTI')) {
        throw new Error(`Invalid tile2d signature: "${lines[0]}"`);
    }

    _rawEntryCount = parseInt(lines[1]);
    const entries = [];

    for (let i = 2; i < 2 + _rawEntryCount && i < lines.length; i++) {
        const match = lines[i].match(/^(\d+)\s+(0x[0-9a-fA-F]+)\s+"([^"]*)"\s+"([^"]*)"/);
        if (match) {
            const id = parseInt(match[1]);
            // Capture everything after the filename as raw suffix (3D-Grass data)
            const afterFilename = lines[i].substring(match[0].length).trim();
            entries[id] = {
                id,
                tileType: match[2],
                folder: match[3],
                filename: match[4],
                grass: afterFilename || '',
            };
        }
    }

    return entries;
}

/**
 * The raw line with the entry's current tile type and grass, or the raw line
 * itself when neither changed (keeps untouched lines byte-exact).
 */
function _updatedEntryLine(raw, entries) {
    const m = raw.match(/^(\s*)(\d+)(\s+)(0x[0-9a-fA-F]+)(\s+"[^"]*"\s+"[^"]*")(.*?)(\r?)$/);
    if (!m) return raw;
    const entry = entries[parseInt(m[2])];
    if (!entry) return raw;
    const tileType = entry.tileType || m[4];
    const grass = (entry.grass || '').trim();
    if (tileType === m[4] && grass === m[6].trim()) return raw;
    return m[1] + m[2] + m[3] + tileType + m[5] + (grass ? ' ' + grass : '') + m[7];
}

/**
 * Serialize tile2d table back to text format.
 * Preserves original raw lines and appends new entries.
 */
export function serializeTile2D(entries) {
    // If we have raw lines, rebuild from them and append new entries
    if (_rawLines) {
        // Find IDs that existed in the raw file
        const rawIds = new Set();
        const trimmed = _rawLines.map((l) => l.trim()).filter((l) => l.length > 0);
        for (let i = 2; i < 2 + _rawEntryCount && i < trimmed.length; i++) {
            const m = trimmed[i].match(/^(\d+)\s/);
            if (m) rawIds.add(parseInt(m[1]));
        }

        // Find new entries (not in raw file)
        const newLines = [];
        for (let i = 0; i < entries.length; i++) {
            if (entries[i] && !rawIds.has(entries[i].id)) {
                const e = entries[i];
                const tileType = e.tileType || '0x00000000';
                let line = `${String(e.id).padStart(5, '0')} ${tileType} "${e.folder}" "${e.filename}"`;
                if (e.grass) line += ' ' + e.grass;
                newLines.push(line);
            }
        }

        // Rebuild: header + updated count + original entry lines + new entries
        const totalCount = _rawEntryCount + newLines.length;

        // Find the header and count lines in the raw file
        const result = [];
        let lineIdx = 0;
        // Copy signature line
        for (; lineIdx < _rawLines.length; lineIdx++) {
            const t = _rawLines[lineIdx].trim();
            if (t.startsWith('JMXV2DTI')) {
                result.push(_rawLines[lineIdx]);
                lineIdx++;
                break;
            }
            if (t.length === 0) {
                result.push(_rawLines[lineIdx]);
            } // preserve blank lines before header
        }
        // Lines we write ourselves follow the file's own line ending (the
        // client ships CRLF); mixing in bare LF lines broke byte-exactness.
        const cr = _rawLines[0]?.endsWith('\r') ? '\r' : '';
        // Replace count line
        result.push(String(totalCount) + cr);
        lineIdx++; // skip original count line

        // Original entry lines: verbatim unless the entry was edited (tile type
        // or 3D grass). Copying them blindly threw away every grass edit on an
        // existing texture — only brand-new textures ever reached the file.
        let copied = 0;
        for (; lineIdx < _rawLines.length && copied < _rawEntryCount; lineIdx++) {
            const t = _rawLines[lineIdx].trim();
            if (t.length === 0) {
                result.push(_rawLines[lineIdx]);
                continue;
            }
            result.push(_updatedEntryLine(_rawLines[lineIdx], entries));
            copied++;
        }

        // Append new entries
        for (const nl of newLines) {
            result.push(nl + cr);
        }

        // Trailing content (if any)
        for (; lineIdx < _rawLines.length; lineIdx++) {
            result.push(_rawLines[lineIdx]);
        }

        let output = result.join('\n');
        // Ensure file ends with a newline (required by game parser)
        if (!output.endsWith('\n')) output += '\n';
        return output;
    }

    // Fallback: no raw data, generate from scratch
    const valid = [];
    for (let i = 0; i < entries.length; i++) {
        if (entries[i]) valid.push(entries[i]);
    }

    let out = 'JMXV2DTI1001\n';
    out += valid.length + '\n';
    for (const e of valid) {
        const tileType = e.tileType || '0x00000000';
        let line = `${String(e.id).padStart(5, '0')} ${tileType} "${e.folder}" "${e.filename}"`;
        if (e.grass) line += ' ' + e.grass;
        out += line + '\n';
    }
    return out;
}
