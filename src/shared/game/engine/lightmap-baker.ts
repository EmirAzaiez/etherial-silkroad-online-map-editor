// @ts-nocheck
/**
 * Bake a .t-compatible lightmap (96×96 tile bytes + 512×512 RGBA) for one region.
 *
 * Occlusion sources:
 *   1. The region's own heightfield (cliffs/mountains self-shadowing).
 *   2. Optional world-space THREE.Object3D occluders (trees/buildings/props
 *      loaded via ObjectLoader — usually current region + 8 neighbors).
 *
 * For the object pass we use THREE.Raycaster: it does AABB prefilter per mesh
 * before ray-triangle intersection, which is fast enough for ~250k rays against
 * the typical object count in an SRO region.
 */
import * as THREE from 'three';
// Importing this module applies the three-mesh-bvh prototype patch (computeBoundsTree /
// acceleratedRaycast). Kept as an explicit import so the baker works even if loaded first.
import '@/shared/game/engine/bvh';
import { extractHeightmap } from '@/shared/game/parsers/mesh';
import { REGION_SIZE, CELL_SIZE } from './constants';
import { HIRES_LIGHTMAP_SIZE, TILE_LIGHTMAP_SIZE } from '@/shared/game/parsers/lightmap';

const DEFAULT_SUN_DIR = normalize3(0.4, 0.85, 0.3); // points TOWARD the sun
const SHADOW_AMBIENT = 0.55;
const MARCH_STEP = 10;
const MARCH_MAX_DIST = 800;
const RAY_EPSILON = 0.5;
const DEFAULT_BAKE_RESOLUTION = 256;

function normalize3(x, y, z) {
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
}

const ALPHA_THRESHOLD = 128;

function buildAlphaGrid(tex) {
    const img = tex?.image;
    if (!img) return null;
    // DataTexture: {data, width, height}
    if (img.data && ArrayBuffer.isView(img.data) && img.width && img.height) {
        return { data: img.data, w: img.width, h: img.height };
    }
    // HTMLImageElement / HTMLCanvasElement / ImageBitmap
    const w = img.width;
    const h = img.height;
    if (!w || !h) return null;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, w, h);
        return { data, w, h };
    } catch {
        return null;
    }
}

function sampleAlpha(grid, u, v) {
    let uu = u - Math.floor(u);
    let vv = v - Math.floor(v);
    const x = Math.min(grid.w - 1, Math.max(0, (uu * grid.w) | 0));
    const y = Math.min(grid.h - 1, Math.max(0, ((1 - vv) * grid.h) | 0));
    return grid.data[(y * grid.w + x) * 4 + 3];
}

function isHitOpaque(hit, alphaCache) {
    let mat = hit.object?.material;
    if (Array.isArray(mat)) mat = mat[hit.face?.materialIndex ?? 0];
    const tex = mat?.map;
    if (!tex || !hit.uv) return true; // no alpha info → assume opaque
    const grid = alphaCache.get(tex);
    if (!grid) return true;
    return sampleAlpha(grid, hit.uv.x, hit.uv.y) >= ALPHA_THRESHOLD;
}

/**
 * Flatten many world-space meshes into a single indexed BufferGeometry with
 * one BVH. This is MUCH faster for raycasting than iterating per-mesh BVHs —
 * instead of culling each of N meshes per ray, a single BVH prunes the whole
 * scene in O(log triangles).
 *
 * Per-triangle material index is stored in `userData.faceMatIdx` so alpha
 * testing can still look up the right texture.
 */
export function buildMergedOccluder(meshes, alphaCache = new Map()) {
    let totalTris = 0;
    for (const m of meshes) {
        const g = m?.geometry;
        if (!g?.attributes?.position) continue;
        totalTris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    }
    if (totalTris === 0) return null;

    const positions = new Float32Array(totalTris * 9);
    const uvs = new Float32Array(totalTris * 6);
    const faceMatIdx = new Int32Array(totalTris);
    const materials = [];
    const materialMap = new Map();

    const getMaterialIndex = (mat) => {
        if (!mat) return -1;
        let idx = materialMap.get(mat);
        if (idx === undefined) {
            idx = materials.length;
            materials.push(mat);
            materialMap.set(mat, idx);
            const tex = mat.map;
            if (tex && !alphaCache.has(tex)) alphaCache.set(tex, buildAlphaGrid(tex));
        }
        return idx;
    };

    const v = new THREE.Vector3();
    let tri = 0;

    for (const mesh of meshes) {
        const g = mesh?.geometry;
        if (!g?.attributes?.position) continue;
        mesh.updateWorldMatrix(true, false);
        const matrix = mesh.matrixWorld;
        const pos = g.attributes.position;
        const uv = g.attributes.uv;
        const index = g.index;

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const groups =
            g.groups && g.groups.length > 0
                ? g.groups
                : [{ start: 0, count: index ? index.count : pos.count, materialIndex: 0 }];

        for (const group of groups) {
            const matArrIdx = group.materialIndex ?? 0;
            const materialIdx = getMaterialIndex(mats[matArrIdx] || mats[0]);
            const start = group.start;
            const count = group.count;

            for (let t = 0; t < count; t += 3) {
                for (let k = 0; k < 3; k++) {
                    const vi = index ? index.getX(start + t + k) : start + t + k;
                    v.fromBufferAttribute(pos, vi).applyMatrix4(matrix);
                    const wi = tri * 9 + k * 3;
                    positions[wi] = v.x;
                    positions[wi + 1] = v.y;
                    positions[wi + 2] = v.z;
                    if (uv) {
                        uvs[tri * 6 + k * 2] = uv.getX(vi);
                        uvs[tri * 6 + k * 2 + 1] = uv.getY(vi);
                    }
                }
                faceMatIdx[tri] = materialIdx;
                tri++;
            }
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, tri * 9), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs.subarray(0, tri * 6), 2));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.computeBoundsTree();

    // DoubleSide so a single leaf-card quad casts shadow regardless of which
    // way it's facing the sun.
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.userData.faceMatIdx = faceMatIdx.subarray(0, tri);
    mesh.userData.materials = materials;
    mesh.userData.alphaCache = alphaCache;
    mesh.userData.triangleCount = tri;
    return mesh;
}

function isMergedHitOpaque(hit, merged) {
    const uv = hit.uv;
    if (!uv) return true;
    const matIdx = merged.userData.faceMatIdx[hit.faceIndex];
    if (matIdx < 0) return true;
    const mat = merged.userData.materials[matIdx];
    const tex = mat?.map;
    if (!tex) return true;
    const grid = merged.userData.alphaCache.get(tex);
    if (!grid) return true;
    return sampleAlpha(grid, uv.x, uv.y) >= ALPHA_THRESHOLD;
}

export function disposeMergedOccluder(merged) {
    if (!merged) return;
    merged.geometry?.disposeBoundsTree?.();
    merged.geometry?.dispose?.();
}

function sampleHeight(heights, size, x, z) {
    const fx = x / CELL_SIZE;
    const fz = z / CELL_SIZE;
    if (fx < 0 || fz < 0 || fx > size - 1 || fz > size - 1) return -Infinity;

    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = Math.min(x0 + 1, size - 1);
    const z1 = Math.min(z0 + 1, size - 1);
    const tx = fx - x0;
    const tz = fz - z0;

    const h00 = heights[z0 * size + x0];
    const h10 = heights[z0 * size + x1];
    const h01 = heights[z1 * size + x0];
    const h11 = heights[z1 * size + x1];

    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
}

function sampleNormal(heights, size, x, z) {
    const h = CELL_SIZE;
    const hL = sampleHeight(heights, size, x - h, z);
    const hR = sampleHeight(heights, size, x + h, z);
    const hD = sampleHeight(heights, size, x, z - h);
    const hU = sampleHeight(heights, size, x, z + h);
    const fx = Number.isFinite(hL) && Number.isFinite(hR) ? hL - hR : 0;
    const fz = Number.isFinite(hD) && Number.isFinite(hU) ? hD - hU : 0;
    return normalize3(fx, 2 * h, fz);
}

/** Returns true if a ray from (sx, sy, sz) toward sunDir is blocked by the heightfield. */
function isTerrainBlocked(heights, size, sx, sy, sz, sunDir) {
    const [dx, dy, dz] = sunDir;
    const xzSpeed = Math.hypot(dx, dz) || 1;
    const dt = MARCH_STEP / xzSpeed;
    const maxT = MARCH_MAX_DIST / xzSpeed;

    for (let t = dt; t < maxT; t += dt) {
        const x = sx + dx * t;
        const y = sy + dy * t;
        const z = sz + dz * t;
        const h = sampleHeight(heights, size, x, z);
        if (!Number.isFinite(h)) return false;
        if (h > y) return true;
    }
    return false;
}

/**
 * @param {object} meshData Parsed .m data (heightfield source).
 * @param {object} [options]
 * @param {[number,number,number]} [options.sunDir] Toward-the-sun direction (world-space).
 * @param {number} [options.ambient] Shadow floor in [0,1].
 * @param {{worldOffsetX: number, worldOffsetZ: number}} [options.worldOffset]
 *     Region's world origin. Required when `occluders` is provided.
 * @param {THREE.Object3D[]} [options.occluders] World-space meshes to test for shadow occlusion.
 * @returns {{ lightmap96: Uint8Array, hiResRGBA: Uint8Array, hiResWidth: number, hiResHeight: number }}
 */
export function bakeLightmap(meshData, options = {}) {
    const { heights, size } = extractHeightmap(meshData);
    const sunDir = options.sunDir ? normalize3(...options.sunDir) : DEFAULT_SUN_DIR;
    const ambient = options.ambient ?? SHADOW_AMBIENT;
    const mergedOccluder = options.mergedOccluder || null;
    const occluders = mergedOccluder ? null : options.occluders || null;
    const worldOffset = options.worldOffset || null;
    const bakeRes = options.bakeResolution ?? DEFAULT_BAKE_RESOLUTION;
    const alphaCache = options.alphaCache || mergedOccluder?.userData?.alphaCache || new Map();

    let raycaster = null;
    if (mergedOccluder && worldOffset) {
        raycaster = new THREE.Raycaster();
        raycaster.far = MARCH_MAX_DIST;
    } else if (occluders && occluders.length > 0 && worldOffset) {
        // Legacy path: iterate per-mesh BVHs. Much slower than mergedOccluder
        // but kept for callers that don't pre-merge.
        raycaster = new THREE.Raycaster();
        raycaster.far = MARCH_MAX_DIST;
        for (const mesh of occluders) {
            if (mesh?.geometry) {
                if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
                if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
                if (!mesh.geometry.boundsTree) {
                    try { mesh.geometry.computeBoundsTree(); } catch {}
                }
            }
            const mats = Array.isArray(mesh?.material) ? mesh.material : [mesh?.material];
            for (const m of mats) {
                const tex = m?.map;
                if (!tex || alphaCache.has(tex)) continue;
                alphaCache.set(tex, buildAlphaGrid(tex));
            }
        }
    }

    const origin = new THREE.Vector3();
    // sunDir is expressed in WORLD space (what the user sees). The object
    // raycast runs in world space, so use sunDir directly.
    const dir = new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]);
    // Terrain heightfield and normals live in SRO-native local coords. World X
    // is the negation of native X because of `geometry.scale(-1, 1, 1)` applied
    // to the terrain geometry. Mirror sunDir.x so terrain-self-shadowing aligns
    // with object shadows on screen.
    const sunDirNative = [-sunDir[0], sunDir[1], sunDir[2]];

    // Bake at configurable resolution — 256 is a good default, 4× fewer rays
    // than 512 with minimal visual impact (SRO's original .t files look baked
    // at similar resolution).
    const bk = bakeRes;
    const bakeGrid = new Uint8Array(bk * bk);
    const texelToWorld = REGION_SIZE / bk;

    const lightScale = 1.0 - ambient;
    const wox = worldOffset?.worldOffsetX ?? 0;
    const woz = worldOffset?.worldOffsetZ ?? 0;

    for (let tz = 0; tz < bk; tz++) {
        for (let tx = 0; tx < bk; tx++) {
            const wx = (tx + 0.5) * texelToWorld;
            const wz = (tz + 0.5) * texelToWorld;

            const hSurf = sampleHeight(heights, size, wx, wz);
            const originY = hSurf + RAY_EPSILON;

            const normal = sampleNormal(heights, size, wx, wz);
            // Normal is in SRO-native space → use mirrored sunDir for nDotL.
            const nDotL = Math.max(
                0,
                normal[0] * sunDirNative[0] + normal[1] * sunDirNative[1] + normal[2] * sunDirNative[2],
            );

            let occluded = 0;
            if (nDotL > 0) {
                if (isTerrainBlocked(heights, size, wx, originY, wz, sunDirNative)) {
                    occluded = 1;
                } else if (raycaster) {
                    const worldX = wox + REGION_SIZE / 2 - wx;
                    const worldZ = woz - REGION_SIZE / 2 + wz;
                    origin.set(worldX, originY, worldZ);
                    raycaster.set(origin, dir);
                    if (mergedOccluder) {
                        const hits = raycaster.intersectObject(mergedOccluder, false);
                        for (let i = 0; i < hits.length; i++) {
                            if (isMergedHitOpaque(hits[i], mergedOccluder)) { occluded = 1; break; }
                        }
                    } else {
                        const hits = raycaster.intersectObjects(occluders, true);
                        for (let i = 0; i < hits.length; i++) {
                            if (isHitOpaque(hits[i], alphaCache)) { occluded = 1; break; }
                        }
                    }
                }
            } else {
                occluded = 1;
            }

            const lit = occluded ? 0 : nDotL;
            const value = ambient + lightScale * lit;
            bakeGrid[tz * bk + tx] = Math.max(0, Math.min(255, Math.round(value * 255)));
        }
    }

    // Upsample bakeGrid → 512×512 RGBA via bilinear for DXT1 storage.
    const hi = HIRES_LIGHTMAP_SIZE;
    const rgba = new Uint8Array(hi * hi * 4);
    for (let y = 0; y < hi; y++) {
        const fy = (y + 0.5) * (bk / hi) - 0.5;
        const y0 = Math.max(0, Math.floor(fy));
        const y1 = Math.min(bk - 1, y0 + 1);
        const ty = fy - y0;
        for (let x = 0; x < hi; x++) {
            const fx = (x + 0.5) * (bk / hi) - 0.5;
            const x0 = Math.max(0, Math.floor(fx));
            const x1 = Math.min(bk - 1, x0 + 1);
            const tx = fx - x0;
            const v00 = bakeGrid[y0 * bk + x0];
            const v10 = bakeGrid[y0 * bk + x1];
            const v01 = bakeGrid[y1 * bk + x0];
            const v11 = bakeGrid[y1 * bk + x1];
            const v = ((v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty) | 0;
            const di = (y * hi + x) * 4;
            rgba[di] = v;
            rgba[di + 1] = v;
            rgba[di + 2] = v;
            rgba[di + 3] = 255;
        }
    }

    // Downsample bakeGrid → 96×96 tile lightmap via box average.
    const lo = TILE_LIGHTMAP_SIZE;
    const lightmap96 = new Uint8Array(lo * lo);
    for (let tz = 0; tz < lo; tz++) {
        for (let tx = 0; tx < lo; tx++) {
            const x0 = Math.floor((tx * bk) / lo);
            const x1 = Math.floor(((tx + 1) * bk) / lo);
            const z0 = Math.floor((tz * bk) / lo);
            const z1 = Math.floor(((tz + 1) * bk) / lo);
            let sum = 0;
            let count = 0;
            for (let zz = z0; zz < z1; zz++) {
                for (let xx = x0; xx < x1; xx++) {
                    sum += bakeGrid[zz * bk + xx];
                    count++;
                }
            }
            lightmap96[tz * lo + tx] = count > 0 ? Math.round(sum / count) : 0xff;
        }
    }

    return { lightmap96, hiResRGBA: rgba, hiResWidth: hi, hiResHeight: hi };
}

/**
 * Collect all THREE.Meshes from the given region + its 8 neighbors that are
 * currently loaded in ObjectLoader. Pass the returned array to bakeLightmap's
 * `occluders` option.
 *
 * Note: we still include the CURRENT region's own objects because we want the
 * user's newly-added objects to cast shadows on the terrain immediately after
 * a save → reload cycle.
 */
export function gatherOccludersAround(objectLoader, regionX, regionY) {
    const meshes = [];
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            const group = objectLoader.regionObjects?.get(`${regionX + dx},${regionY + dy}`);
            if (!group) continue;
            group.traverse((child) => {
                if (child.isMesh) meshes.push(child);
            });
        }
    }
    return meshes;
}
