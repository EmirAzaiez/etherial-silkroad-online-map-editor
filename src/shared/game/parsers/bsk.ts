// @ts-nocheck
/**
 * Parser + writer for JMXVBSK 0101 (.bsk skeleton files)
 *
 * Format:
 *   12  string   Signature          "JMXVBSK 0101"
 *   4   uint32   subPrimCount       number of bones
 *   foreach bone:
 *     1  byte    boneType           0 = CPrimBone, 1 = CPrimDummy
 *     4+N string boneName
 *     4+N string parentBoneName
 *     16 quat    rotationToParent       (xyzw floats)
 *     12 vec3    translationToParent
 *     16 quat    rotationToOrigin
 *     12 vec3    translationToOrigin
 *     16 quat    rotationToLocal
 *     12 vec3    translationToLocal
 *     4  uint32  childBoneCount
 *     foreach child: 4+N string childBoneName
 *   4   uint32   unkUInt0           always 0 in samples
 *   4   uint32   unkUInt1           always 0 in samples
 */

import { ByteStringDecoder, ByteStringEncoder } from '@/shared/game/parsers/byte-string';

const SIGNATURE = 'JMXVBSK 0101';

export function parseBSK(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new ByteStringDecoder();
    let offset = 0;

    function readUint8() {
        const v = view.getUint8(offset);
        offset += 1;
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
        if (len > 10000) throw new Error(`BSK string too long: ${len}`);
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
    if (!signature.startsWith('JMXVBSK')) {
        throw new Error(`Invalid BSK signature: "${signature}"`);
    }
    offset = 12;

    const boneCount = readUint32();
    const bones = [];
    for (let i = 0; i < boneCount; i++) {
        const type = readUint8();
        const name = readString();
        const parentName = readString();

        const rotationToParent = readQuat();
        const translationToParent = readVec3();
        const rotationToOrigin = readQuat();
        const translationToOrigin = readVec3();
        const rotationToLocal = readQuat();
        const translationToLocal = readVec3();

        const childCount = readUint32();
        const children = [];
        for (let c = 0; c < childCount; c++) children.push(readString());

        bones.push({
            type,
            name,
            parentName,
            rotationToParent,
            translationToParent,
            rotationToOrigin,
            translationToOrigin,
            rotationToLocal,
            translationToLocal,
            children,
        });
    }

    const unkUInt0 = readUint32();
    const unkUInt1 = readUint32();

    return { signature: signature.trim(), bones, unkUInt0, unkUInt1 };
}

/**
 * Serialize a BSK back to bytes. Round-trips byte-identical for unmodified
 * input — verified against c_horse.bsk / bandit.bsk / bonelord.bsk.
 */
export function writeBSK(bskData) {
    const encoder = new ByteStringEncoder();

    // Pass 1: compute exact size so we allocate the buffer once.
    let size = 12 + 4; // signature + boneCount
    for (const b of bskData.bones) {
        size += 1; // type
        size += 4 + b.name.length; // name
        size += 4 + b.parentName.length; // parentName
        size += 16 + 12 + 16 + 12 + 16 + 12; // 3 quats + 3 vec3s
        size += 4; // childCount
        for (const c of b.children) size += 4 + c.length;
    }
    size += 4 + 4; // unkUInt0 + unkUInt1

    const buffer = new ArrayBuffer(size);
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    let offset = 0;

    function writeUint8(v) { view.setUint8(offset, v); offset += 1; }
    function writeUint32(v) { view.setUint32(offset, v, true); offset += 4; }
    function writeFloat(v) { view.setFloat32(offset, v, true); offset += 4; }
    function writeString(s) {
        const enc = encoder.encode(s);
        writeUint32(enc.length);
        bytes.set(enc, offset);
        offset += enc.length;
    }
    function writeQuat(q) { writeFloat(q.x); writeFloat(q.y); writeFloat(q.z); writeFloat(q.w); }
    function writeVec3(v) { writeFloat(v.x); writeFloat(v.y); writeFloat(v.z); }

    // Signature — always re-emit the canonical "JMXVBSK 0101" so we don't
    // propagate stray whitespace if the field was trimmed during parse.
    bytes.set(encoder.encode(SIGNATURE), 0);
    offset = 12;

    writeUint32(bskData.bones.length);
    for (const b of bskData.bones) {
        writeUint8(b.type);
        writeString(b.name);
        writeString(b.parentName);
        writeQuat(b.rotationToParent);
        writeVec3(b.translationToParent);
        writeQuat(b.rotationToOrigin);
        writeVec3(b.translationToOrigin);
        writeQuat(b.rotationToLocal);
        writeVec3(b.translationToLocal);
        writeUint32(b.children.length);
        for (const c of b.children) writeString(c);
    }
    writeUint32(bskData.unkUInt0 || 0);
    writeUint32(bskData.unkUInt1 || 0);

    return buffer;
}

// ─── Mount-point helpers ───

const SADDLE_NAME = 'saddle';

export function findBoneIndex(bskData, name) {
    const lower = name.toLowerCase();
    return bskData.bones.findIndex((b) => b.name.toLowerCase() === lower);
}

export function findSaddleBone(bskData) {
    const idx = findBoneIndex(bskData, SADDLE_NAME);
    return idx >= 0 ? bskData.bones[idx] : null;
}

// Quaternion / vec3 math (kept dependency-free so parsers stay isolated).
function quatMul(a, b) {
    return {
        x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
        y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
        z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
        w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    };
}
function quatConj(q) {
    return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}
function quatRotateVec(q, v) {
    // v' = q * v * q⁻¹, optimized: v' = v + 2 * q.xyz × (q.xyz × v + q.w * v)
    const ix = q.w * v.x + q.y * v.z - q.z * v.y;
    const iy = q.w * v.y + q.z * v.x - q.x * v.z;
    const iz = q.w * v.z + q.x * v.y - q.y * v.x;
    const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
    return {
        x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
        y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
        z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
    };
}

/**
 * Insert or update the `saddle` bone in a BSK. The saddle's world bind-pose
 * transform is what the user picks via the editor's gizmo, so we accept world
 * inputs and derive the bone-local transforms from there.
 *
 * @param {object}   bskData         parsed BSK (mutated in place + returned)
 * @param {object}   args
 * @param {{x,y,z}}  args.worldTranslation  saddle world position in bind pose
 * @param {{x,y,z,w}} args.worldRotation     saddle world orientation in bind pose
 * @param {string}  [args.parentName]       required when creating; ignored on update
 */
export function upsertSaddleBone(bskData, { worldTranslation, worldRotation, parentName }) {
    const existingIdx = findBoneIndex(bskData, SADDLE_NAME);
    const isCreate = existingIdx < 0;

    // Resolve the parent bone (existing saddle keeps its current parent).
    const parentKey = isCreate ? parentName : bskData.bones[existingIdx].parentName;
    if (!parentKey) throw new Error('upsertSaddleBone: parentName required when creating a new saddle bone');
    const parentIdx = findBoneIndex(bskData, parentKey);
    if (parentIdx < 0) throw new Error(`upsertSaddleBone: parent bone "${parentKey}" not found in BSK`);
    const parent = bskData.bones[parentIdx];

    // World → parent-local transform. The saddle's local transform is the
    // parent's inverse world transform applied to the saddle's world transform.
    const parentInvRot = quatConj(parent.rotationToOrigin);
    const deltaT = {
        x: worldTranslation.x - parent.translationToOrigin.x,
        y: worldTranslation.y - parent.translationToOrigin.y,
        z: worldTranslation.z - parent.translationToOrigin.z,
    };
    const localTranslation = quatRotateVec(parentInvRot, deltaT);
    const localRotation = quatMul(parentInvRot, worldRotation);

    // World transforms (rotationToOrigin/translationToOrigin) are stored
    // explicitly in the file (not recomputed by the engine), and the inverse
    // pair is the bind matrix inverse used for skinning.
    const invWorldRot = quatConj(worldRotation);
    const invWorldT = quatRotateVec(invWorldRot, {
        x: -worldTranslation.x, y: -worldTranslation.y, z: -worldTranslation.z,
    });

    if (isCreate) {
        // Use the parent's actual name (matching its case) so the link is exact.
        const saddleBone = {
            type: 1, // CPrimDummy — no skin weights, just an anchor
            name: SADDLE_NAME,
            parentName: parent.name,
            rotationToParent: localRotation,
            translationToParent: localTranslation,
            rotationToOrigin: { ...worldRotation },
            translationToOrigin: { ...worldTranslation },
            rotationToLocal: invWorldRot,
            translationToLocal: invWorldT,
            children: [],
        };
        bskData.bones.push(saddleBone);
        // Register as a child of the parent so the SRO engine walks into it.
        if (!parent.children.includes(SADDLE_NAME)) parent.children.push(SADDLE_NAME);
    } else {
        const b = bskData.bones[existingIdx];
        b.rotationToParent = localRotation;
        b.translationToParent = localTranslation;
        b.rotationToOrigin = { ...worldRotation };
        b.translationToOrigin = { ...worldTranslation };
        b.rotationToLocal = invWorldRot;
        b.translationToLocal = invWorldT;
    }

    return bskData;
}

/**
 * Remove the saddle bone (and its registration in the parent's children list).
 * Returns true if a saddle was found and removed.
 */
export function removeSaddleBone(bskData) {
    const idx = findBoneIndex(bskData, SADDLE_NAME);
    if (idx < 0) return false;
    const saddle = bskData.bones[idx];
    const parentIdx = findBoneIndex(bskData, saddle.parentName);
    if (parentIdx >= 0) {
        const p = bskData.bones[parentIdx];
        p.children = p.children.filter((c) => c.toLowerCase() !== SADDLE_NAME);
    }
    bskData.bones.splice(idx, 1);
    return true;
}

