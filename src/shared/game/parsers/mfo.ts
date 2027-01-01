// @ts-nocheck
/**
 * Parser for JMXVMFO 1000 (mapinfo.mfo)
 *
 * Structure:
 *   12 bytes  - signature "JMXVMFO 1000"
 *   2  bytes  - MapWidth (256 max)
 *   2  bytes  - MapHeight (128 max)
 *   8  bytes  - 4 unknown shorts
 *   8192 bytes - RegionData bitarray (256*256 = 65536 bits)
 */

const MFO_SIGNATURE = 'JMXVMFO 1000';

export function parseMFO(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('ascii');

    // Read signature
    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (signature !== MFO_SIGNATURE) {
        throw new Error(`Invalid MFO signature: "${signature}"`);
    }

    const mapWidth = view.getUint16(12, true); // little-endian
    const mapHeight = view.getUint16(14, true);

    const short0 = view.getInt16(16, true);
    const short1 = view.getInt16(18, true);
    const short2 = view.getInt16(20, true);
    const short3 = view.getInt16(22, true);

    // RegionData: 8192 bytes = 65536 bits (256 * 256 grid)
    const regionDataOffset = 24;
    const regionData = new Uint8Array(arrayBuffer, regionDataOffset, 8192);

    // Build a map of active regions
    const regions = [];
    let activeCount = 0;

    for (let i = 0; i < 65536; i++) {
        const byteIndex = Math.floor(i / 8);
        const bitIndex = 7 - (i % 8);
        const isActive = (regionData[byteIndex] >> bitIndex) & 1;

        if (isActive) {
            // RegionID encodes X and Y:
            // Lower 8 bits = X (0-255)
            // Upper 7 bits = Y (0-127), bit 15 = dungeon flag
            const regionID = i;
            const x = regionID & 0xff;
            const y = (regionID >> 8) & 0x7f;
            const isDungeon = (regionID >> 15) & 1;

            regions.push({ regionID, x, y, isDungeon });
            activeCount++;
        }
    }

    return {
        signature,
        mapWidth,
        mapHeight,
        unknowns: [short0, short1, short2, short3],
        regions,
        activeCount,
        regionData,
        // Helper: check if a region exists
        hasRegion(x, y) {
            const id = (y << 8) | x;
            const byteIndex = Math.floor(id / 8);
            const bitIndex = 7 - (id % 8);
            return (regionData[byteIndex] >> bitIndex) & 1;
        },
        // Toggle a region's active state in the bitarray
        setRegionActive(x, y, active) {
            const id = (y << 8) | x;
            const byteIndex = Math.floor(id / 8);
            const bitIndex = 7 - (id % 8);
            if (active) {
                regionData[byteIndex] |= 1 << bitIndex;
            } else {
                regionData[byteIndex] &= ~(1 << bitIndex);
            }
        },
        // Get folder and filename for a region
        // Structure: Map/{Y}/{X}.m
        getRegionPath(x, y) {
            return `${y}/${x}`;
        },
    };
}
