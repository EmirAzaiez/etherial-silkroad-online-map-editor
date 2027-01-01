// @ts-nocheck
/**
 * Serializer for JMXVMAPT1001 (.t lightmap files) — DXT1 encoder + DDS header.
 *
 * Reached from the map serialize pipeline
 * (`src/shared/game/serializers/run-map.ts`). The reader (`parseT`) and
 * `createWhiteLightmap` live in `./lightmap`.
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
import { encodeDXT1 } from './ddj-encoder';

const SIGNATURE = 'JMXVMAPT1001';
const TILE_LIGHTMAP_SIZE = 96;
const HIRES_LIGHTMAP_SIZE = 512;

const LIGHTMAP_TILE_BYTES = TILE_LIGHTMAP_SIZE * TILE_LIGHTMAP_SIZE; // 9216
const DDS_PIXEL_BYTES = (HIRES_LIGHTMAP_SIZE * HIRES_LIGHTMAP_SIZE) / 2; // DXT1 = 4bpp → 131072
const T_TOTAL_SIZE = 12 + LIGHTMAP_TILE_BYTES + 8 + 4 + 124 + DDS_PIXEL_BYTES; // 140436

/**
 * Serialize a lightmap back into the JMXVMAPT1001 format.
 * `rgba512` must be 512x512 RGBA (pixel array, 4 bytes per pixel).
 */
export function serializeT(lightmap96, rgba512) {
    if (lightmap96.length !== LIGHTMAP_TILE_BYTES) {
        throw new Error(`lightmap96 must be ${LIGHTMAP_TILE_BYTES} bytes, got ${lightmap96.length}`);
    }
    if (rgba512.length !== HIRES_LIGHTMAP_SIZE * HIRES_LIGHTMAP_SIZE * 4) {
        throw new Error(`rgba512 must be ${HIRES_LIGHTMAP_SIZE * HIRES_LIGHTMAP_SIZE * 4} bytes`);
    }

    const dxt1 = encodeDXT1(rgba512, HIRES_LIGHTMAP_SIZE, HIRES_LIGHTMAP_SIZE);
    if (dxt1.length !== DDS_PIXEL_BYTES) {
        throw new Error(`DXT1 encode produced ${dxt1.length} bytes, expected ${DDS_PIXEL_BYTES}`);
    }

    const buf = new ArrayBuffer(T_TOTAL_SIZE);
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);

    // Signature
    bytes.set(new TextEncoder().encode(SIGNATURE), 0);

    // 96x96 lightmap
    bytes.set(lightmap96, 12);

    // DDS block header: remaining size + format
    // remainingSize is the count of all bytes from this field to EOF (i.e.,
    // self + formatType + "DDS " + DDS_HEADER + pixels = 4+4+4+124+131072 = 131208).
    const ddsBlockOff = 12 + LIGHTMAP_TILE_BYTES;
    view.setUint32(ddsBlockOff, 8 + 4 + 124 + DDS_PIXEL_BYTES, true); // 131208
    view.setUint32(ddsBlockOff + 4, 3, true); // DXT1

    // "DDS "
    const ddsOff = ddsBlockOff + 8;
    bytes.set(new TextEncoder().encode('DDS '), ddsOff);

    // DDS_HEADER (124 bytes) — match the exact layout SRO writes (verified
    // against an original .t file). Notably, no DDSD_PITCH flag and
    // dwPitchOrLinearSize stays 0 — D3DXGetImageInfoFromFileInMemory rejects
    // the file otherwise.
    view.setUint32(ddsOff + 4, 124, true); // dwSize
    // dwFlags = CAPS | HEIGHT | WIDTH | PIXELFORMAT (0x1007)
    view.setUint32(ddsOff + 8, 0x1 | 0x2 | 0x4 | 0x1000, true);
    view.setUint32(ddsOff + 12, HIRES_LIGHTMAP_SIZE, true); // dwHeight
    view.setUint32(ddsOff + 16, HIRES_LIGHTMAP_SIZE, true); // dwWidth
    // dwPitchOrLinearSize = 0 (no DDSD_PITCH/LINEARSIZE flag)
    // dwDepth = 0, dwMipMapCount = 0, dwReserved1[11] = 0 (already zeroed)

    // DDS_PIXELFORMAT at ddsOff + 76
    const pfOff = ddsOff + 76;
    view.setUint32(pfOff, 32, true); // dwSize
    view.setUint32(pfOff + 4, 0x4, true); // DDPF_FOURCC
    bytes.set(new TextEncoder().encode('DXT1'), pfOff + 8);

    // dwCaps = TEXTURE (at ddsOff + 108)
    view.setUint32(ddsOff + 108, 0x1000, true);

    // Pixel data
    bytes.set(dxt1, ddsOff + 128);

    return buf;
}
