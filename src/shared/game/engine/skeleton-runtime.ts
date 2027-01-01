// @ts-nocheck
/**
 * Skeleton / animation runtime for Silkroad BSR characters.
 *
 * Given a parsed BSR (with skeleton path + animation entries), this module:
 *   - loads the .bsk skeleton file and builds a THREE.Skeleton
 *   - loads .ban animation files and builds THREE.AnimationClips
 *   - loads .bms meshes with skin data and builds THREE.SkinnedMesh objects
 *
 * Used by ObjectPreview for read-only animation preview in the Resource Editor.
 */

import * as THREE from 'three';
import { readBinary } from './fs';
import { parseBSK } from '@/shared/game/parsers/bsk';
import { parseBAN } from '@/shared/game/parsers/ban';
import { parseBMSFull } from '@/shared/game/parsers/bms';
import { parseBMT } from '@/shared/game/parsers/bmt';
import { parseDDJ } from '@/shared/game/parsers/ddj';

/**
 * Normalize a path string for data-index lookup (forward slashes, lowercase).
 */
function normPath(p) {
    return (p || '').replace(/\\/g, '/').toLowerCase();
}

/**
 * Look up a file via the ObjectLoader's data index and read its bytes.
 * Returns null if the file isn't in the index.
 */
async function readFromIndex(path, objectLoader) {
    const absPath = objectLoader.dataIndex?.get(normPath(path));
    if (!absPath) return null;
    try {
        return await readBinary(absPath);
    } catch (err) {
        console.warn(`[SkeletonRuntime] readFile failed: ${path}`, err?.message);
        return null;
    }
}

/**
 * Build a THREE.Skeleton from parsed BSK data.
 *
 * Returns:
 *   bones       — Array of THREE.Bone in BSK order (same indices)
 *   rootBones   — Bones with no parent, to be added to the scene graph
 *   nameToIndex — Map<boneName, index>
 *   nameToBone  — Map<boneName, THREE.Bone>
 *   skeleton    — THREE.Skeleton with bone inverses from rotationToLocal/translationToLocal
 */
export function buildSkeleton(bskData) {
    const bones = [];
    const nameToBone = new Map();
    const nameToIndex = new Map();
    const rootBones = [];

    // 1) Create bones with local transforms (relative to parent)
    for (let i = 0; i < bskData.bones.length; i++) {
        const b = bskData.bones[i];
        const bone = new THREE.Bone();
        bone.name = b.name;
        bone.position.set(b.translationToParent.x, b.translationToParent.y, b.translationToParent.z);
        bone.quaternion.set(
            b.rotationToParent.x,
            b.rotationToParent.y,
            b.rotationToParent.z,
            b.rotationToParent.w,
        );
        bones.push(bone);
        nameToBone.set(b.name, bone);
        nameToIndex.set(b.name, i);
    }

    // 2) Link parent → child by name
    for (let i = 0; i < bskData.bones.length; i++) {
        const b = bskData.bones[i];
        const bone = bones[i];
        if (b.parentName && nameToBone.has(b.parentName)) {
            nameToBone.get(b.parentName).add(bone);
        } else {
            rootBones.push(bone);
        }
    }

    // 3) Create the skeleton WITHOUT bone inverses — the caller must compute
    //    them from the bones' final bind-pose matrixWorld via
    //    `skeleton.calculateInverses()` AFTER the bones have been added to
    //    their final parent (otherwise the inverses won't match the actual
    //    matrixWorld three.js sees at render time, and the skinning shader
    //    will render the mesh at a double-transformed scale).
    const skeleton = new THREE.Skeleton(bones);

    return { bones, rootBones, nameToBone, nameToIndex, skeleton };
}

/**
 * Parse BMS skin buffer (6 bytes / vertex) into skinIndex + skinWeight attributes.
 *
 * Format (per vertex, 6 bytes):
 *   u8  boneIndex0       — into local BMS bones[] list (0xff = no influence)
 *   u8  boneIndex1       — into local BMS bones[] list (0xff = no influence)
 *   u16 weight0 (LE)     — 0..0xFFFF → 0..1
 *   u16 weight1 (LE)     — 0..0xFFFF → 0..1
 *
 * `localBoneNames`  — the BMS file's own bones[] list
 * `nameToGlobalIdx` — maps a bone name to its index in the global THREE.Skeleton
 *
 * If a local bone name isn't found in the skeleton, it is mapped to 0 with 0 weight
 * to keep the vertex unskinned rather than crashing.
 */
export function bmsSkinToAttributes(skinBytes, vertexCount, localBoneNames, nameToGlobalIdx) {
    const skinIndex = new Uint16Array(vertexCount * 4);
    const skinWeight = new Float32Array(vertexCount * 4);

    const localToGlobal = new Uint16Array(localBoneNames.length);
    const localValid = new Uint8Array(localBoneNames.length);
    for (let i = 0; i < localBoneNames.length; i++) {
        const gi = nameToGlobalIdx.get(localBoneNames[i]);
        if (gi !== undefined) {
            localToGlobal[i] = gi;
            localValid[i] = 1;
        } else {
            localToGlobal[i] = 0;
            localValid[i] = 0;
        }
    }

    const view = new DataView(skinBytes.buffer, skinBytes.byteOffset, skinBytes.byteLength);

    for (let v = 0; v < vertexCount; v++) {
        const off = v * 6;
        const b0 = view.getUint8(off + 0);
        const b1 = view.getUint8(off + 1);
        const w0 = view.getUint16(off + 2, true);
        const w1 = view.getUint16(off + 4, true);

        let i0 = 0;
        let i1 = 0;
        let f0 = 0;
        let f1 = 0;

        // NOTE: SRO pairs b0 with w1 and b1 with w0 (weights are stored in
        // reverse-bone order). With the naive b0↔w0 pairing some vertices
        // end up 99% bound to a far-off finger/toe bone (with the proper
        // upper-arm bone at 1%), producing stretched-triangle artifacts
        // during animation. Tested on bonelord_stand01 where v317 of mesh1
        // was reading as 99% Finger11 / 1% Forearm — swapping yields the
        // expected 99% Forearm / 1% Finger11 and the spike disappears.
        if (b0 !== 0xff && b0 < localBoneNames.length && localValid[b0]) {
            i0 = localToGlobal[b0];
            f0 = w1 / 65535;
        }
        if (b1 !== 0xff && b1 < localBoneNames.length && localValid[b1]) {
            i1 = localToGlobal[b1];
            f1 = w0 / 65535;
        }

        // Normalize weights; fall back to full influence on bone0 if both are 0
        const sum = f0 + f1;
        if (sum > 0.00001) {
            f0 /= sum;
            f1 /= sum;
        } else {
            f0 = 1;
            f1 = 0;
        }

        skinIndex[v * 4 + 0] = i0;
        skinIndex[v * 4 + 1] = i1;
        skinIndex[v * 4 + 2] = 0;
        skinIndex[v * 4 + 3] = 0;

        skinWeight[v * 4 + 0] = f0;
        skinWeight[v * 4 + 1] = f1;
        skinWeight[v * 4 + 2] = 0;
        skinWeight[v * 4 + 3] = 0;
    }

    return { skinIndex, skinWeight };
}

/**
 * Build a THREE.BufferGeometry from parsed BMS (full) + skin attributes.
 * Applies the same display transforms as the standard mesh loader:
 *   - flip V (SR uses top-down V, Three.js uses bottom-up)
 *   - swap face winding v1 ↔ v2 (SR is CW / left-handed)
 */
function buildSkinnedGeometry(bmsFull, nameToGlobalIdx) {
    const geo = new THREE.BufferGeometry();

    // Positions / normals — copy as-is
    geo.setAttribute('position', new THREE.Float32BufferAttribute(bmsFull.positions.slice(), 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(bmsFull.normals.slice(), 3));

    // UVs — flip V for Three.js
    const uvs = new Float32Array(bmsFull.vertexCount * 2);
    for (let i = 0; i < bmsFull.vertexCount; i++) {
        uvs[i * 2 + 0] = bmsFull.uvs[i * 2 + 0];
        uvs[i * 2 + 1] = 1 - bmsFull.uvs[i * 2 + 1];
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

    // Faces — swap winding
    const indices = new Uint16Array(bmsFull.faceCount * 3);
    for (let i = 0; i < bmsFull.faceCount; i++) {
        indices[i * 3 + 0] = bmsFull.indices[i * 3 + 0];
        indices[i * 3 + 1] = bmsFull.indices[i * 3 + 2];
        indices[i * 3 + 2] = bmsFull.indices[i * 3 + 1];
    }
    geo.setIndex(new THREE.BufferAttribute(indices, 1));

    // Skin — map local BMS bone list → global skeleton indices
    const { skinIndex, skinWeight } = bmsSkinToAttributes(
        bmsFull.skinBytes,
        bmsFull.vertexCount,
        bmsFull.bones,
        nameToGlobalIdx,
    );
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));

    return geo;
}

/**
 * Build a THREE.AnimationClip from parsed BAN data.
 * Tracks target bones by name (via `.bones[name]`), which works with THREE.SkinnedMesh.
 */
export function buildAnimationClip(banData) {
    const tracks = [];
    const times = new Float32Array(banData.keyframeTimes.length);
    for (let i = 0; i < banData.keyframeTimes.length; i++) {
        times[i] = banData.keyframeTimes[i] / 1000; // ms → s
    }

    for (const animBone of banData.animatedBones) {
        // Each animated bone has its own keyframeCount — if it matches the
        // global keyframeTimes length, we use the global times; otherwise we
        // sample uniformly across the duration.
        let trackTimes;
        if (animBone.keyframeCount === banData.keyframeTimes.length) {
            trackTimes = times;
        } else {
            trackTimes = new Float32Array(animBone.keyframeCount);
            const durS = banData.duration / 1000;
            for (let i = 0; i < animBone.keyframeCount; i++) {
                trackTimes[i] =
                    animBone.keyframeCount > 1 ? (i * durS) / (animBone.keyframeCount - 1) : 0;
            }
        }

        const quatTrack = new THREE.QuaternionKeyframeTrack(
            `.bones[${animBone.boneName}].quaternion`,
            trackTimes.slice(),
            animBone.rotations.slice(),
        );
        const posTrack = new THREE.VectorKeyframeTrack(
            `.bones[${animBone.boneName}].position`,
            trackTimes.slice(),
            animBone.translations.slice(),
        );
        tracks.push(quatTrack);
        tracks.push(posTrack);
    }

    const durationS = Math.max(banData.duration / 1000, 0.001);
    const clip = new THREE.AnimationClip(banData.name || 'clip', durationS, tracks);
    clip.userData = { isCyclic: banData.isCyclic, fps: banData.fps };
    return clip;
}

/**
 * Resolve a DDJ texture path for a given material name, using BSR materialPaths.
 * Uses the ObjectLoader's BMT cache so we don't re-parse materials the static
 * preview already loaded.
 */
async function buildMaterialMapFromBSR(bsrData, objectLoader) {
    // parseBSRFull stores BMT paths raw (may contain backslashes / mixed case),
    // while the ObjectLoader's data index is keyed by lowercase/forward-slash
    // paths. Normalize before handing them off, otherwise mob BMTs fail to
    // load and every mesh falls back to the untextured material.
    const paths = (bsrData.materials || [])
        .map((m) => normPath(m.path))
        .filter(Boolean);
    return objectLoader._buildMaterialMap(paths);
}

/**
 * Load everything needed to display a skinned BSR:
 *   - skeleton (from bsrData.skeleton.path)
 *   - skinned meshes (one per bsrData.meshes[] entry)
 *   - placeholder for animations (loaded lazily via loadAnimation)
 *
 * Returns { skeleton, bones, nameToIndex, meshes, skinnedMeshes }.
 * Meshes share materials via the objectLoader's existing material cache.
 */
export async function loadSkinnedBSR(bsrData, objectLoader) {
    if (!bsrData?.skeleton?.hasSkeleton || !bsrData.skeleton.path) {
        return null;
    }

    // 1) Skeleton
    const bskBuf = await readFromIndex(bsrData.skeleton.path, objectLoader);
    if (!bskBuf) {
        console.warn(`[SkeletonRuntime] BSK not in index: ${bsrData.skeleton.path}`);
        return null;
    }
    let bskData;
    try {
        bskData = parseBSK(bskBuf);
    } catch (err) {
        console.warn(`[SkeletonRuntime] BSK parse error`, err?.message);
        return null;
    }
    const skel = buildSkeleton(bskData);

    // 2) Material map for this BSR
    const matMap = await buildMaterialMapFromBSR(bsrData, objectLoader);

    // 3) Skinned meshes
    const skinnedMeshes = [];
    for (const entry of bsrData.meshes || []) {
        if (!entry.path) continue;
        const bmsPath = normPath(entry.path);
        const bmsBuf = await readFromIndex(bmsPath, objectLoader);
        if (!bmsBuf) {
            console.warn(`[SkeletonRuntime] BMS not in index: ${bmsPath}`);
            continue;
        }
        let bms;
        try {
            bms = parseBMSFull(bmsBuf);
        } catch (err) {
            console.warn(`[SkeletonRuntime] BMS parse error: ${bmsPath}`, err?.message);
            continue;
        }
        if (!bms.vertexCount || !bms.faceCount) continue;

        const geo = buildSkinnedGeometry(bms, skel.nameToIndex);

        // Pick a material: lookup DDJ path from the BMS material name, then use the
        // objectLoader's existing texture cache to get (or create) a Lambert material.
        const ddjPath = matMap.get((bms.material || '').toLowerCase()) || null;
        let material = objectLoader.fallbackMaterial;
        if (ddjPath) {
            await objectLoader._getMaterial(ddjPath);
            const cached = objectLoader._materialCache.get(ddjPath);
            if (cached && cached !== objectLoader.fallbackMaterial) material = cached;
        }
        // SkinnedMesh needs `skinning` support — Lambert works as long as the geometry
        // has skinIndex/skinWeight and the mesh is a SkinnedMesh.

        const skinned = new THREE.SkinnedMesh(geo, material);
        skinned.frustumCulled = false;
        // The caller is responsible for (a) adding the root bones to the scene graph
        // exactly once and (b) calling `skinned.bind(skeleton)` after the bone
        // hierarchy is in place.
        skinnedMeshes.push(skinned);
    }

    return {
        bskData,
        skeleton: skel.skeleton,
        bones: skel.bones,
        rootBones: skel.rootBones,
        nameToIndex: skel.nameToIndex,
        nameToBone: skel.nameToBone,
        skinnedMeshes,
    };
}

/**
 * Load a single animation by path and return a THREE.AnimationClip.
 */
export async function loadAnimationClip(banPath, objectLoader) {
    const buf = await readFromIndex(banPath, objectLoader);
    if (!buf) {
        console.warn(`[SkeletonRuntime] BAN not in index: ${banPath}`);
        return null;
    }
    try {
        const banData = parseBAN(buf);
        return buildAnimationClip(banData);
    } catch (err) {
        console.warn(`[SkeletonRuntime] BAN parse error: ${banPath}`, err?.message);
        return null;
    }
}
