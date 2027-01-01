// @ts-nocheck
/**
 * Parser for JMXVMAPM1000 (.m terrain mesh files)
 *
 * Each region file contains 6x6 blocks.
 * Each block has 17x17 vertices with height/texture/brightness data.
 * Each block has 16x16 tiles with collision flags.
 */

const MESH_SIGNATURE = 'JMXVMAPM1000';
const BLOCKS_PER_SIDE = 6;
const VERTICES_PER_SIDE = 17;
const TILES_PER_SIDE = 16;

export function parseMesh(arrayBuffer) {
    // Store a copy of the entire original buffer for 1:1 export
    const rawBuffer = arrayBuffer.slice(0);

    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('ascii');
    let offset = 0;

    function readFloat() {
        const v = view.getFloat32(offset, true);
        offset += 4;
        return v;
    }
    function readUint32() {
        const v = view.getUint32(offset, true);
        offset += 4;
        return v;
    }
    function readUint16() {
        const v = view.getUint16(offset, true);
        offset += 2;
        return v;
    }
    function readInt16() {
        const v = view.getInt16(offset, true);
        offset += 2;
        return v;
    }
    function readInt8() {
        const v = view.getInt8(offset);
        offset += 1;
        return v;
    }
    function readUint8() {
        const v = view.getUint8(offset);
        offset += 1;
        return v;
    }

    // Verify signature
    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (signature !== MESH_SIGNATURE) {
        throw new Error(`Invalid mesh signature: "${signature}"`);
    }
    offset = 12;

    const blocks = [];

    for (let zBlock = 0; zBlock < BLOCKS_PER_SIDE; zBlock++) {
        for (let xBlock = 0; xBlock < BLOCKS_PER_SIDE; xBlock++) {
            const flag = readUint32(); // 0 = None, 1 = Culled
            const environmentID = readUint16();

            // 17x17 vertices
            const vertices = [];
            for (let z = 0; z < VERTICES_PER_SIDE; z++) {
                for (let x = 0; x < VERTICES_PER_SIDE; x++) {
                    const height = readFloat();
                    const textureRaw = readUint16();
                    const brightness = readUint8();

                    // Client terrain builder uses the low 10 bits as the tile2d material id.
                    const textureID = textureRaw & 0x3ff; // bits 0-9   (10 bits)
                    const textureScale = (textureRaw >> 10) & 0x3f; // bits 10-15 (6 bits)

                    vertices.push({ height, textureID, textureScale, brightness });
                }
            }

            const waterType = readInt8(); // -1 = None, 0 = Water, 1 = Ice
            const waterWaveType = readUint8();
            const waterHeight = readFloat();

            // 16x16 tiles
            const tiles = [];
            for (let z = 0; z < TILES_PER_SIDE; z++) {
                for (let x = 0; x < TILES_PER_SIDE; x++) {
                    const tileFlag = readUint16();
                    tiles.push({ flag: tileFlag, blocked: (tileFlag & 1) === 1 });
                }
            }

            const heightMax = readFloat();
            const heightMin = readFloat();

            // 20 bytes reserved
            const reserved = new Uint8Array(arrayBuffer, offset, 20);
            offset += 20;

            blocks.push({
                xBlock,
                zBlock,
                flag,
                culled: flag === 1,
                environmentID,
                vertices,
                waterType,
                waterWaveType,
                waterHeight,
                tiles,
                heightMax,
                heightMin,
                reserved: Array.from(reserved),
            });
        }
    }

    return { signature, blocks, rawBuffer, dirty: false };
}

/**
 * Extract a flat Float32Array of heights for a full region (97x97 grid).
 * The 6x6 blocks with 17x17 vertices overlap by 1 on edges,
 * giving us 6*16+1 = 97 unique vertices per axis.
 */
export function extractHeightmap(meshData) {
    const size = BLOCKS_PER_SIDE * TILES_PER_SIDE + 1; // 97
    const heights = new Float32Array(size * size);

    for (const block of meshData.blocks) {
        const baseX = block.xBlock * TILES_PER_SIDE;
        const baseZ = block.zBlock * TILES_PER_SIDE;

        for (let z = 0; z < VERTICES_PER_SIDE; z++) {
            for (let x = 0; x < VERTICES_PER_SIDE; x++) {
                const globalX = baseX + x;
                const globalZ = baseZ + z;

                if (globalX < size && globalZ < size) {
                    const vertex = block.vertices[z * VERTICES_PER_SIDE + x];
                    heights[globalZ * size + globalX] = vertex.height;
                }
            }
        }
    }

    return { heights, size };
}

/**
 * Extract a flat Uint16Array of texture IDs for a full region (97x97 grid).
 * Same layout as extractHeightmap — overlapping block edges merged.
 */
export function extractTextureIdMap(meshData) {
    const size = BLOCKS_PER_SIDE * TILES_PER_SIDE + 1; // 97
    const textureIds = new Uint16Array(size * size);
    const textureScales = new Uint8Array(size * size);
    const brightness = new Uint8Array(size * size);

    for (const block of meshData.blocks) {
        const baseX = block.xBlock * TILES_PER_SIDE;
        const baseZ = block.zBlock * TILES_PER_SIDE;

        for (let z = 0; z < VERTICES_PER_SIDE; z++) {
            for (let x = 0; x < VERTICES_PER_SIDE; x++) {
                const globalX = baseX + x;
                const globalZ = baseZ + z;

                if (globalX < size && globalZ < size) {
                    const vertex = block.vertices[z * VERTICES_PER_SIDE + x];
                    const idx = globalZ * size + globalX;
                    textureIds[idx] = vertex.textureID;
                    textureScales[idx] = vertex.textureScale;
                    brightness[idx] = vertex.brightness;
                }
            }
        }
    }

    return { textureIds, textureScales, brightness, size };
}
