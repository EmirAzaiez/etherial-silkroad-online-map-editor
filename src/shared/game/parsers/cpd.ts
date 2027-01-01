// @ts-nocheck
/**
 * Parser for JMXVCPD 0101 (compound files)
 * Extracts the list of resource (BSR) paths.
 */

export function parseCPD(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('ascii');
    let offset = 0;

    function readUint32() {
        const v = view.getUint32(offset, true);
        offset += 4;
        return v;
    }
    function readString() {
        const len = readUint32();
        if (len === 0 || len > 10000) return '';
        const str = decoder.decode(new Uint8Array(arrayBuffer, offset, len));
        offset += len;
        return str;
    }

    // Signature
    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (!signature.startsWith('JMXVCPD')) {
        throw new Error(`Invalid CPD signature: "${signature}"`);
    }
    offset = 12;

    // Header
    const collisionOffset = readUint32();
    const resourceOffset = readUint32();
    const unkUInt0 = readUint32();
    const unkUInt1 = readUint32();
    const unkUInt2 = readUint32();
    const unkUInt3 = readUint32();
    const unkUInt4 = readUint32();

    // Object info
    const objType = readUint32();
    const objName = readString();
    const unkUInt5 = readUint32();
    const unkUInt6 = readUint32();

    // Collision resource (BSR with compound collision mesh)
    let collisionResourcePath = '';
    if (collisionOffset > 0 && collisionOffset < arrayBuffer.byteLength) {
        offset = collisionOffset;
        collisionResourcePath = readString().replace(/\\/g, '/').toLowerCase();
    }

    // Resources
    offset = resourceOffset;
    const resourceCnt = readUint32();
    const resourcePaths = [];

    for (let i = 0; i < resourceCnt; i++) {
        const path = readString();
        resourcePaths.push(path.replace(/\\/g, '/').toLowerCase());
    }

    return {
        signature,
        objName,
        collisionResourcePath,
        resourcePaths,
    };
}
