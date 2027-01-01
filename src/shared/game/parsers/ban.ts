// @ts-nocheck
/**
 * Parser for JMXVBAN 0102 (.ban animation files)
 * Extracts keyframe timing and per-bone rotation/translation keyframes.
 *
 * Format:
 *   12  string  Signature              "JMXVBAN 0102"
 *   4   int32   int0                   (0 in all files, 0102+)
 *   4   int32   int1                   (0 in all files, 0102+)
 *   4+N string  name
 *   4   int32   duration               (ms)
 *   4   int32   framesPerSecond
 *   4   int32   type                   0 = OneShot, 1 = Cyclic
 *
 *   4   uint32  keyframeTimeCount
 *   foreach kf: 4 uint32 keyframeTimeMs
 *
 *   4   uint32  animatedBoneCount
 *   foreach animatedBone:
 *     4+N string boneName
 *     4   uint32 keyframeCount
 *     foreach kf:
 *        16 quat (xyzw)  rotation
 *        12 vec3         translation
 */

export const BAN_TYPE_ONESHOT = 0;
export const BAN_TYPE_CYCLIC = 1;

export function parseBAN(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('ascii');
    let offset = 0;

    function readInt32() {
        const v = view.getInt32(offset, true);
        offset += 4;
        return v;
    }
    function readUint32() {
        const v = view.getUint32(offset, true);
        offset += 4;
        return v;
    }
    function readFloat() {
        const v = view.getFloat32(offset, true);
        offset += 4;
        return v;
    }
    function readString() {
        const len = readUint32();
        if (len === 0) return '';
        if (len > 10000) throw new Error(`BAN string too long: ${len}`);
        const str = decoder.decode(new Uint8Array(arrayBuffer, offset, len));
        offset += len;
        return str;
    }
    function readQuat() {
        return { x: readFloat(), y: readFloat(), z: readFloat(), w: readFloat() };
    }
    function readVec3() {
        return { x: readFloat(), y: readFloat(), z: readFloat() };
    }

    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (!signature.startsWith('JMXVBAN')) {
        throw new Error(`Invalid BAN signature: "${signature}"`);
    }
    offset = 12;

    // Detect version from signature ("JMXVBAN 0102" etc.)
    const versionStr = signature.slice(7).trim(); // e.g. "0102"
    const version = parseInt(versionStr, 10) || 0;

    // 0102+ adds two int32 reserved fields
    let int0 = 0;
    let int1 = 0;
    if (version >= 102) {
        int0 = readInt32();
        int1 = readInt32();
    }

    const name = readString();
    const duration = readInt32(); // ms
    const fps = readInt32();
    const type = readInt32(); // 0 = OneShot, 1 = Cyclic

    // Keyframe times
    const keyframeTimeCount = readUint32();
    const keyframeTimes = new Uint32Array(keyframeTimeCount);
    for (let i = 0; i < keyframeTimeCount; i++) {
        keyframeTimes[i] = readUint32();
    }

    // Animated bones
    const animatedBoneCount = readUint32();
    const animatedBones = [];
    for (let i = 0; i < animatedBoneCount; i++) {
        const boneName = readString();
        const keyframeCount = readUint32();
        const rotations = new Float32Array(keyframeCount * 4);
        const translations = new Float32Array(keyframeCount * 3);
        for (let k = 0; k < keyframeCount; k++) {
            const r = readQuat();
            rotations[k * 4 + 0] = r.x;
            rotations[k * 4 + 1] = r.y;
            rotations[k * 4 + 2] = r.z;
            rotations[k * 4 + 3] = r.w;
            const t = readVec3();
            translations[k * 3 + 0] = t.x;
            translations[k * 3 + 1] = t.y;
            translations[k * 3 + 2] = t.z;
        }
        animatedBones.push({ boneName, keyframeCount, rotations, translations });
    }

    return {
        signature: signature.trim(),
        version,
        name,
        duration,
        fps,
        type,
        isCyclic: type === BAN_TYPE_CYCLIC,
        keyframeTimes,
        animatedBones,
    };
}
