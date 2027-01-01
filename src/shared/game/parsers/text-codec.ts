// Encoding-preserving codec for the game's whole-file text formats
// (effectenvsnd.txt, regioncode.txt, regioninfo.txt, refregion.txt,
// tile2d.ifo, Media/resinfo/*.txt).
//
// These files are UTF-16 with a BOM, or ANSI text in the Korean code page
// (EUC-KR / cp949). They used to be decoded on read and written back through
// writeText, i.e. always as UTF-8 without a BOM: every save silently converted
// the file, and bytes a UTF-8 read could not decode were rewritten as EF BF BD.
// Here the read records how the file was stored (`TextFileFormat`) and the
// write puts the text back the same way.
//
// ANSI files are decoded as EUC-KR with a byte escape: a byte that is not part
// of a valid EUC-KR character becomes U+DC80–U+DCFF (the "surrogate escape"
// trick) and is written back as that same byte. A file in another code page
// (GBK, cp1252) therefore still round-trips byte for byte, even if some of its
// text shows oddly in the UI.

export type TextFileEncoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'euc-kr';

export interface TextFileFormat {
    encoding: TextFileEncoding;
    /** The file starts with a byte-order mark (UTF-8 / UTF-16 only). */
    bom: boolean;
    /** Line ending the file used; null when mixed or none (text is written as given). */
    eol: '\r\n' | '\n' | null;
}

/** Format for a file that did not exist when it was read. */
export function defaultTextFileFormat(encoding: TextFileEncoding = 'euc-kr'): TextFileFormat {
    return { encoding, bom: encoding === 'utf-16le' || encoding === 'utf-16be', eol: null };
}

/**
 * Decode a text file and report how it was stored.
 *
 * BOM → that UTF; otherwise valid UTF-8 with non-ASCII text → UTF-8; pure
 * ASCII → `fallback` (the encoding new non-ASCII text should be written in);
 * anything else → EUC-KR.
 */
export function decodeTextFile(
    input: ArrayBuffer | ArrayBufferView,
    fallback: 'euc-kr' | 'utf-8' = 'euc-kr',
): { text: string; format: TextFileFormat } {
    const bytes = toBytes(input);
    let encoding: TextFileEncoding;
    let bom = false;
    let text: string;
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        encoding = 'utf-16le';
        bom = true;
        text = new TextDecoder('utf-16le', { ignoreBOM: true }).decode(bytes.subarray(2));
    } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        encoding = 'utf-16be';
        bom = true;
        text = new TextDecoder('utf-16be', { ignoreBOM: true }).decode(bytes.subarray(2));
    } else if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        encoding = 'utf-8';
        bom = true;
        text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.subarray(3));
    } else {
        const utf8 = tryDecodeUtf8(bytes);
        if (utf8 !== null) {
            text = utf8;
            encoding = /[^\x00-\x7f]/.test(utf8) ? 'utf-8' : fallback;
        } else {
            text = decodeEucKr(bytes);
            encoding = 'euc-kr';
        }
    }
    return { text, format: { encoding, bom, eol: detectEol(text) } };
}

/** Encode text in the format it was read in (see decodeTextFile). */
export function encodeTextFile(text: string, format?: TextFileFormat | null): Uint8Array {
    const fmt = format ?? defaultTextFileFormat();
    const body = fmt.eol ? text.replace(/\r?\n/g, fmt.eol) : text;
    switch (fmt.encoding) {
        case 'utf-16le':
        case 'utf-16be':
            return encodeUtf16(body, fmt.encoding === 'utf-16be', fmt.bom);
        case 'utf-8': {
            const utf8 = new TextEncoder().encode(body);
            if (!fmt.bom) return utf8;
            const out = new Uint8Array(utf8.length + 3);
            out.set([0xef, 0xbb, 0xbf]);
            out.set(utf8, 3);
            return out;
        }
        default:
            return encodeEucKr(body);
    }
}

function toBytes(input: ArrayBuffer | ArrayBufferView): Uint8Array {
    if (input instanceof Uint8Array) return input;
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    return new Uint8Array(input);
}

function tryDecodeUtf8(bytes: Uint8Array): string | null {
    try {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
        return null;
    }
}

function detectEol(text: string): '\r\n' | '\n' | null {
    const crlf = text.match(/\r\n/g)?.length ?? 0;
    const lf = (text.match(/\n/g)?.length ?? 0) - crlf;
    if (crlf > 0 && lf === 0) return '\r\n';
    if (lf > 0 && crlf === 0) return '\n';
    return null;
}

function encodeUtf16(text: string, bigEndian: boolean, bom: boolean): Uint8Array {
    const offset = bom ? 2 : 0;
    const out = new Uint8Array(offset + text.length * 2);
    if (bom) out.set(bigEndian ? [0xfe, 0xff] : [0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        const o = offset + i * 2;
        out[o] = bigEndian ? c >> 8 : c & 0xff;
        out[o + 1] = bigEndian ? c & 0xff : c >> 8;
    }
    return out;
}

// ── EUC-KR ──────────────────────────────────────────────────────────────────
// Browsers only ship an EUC-KR *decoder*. Both directions are built from it
// once, by decoding every lead/trail byte pair: the table is then exactly the
// one the platform reads with (cp949 / UHC in browsers), so write ∘ read is
// the identity on every character it knows.

const LEAD_MIN = 0x81;
const TRAIL_MIN = 0x41;
const TRAILS = 0xfe - TRAIL_MIN + 1; // 190
const PAIRS = (0xfe - LEAD_MIN + 1) * TRAILS; // 126 × 190
const ESCAPE_BASE = 0xdc00; // byte b (0x80–0xFF) ↔ U+DC00 + b

let _eucKr: { forward: Uint16Array; reverse: Uint16Array } | null = null;

function eucKrTables() {
    if (_eucKr) return _eucKr;
    const decoder = new TextDecoder('euc-kr');
    // One decode call for all pairs, each followed by a '\n' separator (never
    // a valid trail byte, so it can't be swallowed into a character).
    const probe = new Uint8Array(PAIRS * 3);
    for (let i = 0; i < PAIRS; i++) {
        probe[i * 3] = LEAD_MIN + Math.floor(i / TRAILS);
        probe[i * 3 + 1] = TRAIL_MIN + (i % TRAILS);
        probe[i * 3 + 2] = 0x0a;
    }
    let parts = decoder.decode(probe).split('\n');
    if (parts.length !== PAIRS + 1) {
        parts = [];
        for (let i = 0; i < PAIRS; i++) parts.push(decoder.decode(probe.subarray(i * 3, i * 3 + 2)));
    }
    const forward = new Uint16Array(PAIRS);
    const reverse = new Uint16Array(0x10000);
    for (let i = 0; i < PAIRS; i++) {
        const s = parts[i];
        if (s.length !== 1) continue;
        const c = s.charCodeAt(0);
        if (c < 0x80 || c === 0xfffd || (c >= 0xd800 && c <= 0xdfff)) continue;
        forward[i] = c;
        // First pair wins, like the WHATWG encoder's "index pointer".
        if (!reverse[c]) reverse[c] = ((LEAD_MIN + Math.floor(i / TRAILS)) << 8) | (TRAIL_MIN + (i % TRAILS));
    }
    _eucKr = { forward, reverse };
    return _eucKr;
}

function decodeEucKr(bytes: Uint8Array): string {
    const { forward } = eucKrTables();
    const codes = new Uint16Array(bytes.length);
    let n = 0;
    for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        if (b < 0x80) {
            codes[n++] = b;
            continue;
        }
        if (b >= LEAD_MIN && b <= 0xfe && i + 1 < bytes.length) {
            const t = bytes[i + 1];
            if (t >= TRAIL_MIN && t <= 0xfe) {
                const c = forward[(b - LEAD_MIN) * TRAILS + (t - TRAIL_MIN)];
                if (c) {
                    codes[n++] = c;
                    i++;
                    continue;
                }
            }
        }
        codes[n++] = ESCAPE_BASE + b;
    }
    let out = '';
    const CHUNK = 0x2000;
    for (let i = 0; i < n; i += CHUNK) {
        out += String.fromCharCode.apply(null, codes.subarray(i, Math.min(i + CHUNK, n)) as unknown as number[]);
    }
    return out;
}

function encodeEucKr(text: string): Uint8Array {
    const { reverse } = eucKrTables();
    const out = new Uint8Array(text.length * 2);
    let n = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x80) {
            out[n++] = c;
            continue;
        }
        if (c >= ESCAPE_BASE + 0x80 && c <= ESCAPE_BASE + 0xff) {
            out[n++] = c - ESCAPE_BASE;
            continue;
        }
        const pair = reverse[c];
        if (pair) {
            out[n++] = pair >> 8;
            out[n++] = pair & 0xff;
            continue;
        }
        // Not representable in EUC-KR: '?', as Windows' ANSI conversion does.
        // A surrogate pair is one character, so one '?'.
        if (c >= 0xd800 && c <= 0xdbff) {
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) i++;
        }
        out[n++] = 0x3f;
    }
    return out.slice(0, n);
}
