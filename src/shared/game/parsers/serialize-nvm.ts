// @ts-nocheck
/**
 * NVM navmesh parser (JMXVNVM 1000)
 * Parses .nvm binary files into in-memory structures for overlay rendering.
 */

const NVM_SIGNATURE = 'JMXVNVM 1000';
const REGION_SIZE = 1920;
const TILES = 96;
const TILE_SIZE = 20;

// ─── NVM Binary Parser ───

/**
 * Parse a .nvm binary file into an in-memory structure.
 * Layout is the inverse of buildNVMBuffer().
 *
 * Returns an object compatible with buildFinalNVM()'s `prepared` parameter:
 * { cells, openCellCount, cellIDs, nvmObjects, internalEdges,
 *   tileFlags, textureIDs, heightMap, planeTypeMap, planeHeightMap }
 *
 * Plus: globalEdges (needed for outer-ring patching).
 */
export function parseNVM(buffer) {
    const view = new DataView(buffer);
    let off = 0;

    function readFloat() {
        const v = view.getFloat32(off, true);
        off += 4;
        return v;
    }
    function readInt32() {
        const v = view.getInt32(off, true);
        off += 4;
        return v;
    }
    function readInt16() {
        const v = view.getInt16(off, true);
        off += 2;
        return v;
    }
    function readUint16() {
        const v = view.getUint16(off, true);
        off += 2;
        return v;
    }
    function readUint8() {
        const v = view.getUint8(off);
        off += 1;
        return v;
    }

    // Signature (12 bytes)
    const sigBytes = new Uint8Array(buffer, 0, 12);
    const sig = new TextDecoder().decode(sigBytes);
    if (sig !== NVM_SIGNATURE) throw new Error(`Invalid NVM signature: "${sig}"`);
    off = 12;

    // Object list
    const objCount = readInt16();
    const nvmObjects = [];
    for (let i = 0; i < objCount; i++) {
        const id = view.getUint32(off, true);
        off += 4;
        const px = readFloat();
        const py = readFloat();
        const pz = readFloat();
        const type = readInt16();
        const yaw = readFloat();
        const uid = readInt16();
        const short0 = readInt16();
        const isBig = readUint8();
        const isStruct = readUint8();
        const regionID = readUint16();
        const linkCount = readUint16();
        const links = [];
        for (let j = 0; j < linkCount; j++) {
            links.push({
                linkedObjID: readInt16(),
                linkedObjEdgeID: readInt16(),
                edgeID: readInt16(),
            });
        }
        nvmObjects.push({
            id,
            position: { x: px, y: py, z: pz },
            type,
            yaw,
            uid,
            short0,
            isBig,
            isStruct,
            regionID,
            links,
            // Generator-compatible aliases (additive — used by incremental NVM rebuild
            // pipeline so parseNVM output can be re-fed into serializeNVM directly).
            assetID: id,
            posX: px,
            posY: py,
            posZ: pz,
        });
    }

    // Cells
    const totalCellCount = readInt32();
    const openCellCount = readInt32();
    const cells = [];
    for (let i = 0; i < totalCellCount; i++) {
        const minX = readFloat();
        const minZ = readFloat();
        const maxX = readFloat();
        const maxZ = readFloat();
        const objIndexCount = readUint8();
        const objIndices = [];
        for (let j = 0; j < objIndexCount; j++) {
            objIndices.push(readUint16());
        }
        const tx = Math.round(minX / TILE_SIZE);
        const tz = Math.round(minZ / TILE_SIZE);
        const tw = Math.max(1, Math.round((maxX - minX) / TILE_SIZE));
        const th = Math.max(1, Math.round((maxZ - minZ) / TILE_SIZE));
        cells.push({
            min: { x: minX, z: minZ },
            max: { x: maxX, z: maxZ },
            tx,
            tz,
            tw,
            th,
            isOpen: i < openCellCount,
            objIndices,
        });
    }

    // Global edges (27 bytes each)
    const globalEdgeCount = readInt32();
    const globalEdges = [];
    for (let i = 0; i < globalEdgeCount; i++) {
        const minX = readFloat();
        const minZ = readFloat();
        const maxX = readFloat();
        const maxZ = readFloat();
        const flag = readUint8();
        const dir0 = readUint8();
        const dir1 = readUint8();
        const cell0 = readInt16();
        const cell1 = readInt16();
        const region0 = readInt16();
        const region1 = readInt16();
        globalEdges.push({
            min: { x: minX, z: minZ },
            max: { x: maxX, z: maxZ },
            flag,
            dirs: [dir0, dir1],
            cells: [cell0, cell1],
            regions: [region0, region1],
        });
    }

    // Internal edges (23 bytes each)
    const internalEdgeCount = readInt32();
    const internalEdges = [];
    for (let i = 0; i < internalEdgeCount; i++) {
        const minX = readFloat();
        const minZ = readFloat();
        const maxX = readFloat();
        const maxZ = readFloat();
        const flag = readUint8();
        const dir0 = readUint8();
        const dir1 = readUint8();
        const cell0 = readInt16();
        const cell1 = readInt16();
        internalEdges.push({
            min: { x: minX, z: minZ },
            max: { x: maxX, z: maxZ },
            flag,
            dirs: [dir0, dir1],
            cells: [cell0, cell1],
        });
    }

    // TileMap (96×96, 8 bytes per tile: uint16 CellID + uint16 unused + uint16 Flag
    // + uint16 TextureID). The game reads the cell as a WORD (STile::wCell) and
    // never the WORD after it, so a non-zero one must not change the cell.
    const cellIDs = new Int32Array(TILES * TILES);
    const tileFlags = new Uint16Array(TILES * TILES);
    const textureIDs = new Uint16Array(TILES * TILES);
    for (let i = 0; i < TILES * TILES; i++) {
        cellIDs[i] = readInt32() & 0xFFFF;
        tileFlags[i] = readUint16();
        textureIDs[i] = readUint16();
    }

    // HeightMap (97×97)
    const heightMap = new Float32Array(97 * 97);
    for (let i = 0; i < 97 * 97; i++) {
        heightMap[i] = readFloat();
    }

    // PlaneMap
    const planeTypeMap = new Uint8Array(36);
    for (let i = 0; i < 36; i++) {
        planeTypeMap[i] = readUint8();
    }
    const planeHeightMap = new Float32Array(36);
    for (let i = 0; i < 36; i++) {
        planeHeightMap[i] = readFloat();
    }

    // Generator-compatible tileMap (Array<{cellID, flag, textureID}>) — used by the
    // incremental NVM rebuild pipeline so parseNVM output can be re-fed into
    // serializeNVM without conversion. Built once here from the raw arrays.
    const tileMap = new Array(TILES * TILES);
    for (let i = 0; i < TILES * TILES; i++) {
        tileMap[i] = { cellID: cellIDs[i], flag: tileFlags[i], textureID: textureIDs[i] };
    }

    return {
        cells,
        openCellCount,
        cellIDs,
        nvmObjects,
        internalEdges,
        globalEdges,
        tileFlags,
        textureIDs,
        heightMap,
        planeTypeMap,
        planeHeightMap,
        // Generator-compatible aliases (additive)
        tileMap,
        heights: heightMap,
        planeType: planeTypeMap,
        planeHeight: planeHeightMap,
    };
}
