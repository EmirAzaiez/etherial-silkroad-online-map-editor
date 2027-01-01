// @ts-nocheck
/**
 * mesh-staging.ts — compact binary transport for terrain mesh data.
 *
 * This is NOT the .m format. It carries the raw per-block fields the server
 * needs to rebuild a meshData object and run the proprietary `serializeMesh`
 * (JMXVMAPM1000 layout — signature, bit-packing, height min/max recompute,
 * z-major block order). None of that proprietary knowledge lives here; this is
 * a plain field dump, safe to ship in the client bundle.
 *
 * Round-trip contract (verified by test): for any dirty meshData,
 *   serializeMesh(decodeMeshStaging(encodeMeshStaging(meshData)))
 * is byte-identical to serializeMesh(meshData).
 */

const STAGING_MAGIC = 0x4753544d; // 'MSTG' little-endian
const STAGING_VERSION = 1;
const VERTS_PER_BLOCK = 17 * 17; // 289
const TILES_PER_BLOCK = 16 * 16; // 256
const RESERVED_BYTES = 20;

// Header: u32 magic, u16 version, u16 blockCount
const HEADER_BYTES = 8;
// Per block: 1+1(z,x) + 4(flag) + 2(env) + 289*8(verts) + 1+1+4(water) + 256*2(tiles) + 20(reserved)
const BYTES_PER_BLOCK =
    1 + 1 + 4 + 2 + VERTS_PER_BLOCK * 8 + 1 + 1 + 4 + TILES_PER_BLOCK * 2 + RESERVED_BYTES;

export function encodeMeshStaging(meshData) {
    const blocks = meshData.blocks;
    const buf = new ArrayBuffer(HEADER_BYTES + blocks.length * BYTES_PER_BLOCK);
    const view = new DataView(buf);
    const u8 = new Uint8Array(buf);
    let off = 0;

    view.setUint32(off, STAGING_MAGIC, true); off += 4;
    view.setUint16(off, STAGING_VERSION, true); off += 2;
    view.setUint16(off, blocks.length, true); off += 2;

    for (const block of blocks) {
        view.setUint8(off, block.zBlock); off += 1;
        view.setUint8(off, block.xBlock); off += 1;
        view.setUint32(off, block.flag, true); off += 4;
        view.setUint16(off, block.environmentID, true); off += 2;

        for (let i = 0; i < VERTS_PER_BLOCK; i++) {
            const v = block.vertices[i];
            view.setFloat32(off, v.height, true); off += 4;
            view.setUint16(off, v.textureID & 0xffff, true); off += 2;
            view.setUint8(off, v.textureScale & 0xff); off += 1;
            view.setUint8(off, v.brightness & 0xff); off += 1;
        }

        view.setInt8(off, block.waterType); off += 1;
        view.setUint8(off, block.waterWaveType); off += 1;
        view.setFloat32(off, block.waterHeight, true); off += 4;

        for (let i = 0; i < TILES_PER_BLOCK; i++) {
            view.setUint16(off, block.tiles[i].flag, true); off += 2;
        }

        const reserved = block.reserved;
        if (reserved && reserved.length === RESERVED_BYTES) {
            u8.set(reserved, off);
        }
        off += RESERVED_BYTES;
    }

    return buf;
}

export function decodeMeshStaging(buf) {
    const view = new DataView(buf);
    let off = 0;

    const magic = view.getUint32(off, true); off += 4;
    if (magic !== STAGING_MAGIC) throw new Error('mesh-staging: bad magic');
    const version = view.getUint16(off, true); off += 2;
    if (version !== STAGING_VERSION) throw new Error(`mesh-staging: unsupported version ${version}`);
    const blockCount = view.getUint16(off, true); off += 2;

    const blocks = [];
    for (let b = 0; b < blockCount; b++) {
        const zBlock = view.getUint8(off); off += 1;
        const xBlock = view.getUint8(off); off += 1;
        const flag = view.getUint32(off, true); off += 4;
        const environmentID = view.getUint16(off, true); off += 2;

        const vertices = new Array(VERTS_PER_BLOCK);
        for (let i = 0; i < VERTS_PER_BLOCK; i++) {
            const height = view.getFloat32(off, true); off += 4;
            const textureID = view.getUint16(off, true); off += 2;
            const textureScale = view.getUint8(off); off += 1;
            const brightness = view.getUint8(off); off += 1;
            vertices[i] = { height, textureID, textureScale, brightness };
        }

        const waterType = view.getInt8(off); off += 1;
        const waterWaveType = view.getUint8(off); off += 1;
        const waterHeight = view.getFloat32(off, true); off += 4;

        const tiles = new Array(TILES_PER_BLOCK);
        for (let i = 0; i < TILES_PER_BLOCK; i++) {
            tiles[i] = { flag: view.getUint16(off, true) };
            off += 2;
        }

        const reserved = new Uint8Array(RESERVED_BYTES);
        reserved.set(new Uint8Array(buf, off, RESERVED_BYTES));
        off += RESERVED_BYTES;

        blocks.push({
            zBlock,
            xBlock,
            flag,
            environmentID,
            vertices,
            waterType,
            waterWaveType,
            waterHeight,
            tiles,
            reserved,
        });
    }

    // dirty:true forces serializeMesh down the full-serialize path (there is no
    // rawBuffer here, so the zero-copy branch must not be taken anyway).
    return { dirty: true, blocks };
}
