// Byte-exact string codec for SRO binary formats.
//
// Names and paths inside .bsr/.bms/.bmt/.bsk/.dof are raw bytes, often EUC-KR
// (Korean). Reading them with TextDecoder('ascii') — which browsers treat as
// windows-1252 — and writing them back with TextEncoder (UTF-8) changed both
// the bytes and the length of every non-ASCII string on save, so the client no
// longer found the file. Here one byte is one char code (0–255) both ways, so
// read → write gives back exactly the original bytes.
//
// Drop-in shapes: `decode(view)` like TextDecoder, `encode(str)` like
// TextEncoder.

export class ByteStringDecoder {
    decode(input?: ArrayBuffer | ArrayBufferView): string {
        if (!input) return '';
        const bytes =
            input instanceof Uint8Array
                ? input
                : ArrayBuffer.isView(input)
                  ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
                  : new Uint8Array(input);
        let out = '';
        const CHUNK = 0x2000;
        for (let i = 0; i < bytes.length; i += CHUNK) {
            out += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]);
        }
        return out;
    }
}

export class ByteStringEncoder {
    encode(input = ''): Uint8Array {
        const out = new Uint8Array(input.length);
        for (let i = 0; i < input.length; i++) out[i] = input.charCodeAt(i) & 0xff;
        return out;
    }
}
