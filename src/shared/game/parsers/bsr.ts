// @ts-nocheck
/**
 * Parser for JMXVRES 0109 (.bsr resource files)
 * parseBSR — lightweight, extracts mesh/material paths + particles + bbox (used by renderer)
 * parseBSRFull — complete round-trip parser for BSR editor
 *
 * The serializer (`serializeBSR`) lives in `./bsr-serialize`.
 */

import { ByteStringDecoder } from '@/shared/game/parsers/byte-string';

// ─── Full BSR parser (all sections, round-trip capable) ───
export function parseBSRFull(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new ByteStringDecoder();
    let offset = 0;

    function readUint8() {
        const v = view.getUint8(offset);
        offset += 1;
        return v;
    }
    function readUint16() {
        const v = view.getUint16(offset, true);
        offset += 2;
        return v;
    }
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
    function readVec3() {
        return { x: readFloat(), y: readFloat(), z: readFloat() };
    }
    function readString() {
        const len = readUint32();
        if (len === 0) return '';
        if (len > 100000) throw new Error(`String too long: ${len}`);
        const str = decoder.decode(new Uint8Array(arrayBuffer, offset, len));
        offset += len;
        return str;
    }
    function readBytes(n) {
        const arr = new Uint8Array(arrayBuffer, offset, n);
        offset += n;
        return new Uint8Array(arr);
    }

    // Signature
    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (!signature.startsWith('JMXVRES')) throw new Error(`Invalid BSR: "${signature}"`);
    offset = 12;

    // Header offsets (8 * uint32)
    const header = {
        materialOffset: readUint32(),
        meshOffset: readUint32(),
        skeletonOffset: readUint32(),
        animationOffset: readUint32(),
        primMeshGroupOffset: readUint32(),
        primAniGroupOffset: readUint32(),
        modPaletteOffset: readUint32(),
        collisionOffset: readUint32(),
    };
    // Flags (5 * uint32)
    const flags = {
        primMeshFlag: readUint32(),
        modDataFlag: readUint32(),
        int2: readUint32(),
        int3: readUint32(),
        int4: readUint32(),
    };

    // Object general info (sequential after the header). This is the only
    // section before we start jumping around via absolute offsets, so if this
    // fails we still want to attempt the rest of the sections.
    let objType = 0;
    let objCategory = 0;
    let objName = '';
    let objInt1 = 0;
    let objInt2 = 0;
    let reservedBuffer = new Uint8Array(40);
    try {
        objType = readUint16();
        objCategory = readUint16();
        objName = readString();
        objInt1 = readInt32();
        objInt2 = readInt32();
        reservedBuffer = readBytes(40);
    } catch (err) {
        console.warn('[BSR] General info parse failed:', err?.message);
    }

    // Each section below uses an absolute offset from the header, so a failure
    // in one section cannot cascade into the next. Wrap each in try/catch so a
    // malformed/unknown variant (e.g. mob BSRs with fields we don't model) still
    // produces a usable partial parse instead of aborting the whole file.

    // ─── Collision ───
    let collision = null;
    if (header.collisionOffset > 0 && header.collisionOffset < arrayBuffer.byteLength) {
        try {
            offset = header.collisionOffset;
            const rootMesh = readString();
            const bbMin = readVec3();
            const bbMax = readVec3();
            const bbMin2 = readVec3();
            const bbMax2 = readVec3();
            const useMatrix = readUint32();
            let matrix = null;
            if (useMatrix !== 0) {
                matrix = [];
                for (let i = 0; i < 16; i++) matrix.push(readFloat());
            }
            collision = { rootMesh, bbMin, bbMax, bbMin2, bbMax2, useMatrix, matrix };
        } catch (err) {
            console.warn('[BSR] Collision parse failed:', err?.message);
        }
    }

    // ─── Materials ───
    const materials = [];
    if (header.materialOffset > 0 && header.materialOffset < arrayBuffer.byteLength) {
        try {
            offset = header.materialOffset;
            const cnt = readUint32();
            for (let i = 0; i < cnt; i++) {
                const index = readUint32();
                const path = readString();
                materials.push({ index, path });
            }
        } catch (err) {
            console.warn('[BSR] Materials parse failed:', err?.message);
        }
    }

    // ─── Meshes ───
    const meshes = [];
    if (header.meshOffset > 0 && header.meshOffset < arrayBuffer.byteLength) {
        try {
            offset = header.meshOffset;
            const cnt = readUint32();
            for (let i = 0; i < cnt; i++) {
                const path = readString();
                let int01 = null;
                if (flags.primMeshFlag & 1) int01 = readUint32();
                meshes.push({ path, int01 });
            }
        } catch (err) {
            console.warn('[BSR] Meshes parse failed:', err?.message);
        }
    }

    // ─── Animation ───
    let animation = { typeVersion: 0, typeUserDefine: 0, entries: [] };
    if (header.animationOffset > 0 && header.animationOffset < arrayBuffer.byteLength) {
        try {
            offset = header.animationOffset;
            animation.typeVersion = readUint32();
            animation.typeUserDefine = readUint32();
            const cnt = readInt32();
            for (let i = 0; i < cnt; i++) {
                animation.entries.push(readString());
            }
        } catch (err) {
            console.warn('[BSR] Animation parse failed:', err?.message);
        }
    }

    // ─── Skeleton ───
    let skeleton = { hasSkeleton: 0, path: '', attachmentBone: '' };
    if (header.skeletonOffset > 0 && header.skeletonOffset < arrayBuffer.byteLength) {
        try {
            offset = header.skeletonOffset;
            skeleton.hasSkeleton = readUint32();
            if (skeleton.hasSkeleton !== 0) {
                skeleton.path = readString();
                skeleton.attachmentBone = readString();
            }
        } catch (err) {
            console.warn('[BSR] Skeleton parse failed:', err?.message);
            skeleton = { hasSkeleton: 0, path: '', attachmentBone: '' };
        }
    }

    // ─── Mesh Groups ───
    const meshGroups = [];
    if (header.primMeshGroupOffset > 0 && header.primMeshGroupOffset < arrayBuffer.byteLength) {
        try {
            offset = header.primMeshGroupOffset;
            const cnt = readInt32();
            for (let i = 0; i < cnt; i++) {
                const name = readString();
                const meshCount = readInt32();
                const meshIndices = [];
                for (let j = 0; j < meshCount; j++) meshIndices.push(readInt32());
                meshGroups.push({ name, meshIndices });
            }
        } catch (err) {
            console.warn('[BSR] MeshGroups parse failed:', err?.message);
        }
    }

    // ─── Animation Groups ───
    const aniGroups = [];
    if (header.primAniGroupOffset > 0 && header.primAniGroupOffset < arrayBuffer.byteLength) {
        try {
            offset = header.primAniGroupOffset;
            const cnt = readInt32();
            for (let i = 0; i < cnt; i++) {
                const name = readString();
                const aniTypeDataCount = readInt32();
                const aniTypeData = [];
                for (let j = 0; j < aniTypeDataCount; j++) {
                    const type = readInt32();
                    const animIndex = readInt32();
                    const eventCount = readInt32();
                    const events = [];
                    for (let k = 0; k < eventCount; k++) {
                        events.push({ int1: readInt32(), int2: readInt32(), int3: readInt32() });
                    }
                    const walkPointCount = readInt32();
                    const walkLength = readFloat();
                    const walkPoints = [];
                    for (let k = 0; k < walkPointCount; k++) {
                        walkPoints.push({ x: readFloat(), y: readFloat() });
                    }
                    aniTypeData.push({ type, animIndex, events, walkLength, walkPoints });
                }
                aniGroups.push({ name, aniTypeData });
            }
        } catch (err) {
            console.warn('[BSR] AniGroups parse failed:', err?.message);
        }
    }

    // ─── ModPalette ───
    const modSets = { system: [], animation: [] };
    // Set when the palette could not be fully parsed: the section's original
    // bytes, written back verbatim by serializeBSR. Re-serializing the partial
    // `modSets` instead would silently drop every set after the failure
    // (particles, sounds, materials…) on the next save.
    let modPaletteRaw = null;
    let modPaletteError = null;
    if (header.modPaletteOffset > 0 && header.modPaletteOffset < arrayBuffer.byteLength) {
        offset = header.modPaletteOffset;
        try {
            for (let s = 0; s < 2; s++) {
                const target = s === 0 ? modSets.system : modSets.animation;
                const setCount = readInt32();
                for (let si = 0; si < setCount; si++) {
                    const setType = readInt32();
                    const animType = readInt32();
                    const setName = readString();
                    const dataCount = readInt32();
                    const modDataEntries = [];
                    for (let di = 0; di < dataCount; di++) {
                        const modType = readUint32();
                        // Base IModData fields
                        const base = {
                            float1: readFloat(),
                            uint1: readUint32(),
                            uint2: readUint32(),
                            bmtIndex: readInt32(),
                            uint4: readUint32(),
                            uint5: readUint32(),
                            byte1: readUint8(),
                            byte2: readUint8(),
                            byte3: readUint8(),
                            byte4: readUint8(),
                        };

                        let typeData = null;
                        if (modType === 0x00030000) {
                            // Particle
                            const particleCount = readInt32();
                            const particles = [];
                            for (let pi = 0; pi < particleCount; pi++) {
                                const isEnabled = readInt32();
                                const efpPath = readString();
                                const bone = readString();
                                const position = readVec3();
                                const birthTime = readUint32();
                                const b1 = readUint8(),
                                    b2 = readUint8(),
                                    b3 = readUint8(),
                                    b4 = readUint8();
                                let extraVec = null;
                                if (b4 === 1) extraVec = readVec3();
                                particles.push({
                                    isEnabled,
                                    efpPath,
                                    bone,
                                    position,
                                    birthTime,
                                    b1,
                                    b2,
                                    b3,
                                    b4,
                                    extraVec,
                                });
                            }
                            typeData = { particles };
                        } else if (modType === 0x00010000) {
                            // TexAni
                            const raw = readBytes(5 * 4 + 64);
                            typeData = { raw };
                        } else if (modType === 0x00010001 || modType === 0x00010002) {
                            // MultiTex
                            const u1 = readUint32();
                            const str = readString();
                            const u2 = readUint32();
                            typeData = { u1, str, u2 };
                        } else if (modType === 0x00040000) {
                            // EnvMap
                            const raw = readBytes(4 * 4);
                            typeData = { raw };
                        } else if (modType === 0x00040001) {
                            // BumpEnv
                            const floats = readBytes(6 * 4);
                            const texCount = readInt32();
                            const texEntries = [];
                            for (let ti = 0; ti < texCount; ti++) {
                                const flag = readUint8();
                                let path = '';
                                if (flag !== 0) path = readString();
                                texEntries.push({ flag, path });
                            }
                            typeData = { floats, texEntries };
                        } else if (modType === 0x00000000) {
                            // ModDataMtrl (C# ref: ModDataMtrl.cs)
                            const u6 = readUint32(),
                                u7 = readUint32(),
                                u8 = readUint32();
                            const gkCount = readInt32();
                            const gradientKeys = [];
                            for (let gi = 0; gi < gkCount; gi++) {
                                const time = readInt32();
                                const r = readFloat(),
                                    g = readFloat(),
                                    b = readFloat(),
                                    a = readFloat();
                                gradientKeys.push({ time, r, g, b, a });
                            }
                            // CurveKeys: CONDITIONAL on (u7 & 4) != 0
                            const curveKeys = [];
                            if ((u7 & 4) !== 0) {
                                const ckCount = readInt32();
                                for (let ci = 0; ci < ckCount; ci++) {
                                    curveKeys.push({ time: readFloat(), value: readFloat() });
                                }
                            }
                            const tail = readBytes(9 * 4); // 9 trailing uint32 (UnkUInt09-UnkUInt17)
                            typeData = { u6, u7, u8, gradientKeys, curveKeys, tail };
                        } else if (modType === 0x00050000) {
                            // Sound
                            const soundSetCount = readInt32();
                            let soundHeader = null;
                            const soundSets = [];
                            if (soundSetCount > 0) {
                                soundHeader = readBytes(11 * 4);
                                for (let si2 = 0; si2 < soundSetCount; si2++) {
                                    const name = readString();
                                    const trackCount = readInt32();
                                    const tracks = [];
                                    for (let ti = 0; ti < trackCount; ti++) {
                                        const hasTrack = readUint32();
                                        let track = null;
                                        if (hasTrack !== 0) {
                                            track = { str1: readString(), int1: readInt32(), str2: readString() };
                                        }
                                        tracks.push({ hasTrack, track });
                                    }
                                    soundSets.push({ name, tracks });
                                }
                            }
                            typeData = { soundSetCount, soundHeader, soundSets };
                        } else if (
                            modType === 0x00060000 ||
                            modType === 0x00060001 ||
                            modType === 0x00060002 ||
                            modType === 0x00070000
                        ) {
                            typeData = {};
                        } else {
                            throw new Error(`Unknown mod type 0x${modType.toString(16).padStart(8, '0')}`);
                        }

                        modDataEntries.push({ modType, base, typeData });
                    }
                    target.push({ setType, animType, setName, modDataEntries });
                }
            }
        } catch (err) {
            // The section ends at the next section that follows it, or EOF.
            const start = header.modPaletteOffset;
            let end = arrayBuffer.byteLength;
            for (const off of Object.values(header)) {
                if (off > start && off < end) end = off;
            }
            modPaletteRaw = new Uint8Array(arrayBuffer.slice(start, end));
            modPaletteError = err?.message || String(err);
            console.warn(`[BSR] ModPalette parse failed (${modPaletteError}) — kept raw, particles read-only`);
        }
    }

    return {
        signature: 'JMXVRES 0109',
        header,
        flags,
        objType,
        objCategory,
        objName,
        objInt1,
        objInt2,
        reservedBuffer,
        collision,
        materials,
        meshes,
        animation,
        skeleton,
        meshGroups,
        aniGroups,
        modSets,
        modPaletteRaw,
        modPaletteError,
    };
}

export function parseBSR(arrayBuffer) {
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
    if (!signature.startsWith('JMXVRES')) {
        throw new Error(`Invalid BSR signature: "${signature}"`);
    }
    offset = 12;

    // Header offsets
    const header = {
        materialOffset: readUint32(),
        meshOffset: readUint32(),
        skeletonOffset: readUint32(),
        animationOffset: readUint32(),
        primMeshGroupOffset: readUint32(),
        primAniGroupOffset: readUint32(),
        modPaletteOffset: readUint32(),
        collisionOffset: readUint32(),
        primMeshFlag: readUint32(),
        modDataFlag: readUint32(),
        int2: readUint32(),
        int3: readUint32(),
        int4: readUint32(),
    };

    // Read object info for name only
    const objType = readUint16();
    const objCategory = readUint16();
    const objName = readString();

    // Jump directly to mesh section using absolute offset from header
    // This avoids fragile sequential reading through collision/material sections
    offset = header.meshOffset;

    const meshCnt = readUint32();
    const meshPaths = [];
    for (let i = 0; i < meshCnt; i++) {
        const meshPath = readString();
        meshPaths.push(meshPath.replace(/\\/g, '/').toLowerCase());
        if (header.primMeshFlag & 1) {
            readUint32(); // meshUnkUInt0 (extra field after path)
        }
    }

    // Read material section
    offset = header.materialOffset;
    const matCnt = readUint32();
    const materialPaths = [];
    for (let i = 0; i < matCnt; i++) {
        readUint32(); // unknown (always 0)
        const matPath = readString();
        materialPaths.push(matPath.replace(/\\/g, '/').toLowerCase());
    }

    // ─── ModPalette: Particles + TexAni (at modPaletteOffset) ───
    const particles = [];
    const texAnis = []; // { bmtIndex, scrollU, scrollV }
    if (header.modPaletteOffset > 0 && header.modPaletteOffset < arrayBuffer.byteLength) {
        offset = header.modPaletteOffset;
        const readInt32MP = () => {
            const v = view.getInt32(offset, true);
            offset += 4;
            return v;
        };
        const readUint8MP = () => {
            const v = view.getUint8(offset);
            offset += 1;
            return v;
        };
        const readVec3MP = () => ({ x: readFloat(), y: readFloat(), z: readFloat() });

        // Read ModDataSets (SystemModSets + AniModSets)
        // Each set is parsed independently so a failure in one doesn't lose particles in another.
        // Particles/texAnis are staged into local buffers and only committed after a set parses
        // cleanly, so a mid-set parse failure can't leak garbage effects into the render output.
        for (let s = 0; s < 2; s++) {
            let setCount;
            try {
                setCount = readInt32MP();
            } catch {
                break;
            }
            for (let si = 0; si < setCount; si++) {
                const pendingParticles = [];
                const pendingTexAnis = [];
                try {
                    const setType = readInt32MP();
                    const animType = readInt32MP();
                    const setName = readString();
                    const dataCount = readInt32MP();
                    for (let di = 0; di < dataCount; di++) {
                        const modType = readUint32();
                        // IModData base: float + 5*uint32 + 4 bytes = 28 bytes
                        const baseFloat = readFloat();
                        readUint32();
                        readUint32();
                        const bmtIndex = readInt32MP();
                        readUint32();
                        readUint32();
                        readUint8MP();
                        readUint8MP();
                        readUint8MP();
                        readUint8MP();

                        if (modType === 0x00030000) {
                            // ModDataParticle
                            const particleCount = readInt32MP();
                            // Sanity check: if count is wildly out of range we're almost
                            // certainly reading garbage from a mis-parsed mod entry.
                            if (particleCount < 0 || particleCount > 64) {
                                throw new Error(`bogus particle count: ${particleCount}`);
                            }
                            for (let pi = 0; pi < particleCount; pi++) {
                                const isEnabled = readInt32MP() !== 0;
                                const efpPath = readString();
                                const boneRelative = readString();
                                const position = readVec3MP();
                                const birthTime = readUint32();
                                const unkByte1 = readUint8MP();
                                const isNocturne = readUint8MP();
                                const unkByte3 = readUint8MP();
                                const unkByte4 = readUint8MP();
                                let extraVec = null;
                                if (unkByte4 === 1) extraVec = readVec3MP();
                                // Sanity check: real particle attachments point at an .efp file.
                                const looksReal = efpPath
                                    && efpPath.length < 256
                                    && /\.efp$/i.test(efpPath);
                                if (isEnabled && looksReal) {
                                    pendingParticles.push({
                                        efpPath: efpPath.replace(/\\/g, '/'),
                                        bone: boneRelative,
                                        position,
                                        birthTime,
                                        isNocturne: isNocturne !== 0,
                                    });
                                } else if (efpPath && !looksReal) {
                                    throw new Error(`bogus particle efp: "${efpPath.slice(0, 32)}"`);
                                }
                            }
                        } else if (modType === 0x00010000) {
                            // ModDataTexAni: 5*uint32 + 4x4 matrix (UV scroll velocity)
                            offset += 5 * 4; // UnkUInt06-10
                            // Matrix row 2 = [scrollU, scrollV, ?, ?] (texture slide speed)
                            const matOff = offset;
                            offset += 64; // skip full matrix
                            const scrollU = view.getFloat32(matOff + 8 * 4, true); // matrix[2][0]
                            const scrollV = view.getFloat32(matOff + 9 * 4, true); // matrix[2][1]
                            if (scrollU !== 0 || scrollV !== 0) {
                                pendingTexAnis.push({ bmtIndex, scrollU, scrollV, speedScale: baseFloat });
                            }
                        } else if (modType === 0x00010001 || modType === 0x00010002) {
                            // ModDataMultiTex / ModDataMultiTexRev: uint32 + string + uint32
                            readUint32();
                            readString();
                            readUint32();
                        } else if (modType === 0x00040000) {
                            // ModDataEnvMap: 4*uint32
                            offset += 4 * 4;
                        } else if (modType === 0x00040001) {
                            // ModDataBumpEnv: inherits EnvMap(4*uint32) + 6 floats + count + (byte + optional string)
                            offset += 4 * 4; // EnvMap base: UnkUInt06-09
                            offset += 6 * 4; // 6 extra floats (UnkFloat02-07)
                            const texCount = readInt32MP();
                            for (let ti = 0; ti < texCount; ti++) {
                                if (readUint8MP() === 0) continue;
                                readString();
                            }
                        } else if (modType === 0x00000000) {
                            // ModDataMtrl (C# ref: ModDataMtrl.cs)
                            // 3*uint32 (UnkUInt06, UnkUInt07, UnkUInt08)
                            readUint32();
                            const mtrlFlags = readUint32(); // UnkUInt07 — bit 2 controls CurveKeys
                            readUint32();
                            // GradientKeys: count + (int32 Time + Color4 RGBA 4*float = 20 bytes) each
                            const gkCount = readInt32MP();
                            for (let gi = 0; gi < gkCount; gi++) offset += 4 + 16;
                            // CurveKeys: CONDITIONAL on (UnkUInt07 & 4) != 0
                            if ((mtrlFlags & 4) !== 0) {
                                const ckCount = readInt32MP();
                                for (let ci = 0; ci < ckCount; ci++) offset += 4 + 4;
                            }
                            // 9 trailing uint32 (UnkUInt09 through UnkUInt17)
                            offset += 9 * 4;
                        } else if (modType === 0x00050000) {
                            // ModDataSound
                            const soundSetCount = readInt32MP();
                            if (soundSetCount > 0) {
                                offset += 11 * 4;
                                for (let si2 = 0; si2 < soundSetCount; si2++) {
                                    readString();
                                    const trackCount = readInt32MP();
                                    for (let ti = 0; ti < trackCount; ti++) {
                                        const hasTrack = readUint32();
                                        if (hasTrack === 0) continue;
                                        readString();
                                        readInt32MP();
                                        readString();
                                    }
                                }
                            }
                        } else if (
                            modType === 0x00060000 ||
                            modType === 0x00060001 ||
                            modType === 0x00060002 ||
                            modType === 0x00070000
                        ) {
                            // DyVertex/DyJoint/DyLattice/ProgEquipPow — no extra data beyond base
                        } else {
                            // Unknown modType — can't safely continue this set.
                            // Commit whatever parsed cleanly up to this point, but
                            // we can't read any further data for this set.
                            break;
                        }
                    }
                    // Set parsed (fully or up to an unknown modType) — commit its effects
                    for (const p of pendingParticles) particles.push(p);
                    for (const ta of pendingTexAnis) texAnis.push(ta);
                } catch {
                    // This set failed mid-read — drop its staged effects and continue
                }
            }
        }
    }

    // ─── Bounding Box (at collisionOffset) ───
    let boundingBox = null;
    if (header.collisionOffset > 0 && header.collisionOffset < arrayBuffer.byteLength) {
        try {
            offset = header.collisionOffset;
            const rootMesh = readString();
            const bbMin = [readFloat(), readFloat(), readFloat()];
            const bbMax = [readFloat(), readFloat(), readFloat()];
            const width = Math.abs(bbMax[0] - bbMin[0]);
            const depth = Math.abs(bbMax[2] - bbMin[2]);
            boundingBox = { rootMesh, min: bbMin, max: bbMax, width, depth };
        } catch {
            // Offset invalid or data truncated — leave null
        }
    }

    return {
        signature,
        header,
        objName,
        objType,
        meshPaths,
        materialPaths,
        boundingBox,
        particles,
        texAnis,
    };
}
