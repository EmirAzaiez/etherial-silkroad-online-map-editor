// @ts-nocheck
/**
 * Parser (reader) for JMXVMAPT1001 (.t lightmap files).
 *
 * The proprietary serializer (`serializeT`, DXT1 encode) lives in the
 * `./lightmap-serialize`.
 * This module keeps only the client-needed reader + the white-lightmap default.
 *
 * File layout (140436 bytes):
 *   0..11      Signature "JMXVMAPT1001"
 *   12..9227   96x96 lightmap bytes (1 byte per tile, 0x00 = fully shadowed, 0xFF = fully lit)
 *   9228..9231 uint32 remainingSize = 131208
 *   9232..9235 uint32 formatType = 3 (DXT1)
 *   9236..9239 "DDS "
 *   9240..9363 DDS_HEADER (124 bytes, no mipmaps)
 *   9364..140435 DXT1 pixel data for a single 512x512 mip level (131072 bytes)
 */
import { decodeDXT1 } from './ddj';

const SIGNATURE = 'JMXVMAPT1001';
export const TILE_LIGHTMAP_SIZE = 96;
export const HIRES_LIGHTMAP_SIZE = 512;

const LIGHTMAP_TILE_BYTES = TILE_LIGHTMAP_SIZE * TILE_LIGHTMAP_SIZE; // 9216
const DDS_PIXEL_BYTES = (HIRES_LIGHTMAP_SIZE * HIRES_LIGHTMAP_SIZE) / 2; // DXT1 = 4bpp → 131072
const T_TOTAL_SIZE = 12 + LIGHTMAP_TILE_BYTES + 8 + 4 + 124 + DDS_PIXEL_BYTES; // 140436

export function parseT(arrayBuffer) {
    if (arrayBuffer.byteLength < 12 + LIGHTMAP_TILE_BYTES + 8 + 4 + 124) {
        throw new Error(`.t file too small: ${arrayBuffer.byteLength} bytes`);
    }

    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('ascii');

    const sig = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (sig !== SIGNATURE) {
        throw new Error(`Invalid .t signature: "${sig}"`);
    }

    // 96x96 tile-level lightmap (raw bytes copy)
    const lightmap96 = new Uint8Array(arrayBuffer.slice(12, 12 + LIGHTMAP_TILE_BYTES));

    const ddsBlockOff = 12 + LIGHTMAP_TILE_BYTES;
    // skip 4 bytes remaining-size + 4 bytes format-type
    const ddsOff = ddsBlockOff + 8;

    const ddsMagic = decoder.decode(new Uint8Array(arrayBuffer, ddsOff, 4));
    if (ddsMagic !== 'DDS ') {
        throw new Error(`Invalid DDS magic in .t: "${ddsMagic}"`);
    }

    const height = view.getUint32(ddsOff + 12, true);
    const width = view.getUint32(ddsOff + 16, true);
    if (width !== HIRES_LIGHTMAP_SIZE || height !== HIRES_LIGHTMAP_SIZE) {
        throw new Error(`Unexpected hi-res lightmap size: ${width}x${height}`);
    }

    const pixelOff = ddsOff + 128;
    const dxtData = new Uint8Array(arrayBuffer, pixelOff, DDS_PIXEL_BYTES);
    const rgba = decodeDXT1(dxtData, width, height);

    return {
        lightmap96,
        hiResRGBA: rgba,
        hiResWidth: width,
        hiResHeight: height,
    };
}

/**
 * Build a full-white (0xFF) lightmap payload. Used as a default when no .t exists.
 */
export function createWhiteLightmap() {
    const lightmap96 = new Uint8Array(LIGHTMAP_TILE_BYTES).fill(0xff);
    const rgba = new Uint8Array(HIRES_LIGHTMAP_SIZE * HIRES_LIGHTMAP_SIZE * 4);
    for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = 0xff;
        rgba[i + 1] = 0xff;
        rgba[i + 2] = 0xff;
        rgba[i + 3] = 0xff;
    }
    return { lightmap96, hiResRGBA: rgba, hiResWidth: HIRES_LIGHTMAP_SIZE, hiResHeight: HIRES_LIGHTMAP_SIZE };
}
