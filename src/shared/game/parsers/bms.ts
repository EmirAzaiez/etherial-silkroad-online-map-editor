// @ts-nocheck
/**
 * Parser for JMXVBMS 0110 (.bms mesh files)
 * Extracts vertex positions, normals, UVs, and face indices for rendering.
 */

import { ByteStringDecoder } from '@/shared/game/parsers/byte-string';

export function parseBMS(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new ByteStringDecoder();
    let offset = 0;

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
    function readFloat() {
        const v = view.getFloat32(offset, true);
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
    if (!signature.startsWith('JMXVBMS')) {
        throw new Error(`Invalid BMS signature: "${signature}"`);
    }
    offset = 12;

    // Header
    const header = {
        vertexOffset: readUint32(),
        skinOffset: readUint32(),
        faceOffset: readUint32(),
        clothVertexOffset: readUint32(),
        clothEdgeOffset: readUint32(),
        boundingBoxOffset: readUint32(),
        occlusionPortals: readUint32(),
        navMeshOffset: readUint32(),
        skinedNavMeshOffset: readUint32(),
        unknown9Offset: readUint32(),
        unkUInt0: readUint32(),
        navFlag: readUint32(),
    };

    const subPrimCount = readUint32();
    const vertexFlag = readUint32();
    const unkUInt2 = readUint32();

    const name = readString();
    const material = readString();
    const unkUInt3 = readUint32();

    // ─── Vertex Buffer ───
    // Offsets are absolute from start of file
    offset = header.vertexOffset;
    const vertexCount = readUint32();

    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);

    const hasLightMapUV = (vertexFlag & 0x400) !== 0;
    const hasMorphing = (vertexFlag & 0x800) !== 0;

    // Compute expected stride from known flags
    // Base: position(12) + normal(12) + uv0(8) + float0(4) + int0(4) + int1(4) = 44
    let stride = 44;
    if (hasLightMapUV) stride += 8;
    if (hasMorphing) stride += 36;

    // Universal stride detection using header offsets.
    // Try strides (multiples of 4) and validate against skinOffset.
    if (vertexCount > 0 && header.skinOffset > header.vertexOffset + 4) {
        for (let tryStride = 44; tryStride <= 120; tryStride += 4) {
            const vertexEndOffset = header.vertexOffset + 4 + vertexCount * tryStride;

            // Case 1: No post-vertex data → vertex end matches skinOffset exactly
            if (vertexEndOffset === header.skinOffset) {
                if (tryStride !== stride) {
                    console.warn(
                        `[BMS] Stride fix "${name}": ${stride} → ${tryStride} (flags=0x${vertexFlag.toString(16)})`,
                    );
                }
                stride = tryStride;
                break;
            }

            // Case 2: Lightmap path string after vertices
            if (hasLightMapUV && vertexEndOffset + 4 <= arrayBuffer.byteLength) {
                const pathLen = view.getUint32(vertexEndOffset, true);
                if (pathLen > 0 && pathLen < 500 && vertexEndOffset + 4 + pathLen === header.skinOffset) {
                    if (tryStride !== stride) {
                        console.warn(
                            `[BMS] Stride fix "${name}": ${stride} → ${tryStride} (flags=0x${vertexFlag.toString(16)}, lm)`,
                        );
                    }
                    stride = tryStride;
                    break;
                }
            }
        }
    }

    for (let i = 0; i < vertexCount; i++) {
        // Position (Vector3) - 12 bytes
        positions[i * 3 + 0] = readFloat();
        positions[i * 3 + 1] = readFloat();
        positions[i * 3 + 2] = readFloat();

        // Normal (Vector3) - 12 bytes
        normals[i * 3 + 0] = readFloat();
        normals[i * 3 + 1] = readFloat();
        normals[i * 3 + 2] = readFloat();

        // UV (Vector2) - 8 bytes
        // SR uses V top-down; Three.js uses V bottom-up → flip V
        uvs[i * 2 + 0] = readFloat();
        uvs[i * 2 + 1] = 1 - readFloat();

        // Skip remaining per-vertex data (optional fields, extras)
        offset += stride - 32;
    }

    // ─── Face Buffer ───
    offset = header.faceOffset;
    const faceCount = readUint32();

    // SR uses clockwise winding (left-handed); Three.js uses counter-clockwise
    // → swap v1/v2 to reverse winding order
    const indices = new Uint16Array(faceCount * 3);
    for (let i = 0; i < faceCount; i++) {
        const v0 = readUint16();
        const v1 = readUint16();
        const v2 = readUint16();
        indices[i * 3 + 0] = v0;
        indices[i * 3 + 1] = v2;
        indices[i * 3 + 2] = v1;
    }

    // Bounding box from header (exact values stored in the BMS file)
    let bbox = null;
    if (header.boundingBoxOffset > 0 && header.boundingBoxOffset + 24 <= arrayBuffer.byteLength) {
        offset = header.boundingBoxOffset;
        bbox = {
            minX: readFloat(),
            minY: readFloat(),
            minZ: readFloat(),
            maxX: readFloat(),
            maxY: readFloat(),
            maxZ: readFloat(),
        };
    }

    return {
        name,
        material,
        vertexCount,
        faceCount,
        positions,
        normals,
        uvs,
        indices,
        bbox,
        navMeshOffset: header.navMeshOffset,
        navFlag: header.navFlag,
    };
}

/**
 * Parse the NavMeshObj data embedded in a BMS file at the given offset.
 * Returns vertices, cells, outlineEdges, and inlineEdges.
 *
 * @param {ArrayBuffer} arrayBuffer - The full BMS file buffer
 * @param {number} navMeshOffset - Absolute offset to NavMeshObj section
 * @param {number} navFlag - NavFlag from BMS header (controls optional EventZoneData)
 * @returns {{ vertices: Array, cells: Array, outlineEdges: Array, inlineEdges: Array }}
 */
/**
 * Full parser for BMS files — returns ALL sections for round-trip editing.
 * Unlike parseBMS, does NOT apply display transforms (UV flip, winding swap).
 */
export function parseBMSFull(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new ByteStringDecoder();
    let offset = 0;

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
    function readFloat() {
        const v = view.getFloat32(offset, true);
        offset += 4;
        return v;
    }
    function readUint8() {
        const v = view.getUint8(offset);
        offset += 1;
        return v;
    }
    function readString() {
        const len = readUint32();
        if (len === 0 || len > 10000) return '';
        const str = decoder.decode(new Uint8Array(arrayBuffer, offset, len));
        offset += len;
        return str;
    }

    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (!signature.startsWith('JMXVBMS')) throw new Error(`Invalid BMS signature: "${signature}"`);
    offset = 12;

    const header = {
        vertexOffset: readUint32(),
        skinOffset: readUint32(),
        faceOffset: readUint32(),
        clothVertexOffset: readUint32(),
        clothEdgeOffset: readUint32(),
        boundingBoxOffset: readUint32(),
        occlusionPortals: readUint32(),
        navMeshOffset: readUint32(),
        skinedNavMeshOffset: readUint32(),
        unknown9Offset: readUint32(),
        unkUInt0: readUint32(),
        navFlag: readUint32(),
    };

    const subPrimCount = readUint32();
    const vertexFlag = readUint32();
    const unkUInt2 = readUint32();
    const name = readString();
    const material = readString();
    const unkUInt3 = readUint32();

    // Stride detection (same logic as parseBMS)
    const hasLightMapUV = (vertexFlag & 0x400) !== 0;
    const hasMorphing = (vertexFlag & 0x800) !== 0;
    let stride = 44;
    if (hasLightMapUV) stride += 8;
    if (hasMorphing) stride += 36;

    offset = header.vertexOffset;
    const vertexCount = readUint32();

    if (vertexCount > 0 && header.skinOffset > header.vertexOffset + 4) {
        for (let tryStride = 44; tryStride <= 120; tryStride += 4) {
            const vertexEndOffset = header.vertexOffset + 4 + vertexCount * tryStride;
            if (vertexEndOffset === header.skinOffset) {
                stride = tryStride;
                break;
            }
            if (hasLightMapUV && vertexEndOffset + 4 <= arrayBuffer.byteLength) {
                const pathLen = view.getUint32(vertexEndOffset, true);
                if (pathLen > 0 && pathLen < 500 && vertexEndOffset + 4 + pathLen === header.skinOffset) {
                    stride = tryStride;
                    break;
                }
            }
        }
    }

    const extraSize = stride - 32;
    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);
    const vertexExtras = new Uint8Array(vertexCount * Math.max(0, extraSize));

    for (let i = 0; i < vertexCount; i++) {
        positions[i * 3 + 0] = readFloat();
        positions[i * 3 + 1] = readFloat();
        positions[i * 3 + 2] = readFloat();
        normals[i * 3 + 0] = readFloat();
        normals[i * 3 + 1] = readFloat();
        normals[i * 3 + 2] = readFloat();
        uvs[i * 2 + 0] = readFloat();
        uvs[i * 2 + 1] = readFloat(); // RAW — no V flip
        if (extraSize > 0) {
            vertexExtras.set(new Uint8Array(arrayBuffer, offset, extraSize), i * extraSize);
            offset += extraSize;
        }
    }

    // Lightmap path (between vertex buffer end and skin start)
    let lightmapPath = '';
    const vertexEnd = header.vertexOffset + 4 + vertexCount * stride;
    if (vertexEnd < header.skinOffset) {
        offset = vertexEnd;
        lightmapPath = readString();
    }

    // Skin
    offset = header.skinOffset;
    const boneCount = readUint32();
    const bones = [];
    for (let i = 0; i < boneCount; i++) bones.push(readString());
    const skinBytes = new Uint8Array(vertexCount * 6);
    if (vertexCount > 0) {
        skinBytes.set(new Uint8Array(arrayBuffer, offset, vertexCount * 6));
        offset += vertexCount * 6;
    }

    // Faces (RAW — no winding swap)
    offset = header.faceOffset;
    const faceCount = readUint32();
    const indices = new Uint16Array(faceCount * 3);
    for (let i = 0; i < faceCount; i++) {
        indices[i * 3 + 0] = readUint16();
        indices[i * 3 + 1] = readUint16();
        indices[i * 3 + 2] = readUint16();
    }

    // Bounding box
    offset = header.boundingBoxOffset;
    const bbox = {
        minX: readFloat(),
        minY: readFloat(),
        minZ: readFloat(),
        maxX: readFloat(),
        maxY: readFloat(),
        maxZ: readFloat(),
    };

    // Raw section extraction for round-tripping
    const sects = [];
    const addSect = (n, o) => {
        if (o > 0) sects.push([n, o]);
    };
    addSect('vertex', header.vertexOffset);
    addSect('skin', header.skinOffset);
    addSect('face', header.faceOffset);
    addSect('clothVertex', header.clothVertexOffset);
    addSect('clothEdge', header.clothEdgeOffset);
    addSect('bbox', header.boundingBoxOffset);
    addSect('occlusion', header.occlusionPortals);
    addSect('navMesh', header.navMeshOffset);
    addSect('skinedNavMesh', header.skinedNavMeshOffset);
    addSect('unknown9', header.unknown9Offset);
    sects.sort((a, b) => a[1] - b[1]);

    function rawSection(sName) {
        const idx = sects.findIndex((s) => s[0] === sName);
        if (idx < 0) return null;
        const start = sects[idx][1];
        const end = idx + 1 < sects.length ? sects[idx + 1][1] : arrayBuffer.byteLength;
        return new Uint8Array(arrayBuffer.slice(start, end));
    }

    return {
        header,
        subPrimCount,
        vertexFlag,
        unkUInt2,
        name,
        material,
        unkUInt3,
        vertexCount,
        stride,
        extraSize,
        positions,
        normals,
        uvs,
        vertexExtras,
        lightmapPath,
        boneCount,
        bones,
        skinBytes,
        faceCount,
        indices,
        bbox,
        clothVertexRaw: rawSection('clothVertex') || new Uint8Array([0, 0, 0, 0]),
        clothEdgeRaw: rawSection('clothEdge') || new Uint8Array([0, 0, 0, 0]),
        occlusionRaw: rawSection('occlusion') || new Uint8Array([0, 0, 0, 0]),
        navMeshRaw: rawSection('navMesh'),
        skinedNavMeshRaw: rawSection('skinedNavMesh'),
        unknown9Raw: rawSection('unknown9') || new Uint8Array([0, 0, 0, 0]),
        navFlag: header.navFlag,
        unkUInt0: header.unkUInt0,
    };
}

export function parseBMSNavMesh(arrayBuffer, navMeshOffset, navFlag) {
    const view = new DataView(arrayBuffer);
    const decoder = new ByteStringDecoder();
    let offset = navMeshOffset;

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
    function readFloat() {
        const v = view.getFloat32(offset, true);
        offset += 4;
        return v;
    }
    function readUint8() {
        const v = view.getUint8(offset);
        offset += 1;
        return v;
    }

    // NavVertices
    const vertexCount = readUint32();
    const vertices = new Array(vertexCount);
    for (let i = 0; i < vertexCount; i++) {
        const x = readFloat();
        const y = readFloat();
        const z = readFloat();
        const bisectorIndex = readUint8();
        vertices[i] = { x, y, z, bisectorIndex };
    }

    // NavCells
    const collisionCellCount = readUint32();
    const cells = new Array(collisionCellCount);
    for (let i = 0; i < collisionCellCount; i++) {
        const v0 = readUint16();
        const v1 = readUint16();
        const v2 = readUint16();
        const flag = readUint16();
        const eventZone = navFlag & 2 ? readUint8() : 0; // EventZoneData
        cells[i] = { v0, v1, v2, flag, eventZone };
    }

    // NavOutlineEdges
    const outlineLinkCount = readUint32();
    const outlineEdges = new Array(outlineLinkCount);
    for (let i = 0; i < outlineLinkCount; i++) {
        const srcVertex = readUint16();
        const dstVertex = readUint16();
        const srcCell = readUint16();
        const dstCell = readUint16();
        const flag = readUint8();
        const eventZone = navFlag & 1 ? readUint8() : 0; // EventZoneData
        outlineEdges[i] = { srcVertex, dstVertex, srcCell, dstCell, flag, eventZone };
    }

    // NavInlineEdges
    const inlineLinkCount = readUint32();
    const inlineEdges = new Array(inlineLinkCount);
    for (let i = 0; i < inlineLinkCount; i++) {
        const srcVertex = readUint16();
        const dstVertex = readUint16();
        const srcCell = readUint16();
        const dstCell = readUint16();
        const flag = readUint8();
        const eventZone = navFlag & 1 ? readUint8() : 0; // EventZoneData
        inlineEdges[i] = { srcVertex, dstVertex, srcCell, dstCell, flag, eventZone };
    }

    // Named events (navFlag & 4): u32 count, then one length-prefixed name
    // each. Event zone bytes above index into this list, so the editor must
    // write it back (serializeNavMesh) or every event zone points nowhere.
    const events = [];
    if (navFlag & 4 && offset + 4 <= view.byteLength) {
        const eventCount = readUint32();
        for (let i = 0; i < eventCount && offset + 4 <= view.byteLength; i++) {
            const len = readUint32();
            if (len > 10000 || offset + len > view.byteLength) break;
            events.push(decoder.decode(new Uint8Array(arrayBuffer, offset, len)));
            offset += len;
        }
    }

    return { vertices, cells, outlineEdges, inlineEdges, events };
}
