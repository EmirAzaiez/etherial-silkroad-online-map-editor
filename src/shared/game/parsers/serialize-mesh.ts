// @ts-nocheck
/**
 * Serializer for JMXVMAPM1000 (.m terrain mesh files)
 *
 * Converts parsed meshData back to the original binary format.
 * All fields are preserved for round-trip fidelity:
 * - Vertex heights, textureID + textureScale (packed uint16), brightness
 * - Water type/wave/height
 * - Tile flags (full uint16)
 * - Height min/max (recomputed)
 * - Reserved bytes (20 per block)
 */

const MESH_SIGNATURE = 'JMXVMAPM1000';
const BLOCKS_PER_SIDE = 6;
const VERTICES_PER_SIDE = 17;
const TILES_PER_SIDE = 16;

// Per block: 4(flag) + 2(envID) + 289*7(vertices) + 1+1+4(water) + 256*2(tiles) + 4+4(heights) + 20(reserved)
const BYTES_PER_BLOCK =
    4 + 2 + VERTICES_PER_SIDE * VERTICES_PER_SIDE * 7 + 1 + 1 + 4 + TILES_PER_SIDE * TILES_PER_SIDE * 2 + 4 + 4 + 20;
const TOTAL_BLOCKS = BLOCKS_PER_SIDE * BLOCKS_PER_SIDE;
const FILE_SIZE = 12 + TOTAL_BLOCKS * BYTES_PER_BLOCK;

export function serializeMesh(meshData) {
    // No changes → return original buffer as-is (zero-copy, 1:1 round-trip)
    if (!meshData.dirty && meshData.rawBuffer) return meshData.rawBuffer;

    const buffer = new ArrayBuffer(FILE_SIZE);
    const view = new DataView(buffer);
    const encoder = new TextEncoder();
    let offset = 0;

    function writeFloat(v) {
        view.setFloat32(offset, v, true);
        offset += 4;
    }
    function writeUint32(v) {
        view.setUint32(offset, v, true);
        offset += 4;
    }
    function writeUint16(v) {
        view.setUint16(offset, v, true);
        offset += 2;
    }
    function writeInt8(v) {
        view.setInt8(offset, v);
        offset += 1;
    }
    function writeUint8(v) {
        view.setUint8(offset, v);
        offset += 1;
    }

    // Signature
    const sigBytes = encoder.encode(MESH_SIGNATURE);
    new Uint8Array(buffer, 0, 12).set(sigBytes);
    offset = 12;

    // Write blocks in z-major order (zBlock outer, xBlock inner)
    for (let zBlock = 0; zBlock < BLOCKS_PER_SIDE; zBlock++) {
        for (let xBlock = 0; xBlock < BLOCKS_PER_SIDE; xBlock++) {
            const block = meshData.blocks.find((b) => b.zBlock === zBlock && b.xBlock === xBlock);
            if (!block) throw new Error(`Missing block (${xBlock}, ${zBlock})`);

            writeUint32(block.flag);
            writeUint16(block.environmentID);

            // 17x17 vertices
            for (let z = 0; z < VERTICES_PER_SIDE; z++) {
                for (let x = 0; x < VERTICES_PER_SIDE; x++) {
                    const vertex = block.vertices[z * VERTICES_PER_SIDE + x];

                    writeFloat(vertex.height);

                    // Pack textureID (bits 0-9, 10 bits) + textureScale (bits 10-15, 6 bits)
                    // Must match parsers/mesh.ts
                    const textureRaw = (vertex.textureID & 0x3ff) | ((vertex.textureScale & 0x3f) << 10);
                    writeUint16(textureRaw);

                    writeUint8(vertex.brightness);
                }
            }

            // Water
            writeInt8(block.waterType);
            writeUint8(block.waterWaveType);
            writeFloat(block.waterHeight);

            // 16x16 tiles
            for (let z = 0; z < TILES_PER_SIDE; z++) {
                for (let x = 0; x < TILES_PER_SIDE; x++) {
                    const tile = block.tiles[z * TILES_PER_SIDE + x];
                    writeUint16(tile.flag);
                }
            }

            // Recompute height min/max from current vertex data
            let heightMin = Infinity;
            let heightMax = -Infinity;
            for (const v of block.vertices) {
                if (v.height < heightMin) heightMin = v.height;
                if (v.height > heightMax) heightMax = v.height;
            }
            writeFloat(heightMax);
            writeFloat(heightMin);

            // Reserved 20 bytes
            if (block.reserved && block.reserved.length === 20) {
                const reservedArr = new Uint8Array(buffer, offset, 20);
                for (let i = 0; i < 20; i++) {
                    reservedArr[i] = block.reserved[i];
                }
            }
            offset += 20;
        }
    }

    return buffer;
}
