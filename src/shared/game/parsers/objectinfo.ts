// @ts-nocheck
/**
 * Parser for object.ifo (JMXVOBJI1000)
 * Text file mapping ObjID -> resource path (BSR or CPD).
 *
 * Format:
 *   Line 1: "JMXVOBJI1000"
 *   Line 2: count
 *   Line 3+: "{id} {flags} "{path}""
 *
 * Note: File may contain EUC-KR encoded Korean characters.
 * We read as ArrayBuffer and decode manually to handle this.
 */

export function parseObjectInfo(arrayBuffer) {
    // Try to decode as UTF-8, replacing invalid sequences
    const bytes = new Uint8Array(arrayBuffer);
    let text = '';
    for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        if (b < 128) {
            text += String.fromCharCode(b);
        } else {
            // Replace non-ASCII with underscore (Korean filenames we can't load anyway)
            text += '_';
        }
    }

    const lines = text.split('\n').filter((l) => l.trim());

    if (!lines[0].startsWith('JMXVOBJI')) {
        throw new Error(`Invalid object.ifo signature: "${lines[0]}"`);
    }

    const count = parseInt(lines[1]);
    const objects = new Map();

    for (let i = 2; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        // Format: 00000 0x00000001 "res\bldg\china\cj_ferry\cj_ferry_buil.bsr"
        const match = line.match(/^(\d+)\s+(0x[0-9a-fA-F]+)\s+"(.+)"$/);
        if (!match) continue;

        const id = parseInt(match[1]);
        const flags = parseInt(match[2], 16);
        const rawPath = match[3];

        // Normalize path: backslash -> forward slash, lowercase
        const path = rawPath.replace(/\\/g, '/').toLowerCase();
        const isCPD = path.endsWith('.cpd');

        objects.set(id, { id, flags, path, rawPath, isCPD });
    }

    console.log(`object.ifo: ${objects.size} objects loaded`);
    return objects;
}
