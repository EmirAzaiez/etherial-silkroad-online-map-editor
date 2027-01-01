// @ts-nocheck
import * as THREE from 'three';
import { readBinary, joinPath, fileExists } from './fs';
import { parseObjectInfo } from '@/shared/game/parsers/objectinfo';
import {
    parseO2,
    getUniqueObjects,
    addMother,
    updateMother,
    removeMother,
    markForeignRefsStale,
    createEmptyO2Data,
    regionXFromID,
    regionYFromID,
    regionKeyFromID,
    // V1 backward-compat shims (still re-exported by o2.ts during transition):
    updateO2Object,
    deleteO2Object,
    addO2Object,
} from '@/shared/game/parsers/o2';
import { parseBSR } from '@/shared/game/parsers/bsr';
import { parseCPD } from '@/shared/game/parsers/cpd';
import { parseBMS, parseBMSNavMesh } from '@/shared/game/parsers/bms';
import { parseBMT } from '@/shared/game/parsers/bmt';
import { parseDDJ } from '@/shared/game/parsers/ddj';
import { parseEFP, collectEFPResources } from '@/shared/game/parsers/efp';
import { createEmittersFromEFP, particleManager, extractEFPLayers } from './particles';
import { invalidateObjectCache } from './object-cache';

const REGION_SIZE = 1920;

function objectIdentityKey(regionID, uid, objID) {
    return `${regionID}_${uid}_${objID}`;
}

/**
 * Fold a yaw that Three left as the equivalent (±π, π - θ, ±π) Euler back
 * into (0, θ, 0).
 *
 * The rotate gizmo writes the quaternion, and so does decomposing an
 * instance matrix; reading a Y rotation past ±90° back from a quaternion
 * flips X and Z to π. Only `rotation.y` goes into the .o2, so such an object
 * was saved facing π - θ.
 */

/** Assets whose .o2 copy stock vSRO marks with the client skip bit (+0x1B), see isStruct. */
export function isServerSpawnedStructure(path) {
    return /\/(artifact\/guild\/(headq|defensive|guard tower|barricade|fort_stone)\/|bldg\/guild\/[^/]+\/big_gate_|dun\/property\/togui\/togui_door)/.test(String(path || '').toLowerCase().replace(/\\/g, '/'));
}

export function normalizeObjectYaw(obj) {
    const r = obj.rotation;
    if (Math.abs(Math.abs(r.x) - Math.PI) > 1e-4 || Math.abs(Math.abs(r.z) - Math.PI) > 1e-4) return;
    const yaw = Math.PI - r.y;
    r.set(0, Math.atan2(Math.sin(yaw), Math.cos(yaw)), 0);
}

// ─── UV Animation (TextureSlide) Manager ───
// Tracks materials with animated UV offsets (waterfalls, flowing water, etc.).
// Keyed by material so re-registering a cached/shared material on region reload
// overwrites its entry instead of appending a duplicate — duplicates would both
// leak (the collection grew unbounded across load/unload cycles) and double the
// scroll speed for every extra copy.
const _uvAnimEntries = new Map(); // material → { scrollU, scrollV, speedScale }

export function registerUVAnimation(material, scrollU, scrollV, speedScale) {
    _uvAnimEntries.set(material, { scrollU, scrollV, speedScale: speedScale ?? 1 });
}

export function updateUVAnimations(delta) {
    for (const [material, entry] of _uvAnimEntries) {
        if (!material.map) continue;
        const speed = entry.speedScale;
        material.map.offset.x += entry.scrollU * speed * delta;
        // D3D9 V is flipped vs Three.js (D3D9: V=0 top, Three.js: V=0 bottom)
        material.map.offset.y -= entry.scrollV * speed * delta;
    }
}

// Reusable temp objects for instanced mesh matrix building
const _tempVec = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

/**
 * Handles loading and caching 3D objects for the map editor.
 * Flow: .o2 → object.ifo → BSR/CPD → BMS → Three.js geometry
 *       BSR → BMT → DDJ → Three.js texture
 *
 * Uses a pre-built FileSystemIndex for case-insensitive file resolution.
 */
export class ObjectLoader {
    constructor(scene) {
        this.scene = scene;
        this.objectInfoMap = null;
        this.mapDirPath = null;
        this.dataIndex = null; // FileSystemIndex for Data/

        // Caches
        this.objectCache = new Map(); // objID → [{ geometry, ddjPath }]
        this.failedObjects = new Set();
        this._loadingPromises = new Map();

        // Material/texture caches (shared across all objects)
        this._bmtCache = new Map(); // bmtPath → parsed BMT data
        this._materialCache = new Map(); // ddjPath → THREE.Material
        this._textureCache = new Map(); // ddjPath → THREE.Texture

        // Particle effect cache: objID → [{ efpData, texturePaths, meshPaths, attachPos }]
        this._particleCache = new Map();
        // EFP file cache: efpPath → parsed EFP data (full)
        this._efpCache = new Map();
        // Particle mesh cache: meshPath → THREE.BufferGeometry
        this._particleMeshCache = new Map();

        // Collision info cache: objID → { hasCollision, boundingBox, bsrFilename }
        this._collisionInfoCache = new Map();

        // NavMesh cache: objID → { outlineEdges, vertices } | null
        this._navMeshCache = new Map();

        // Track placed objects per region
        this.regionObjects = new Map();

        // Raw O2 data per region for saving (key: "x,y" → parsed O2 data with entries)
        this.regionO2Data = new Map();
        // Optional (key, o2Data) hook fired whenever an entry is evicted — see
        // _evictO2Data. The region loader uses it to keep unsaved edits alive.
        this.onO2Evicted = null;
        // Optional key → o2Data hook: hands back a region's unsaved o2Data the
        // region loader parked on eviction, so a force-load never swaps it for
        // the older file on disk.
        this.reclaimPreservedO2 = null;
        this._pendingO2Purges = new Set();
        this._ghostAuditQueue = new Map();
        // In-flight .o2 reads by region key, so concurrent loads share one.
        this._o2LoadJobs = new Map();
        // Highest uid handed out or freed this session, per fileRegionID.
        this._uidHighWater = new Map();

        // Global render ownership: "regionID_uid_objID" → regionKey currently rendering it.
        // Lets a region's copy render an object whose home is unloaded, without
        // duplicating when the home is also loaded. First-to-load wins; on unload
        // we try to hand the object off to another loaded region that has a copy.
        this.objectOwnership = new Map();

        // Fallback material for objects without textures
        this.fallbackMaterial = new THREE.MeshLambertMaterial({
            color: 0xbb8844,
            side: THREE.DoubleSide,
        });
    }

    /**
     * Initialize with directory path, file index, and load object.ifo
     */
    async init(mapDirPath, dataIndex) {
        this.mapDirPath = mapDirPath;
        this.dataIndex = dataIndex;

        // Load object.ifo
        const ifoPath = joinPath(mapDirPath, 'object.ifo');
        const ifoBuffer = await readBinary(ifoPath);
        this.objectInfoMap = parseObjectInfo(ifoBuffer);
    }

    /**
     * Read a file from the Data index by its lowercase path.
     */
    async _readFile(path) {
        const absPath = this.dataIndex.get(path);
        if (!absPath) return null;
        return readBinary(absPath);
    }

    // ─── BMT / Texture Loading ───

    /**
     * Load and parse a BMT material file (cached).
     */
    async _loadBMT(bmtPath) {
        if (this._bmtCache.has(bmtPath)) return this._bmtCache.get(bmtPath);

        const buffer = await this._readFile(bmtPath);
        if (!buffer) {
            this._bmtCache.set(bmtPath, null);
            return null;
        }

        try {
            const bmtData = parseBMT(buffer);
            this._bmtCache.set(bmtPath, bmtData);
            return bmtData;
        } catch (err) {
            console.warn(`[BMT] Parse error: ${bmtPath}`, err.message);
            this._bmtCache.set(bmtPath, null);
            return null;
        }
    }

    /**
     * Load a DDJ texture and create a Three.js texture (cached).
     */
    async _loadObjectTexture(ddjPath) {
        if (this._textureCache.has(ddjPath)) return this._textureCache.get(ddjPath);

        const buffer = await this._readFile(ddjPath);
        if (!buffer) {
            this._textureCache.set(ddjPath, null);
            return null;
        }

        try {
            const { width, height, rgba } = parseDDJ(buffer);

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            const imageData = new ImageData(
                new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength),
                width,
                height,
            );
            ctx.putImageData(imageData, 0, 0);

            const texture = new THREE.CanvasTexture(canvas);
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            texture.magFilter = THREE.LinearFilter;
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.RepeatWrapping;

            this._textureCache.set(ddjPath, texture);
            return texture;
        } catch (err) {
            console.warn(`[DDJ] Failed to decode ${ddjPath}:`, err.message);
            this._textureCache.set(ddjPath, null);
            return null;
        }
    }

    /**
     * Get or create a Three.js material for a given DDJ texture path.
     */
    async _getMaterial(ddjPath) {
        if (!ddjPath) return this.fallbackMaterial;
        if (this._materialCache.has(ddjPath)) return this._materialCache.get(ddjPath);

        const texture = await this._loadObjectTexture(ddjPath);
        if (!texture) {
            this._materialCache.set(ddjPath, this.fallbackMaterial);
            return this.fallbackMaterial;
        }

        const material = new THREE.MeshLambertMaterial({
            map: texture,
            side: THREE.DoubleSide,
            transparent: true,
            alphaTest: 0.1,
        });

        this._materialCache.set(ddjPath, material);
        return material;
    }

    _normalizeParticlePath(efpPath) {
        return (efpPath || '').replace(/\\/g, '/').replace(/^particles\//i, '').toLowerCase();
    }

    /**
     * Load and parse an EFP particle effect file (cached).
     * Returns extracted parameters or null.
     */
    async _loadEFP(efpPath) {
        const key = this._normalizeParticlePath(efpPath);
        if (this._efpCache.has(key)) return this._efpCache.get(key);

        // EFP paths are relative to Particles/ — resolve against data index
        const lookupPath = 'particles/' + key;
        const buffer = await this._readFile(lookupPath);
        if (!buffer) {
            console.warn(`[EFP] Not in index: "${lookupPath}" (raw: "${efpPath}")`);
            this._efpCache.set(key, null);
            return null;
        }

        try {
            const efpData = parseEFP(buffer);
            console.log(`[EFP] Loaded: ${key}`);
            this._efpCache.set(key, efpData);
            return efpData;
        } catch (err) {
            console.warn(`[EFP] Parse error: ${key}`, err.message);
            this._efpCache.set(key, null);
            return null;
        }
    }

    /**
     * Load a particle BMS mesh (fire, etc.) from the Particles/ directory.
     */
    async _loadParticleMesh(meshPath) {
        if (this._particleMeshCache.has(meshPath)) return this._particleMeshCache.get(meshPath);

        const buffer = await this._readFile(meshPath);
        if (!buffer) {
            this._particleMeshCache.set(meshPath, null);
            return null;
        }

        try {
            const bmsData = parseBMS(buffer);
            if (bmsData.vertexCount === 0 || bmsData.faceCount === 0) {
                this._particleMeshCache.set(meshPath, null);
                return null;
            }

            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(bmsData.positions, 3));
            geo.setAttribute('normal', new THREE.BufferAttribute(bmsData.normals, 3));
            geo.setAttribute('uv', new THREE.BufferAttribute(bmsData.uvs, 2));
            geo.setIndex(new THREE.BufferAttribute(bmsData.indices, 1));

            this._particleMeshCache.set(meshPath, geo);
            return geo;
        } catch (err) {
            console.warn(`[Particle BMS] Parse error: ${meshPath}`, err.message);
            this._particleMeshCache.set(meshPath, null);
            return null;
        }
    }

    /**
     * Build a material-name → DDJ-path lookup from BSR's materialPaths.
     */
    async _buildMaterialMap(materialPaths) {
        // Keys are lowercased material names. SRO data is inconsistent — BMTs
        // often store names lowercase (e.g. "bandit") while the BMS references
        // them in PascalCase ("Bandit"). A case-sensitive lookup falls through
        // to fallbackMaterial silently (yellow-skinned models).
        const matMap = new Map();

        for (const bmtPath of materialPaths) {
            const bmtData = await this._loadBMT(bmtPath);
            if (!bmtData) continue;

            const bmtDir = bmtPath.substring(0, bmtPath.lastIndexOf('/'));

            for (const mat of bmtData.materials) {
                if (!mat.textureFile) continue;
                const key = mat.name.toLowerCase();
                // First-wins: a BSR may list bandit.bmt, bandit_clone.bmt and
                // bandit_champ.bmt — all sharing the material name "Bandit" but
                // pointing to different DDJs. The intended mapping is the first
                // BMT in BSR order (variants like _champ have their own BSR).
                if (matMap.has(key)) continue;
                const texFile = mat.textureFile.replace(/\\/g, '/').toLowerCase();
                const ddjPath = texFile.includes('/') ? texFile : bmtDir + '/' + texFile;
                matMap.set(key, ddjPath);
            }
        }

        return matMap;
    }

    // ─── BSR / BMS Loading ───

    /**
     * Load a BSR by its resource path and return a ready-to-use Three.js Object3D.
     * The by-objID path is the usual one; this is the escape hatch for callers
     * that only have a resource path.
     * @param {string} bsrPath — lowercase, forward-slashed resource path
     * @returns {THREE.Object3D|null}
     */
    async loadObjectByPath(bsrPath) {
        const norm = bsrPath.replace(/\\/g, '/').toLowerCase();

        // Check path cache
        if (this._pathMeshCache && this._pathMeshCache.has(norm)) {
            return this._pathMeshCache.get(norm);
        }
        if (!this._pathMeshCache) this._pathMeshCache = new Map();

        const result = await this._loadBSR(norm);
        if (!result) {
            this._pathMeshCache.set(norm, null);
            return null;
        }

        // Load textures
        const ddjPaths = new Set(result.meshes.map((m) => m.ddjPath).filter(Boolean));
        await Promise.all([...ddjPaths].map((p) => this._getMaterial(p)));

        // Build mesh
        let target;
        if (result.meshes.length === 1) {
            const m = result.meshes[0];
            const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
            target = new THREE.Mesh(m.geometry, material);
        } else {
            target = new THREE.Group();
            for (const m of result.meshes) {
                const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                target.add(new THREE.Mesh(m.geometry, material));
            }
        }

        this._pathMeshCache.set(norm, target);
        return target;
    }

    /**
     * Load a BSR file and extract per-mesh geometries with material references.
     * Returns array of { geometry, ddjPath } or null.
     */
    async _loadBSR(bsrPath) {
        const buffer = await this._readFile(bsrPath);
        if (!buffer) {
            console.warn(`[BSR] Not in index: ${bsrPath}`);
            return null;
        }

        let bsrData;
        try {
            bsrData = parseBSR(buffer);
        } catch (err) {
            console.warn(`[BSR] Parse error: ${bsrPath}`, err.message);
            return null;
        }

        const particles = bsrData.particles || [];
        const texAnis = bsrData.texAnis || [];

        if (bsrData.meshPaths.length === 0) {
            // Particle-only BSR (e.g. waterfall effects) — no mesh, just particles
            if (particles.length > 0) {
                return { meshes: [], particles };
            }
            console.warn(`[BSR] No mesh paths: ${bsrPath}`);
            return null;
        }

        // Build material name → DDJ path map from this BSR's materials
        const matMap = await this._buildMaterialMap(bsrData.materialPaths);

        const meshes = [];

        for (let mi = 0; mi < bsrData.meshPaths.length; mi++) {
            const meshPath = bsrData.meshPaths[mi];
            const bmsBuffer = await this._readFile(meshPath);
            if (!bmsBuffer) {
                console.warn(`[BMS] Not in index: ${meshPath}`);
                continue;
            }

            try {
                const bmsData = parseBMS(bmsBuffer);
                if (bmsData.vertexCount === 0 || bmsData.faceCount === 0) continue;

                const geo = new THREE.BufferGeometry();
                geo.setAttribute('position', new THREE.BufferAttribute(bmsData.positions, 3));
                geo.setAttribute('normal', new THREE.BufferAttribute(bmsData.normals, 3));
                geo.setAttribute('uv', new THREE.BufferAttribute(bmsData.uvs, 2));
                geo.setIndex(new THREE.BufferAttribute(bmsData.indices, 1));

                // Resolve material name to DDJ path (case-insensitive — see _buildMaterialMap)
                const ddjPath = matMap.get((bmsData.material || '').toLowerCase()) || null;

                // Check for UV animation (TextureSlide) on this mesh
                // bmtIndex -1 means "apply to all meshes"
                const texAni = texAnis.find((ta) => ta.bmtIndex === mi || ta.bmtIndex === -1) || null;

                meshes.push({ geometry: geo, ddjPath, texAni });
            } catch (err) {
                console.warn(`[BMS] Parse error: ${meshPath}`, err.message);
                continue;
            }
        }

        // Return even if no meshes loaded, as long as there are particles
        if (meshes.length > 0 || particles.length > 0) {
            return { meshes, particles };
        }
        return null;
    }

    /**
     * Load a CPD file and extract all BSR mesh data from it.
     */
    async _loadCPD(cpdPath) {
        const buffer = await this._readFile(cpdPath);
        if (!buffer) return null;

        let cpdData;
        try {
            cpdData = parseCPD(buffer);
        } catch {
            return null;
        }

        const allMeshes = [];
        const allParticles = [];
        for (const resPath of cpdData.resourcePaths) {
            if (!resPath.endsWith('.bsr')) continue;
            const result = await this._loadBSR(resPath);
            if (result) {
                allMeshes.push(...result.meshes);
                allParticles.push(...result.particles);
            }
        }

        // Return even if no meshes — particle-only CPDs (waterfalls etc.)
        if (allMeshes.length > 0 || allParticles.length > 0) {
            return { meshes: allMeshes, particles: allParticles };
        }
        return null;
    }

    async getObject(objID) {
        if (this.objectCache.has(objID)) return this.objectCache.get(objID);
        if (this.failedObjects.has(objID)) return null;

        if (this._loadingPromises.has(objID)) {
            return this._loadingPromises.get(objID);
        }

        const promise = this._doLoadObject(objID);
        this._loadingPromises.set(objID, promise);
        try {
            return await promise;
        } finally {
            this._loadingPromises.delete(objID);
        }
    }

    /**
     * Retry loading an object, clearing it from the failed cache first.
     * Used when user explicitly requests an object (add modal).
     */
    async retryObject(objID) {
        if (this.objectCache.has(objID)) return this.objectCache.get(objID);
        this.failedObjects.delete(objID);
        return this.getObject(objID);
    }

    invalidateObjectRuntime(objID, options = {}) {
        this.objectCache.delete(objID);
        this.failedObjects.delete(objID);
        this._loadingPromises.delete(objID);
        this._particleCache.delete(objID);
        this._collisionInfoCache.delete(objID);
        this._navMeshCache.delete(objID);
        // The navmesh regen keeps its own copy of the collision data.
        invalidateObjectCache();

        if (options.clearMaterialCaches) {
            this._bmtCache.clear();
            this._materialCache.clear();
            this._textureCache.clear();
        }

        if (options.clearPathCache && this._pathMeshCache) {
            this._pathMeshCache.clear();
        }
    }

    _getRegionReloadContext(regionKey) {
        const group = this.regionObjects.get(regionKey);
        if (!group) return null;

        if (group.userData?.worldOffsetX !== undefined && group.userData?.worldOffsetZ !== undefined) {
            return {
                regionX: group.userData.regionX,
                regionY: group.userData.regionY,
                worldOffsetX: group.userData.worldOffsetX,
                worldOffsetZ: group.userData.worldOffsetZ,
            };
        }

        let sample = null;
        group.traverse((child) => {
            if (sample) return;
            if (child.userData?.worldOffsetX !== undefined && child.userData?.worldOffsetZ !== undefined) {
                sample = child.userData;
                return;
            }
            if (child.userData?._instanceMap?.length) {
                sample = child.userData._instanceMap[0];
            }
        });

        if (!sample) {
            const [regionX, regionY] = regionKey.split(',').map(Number);
            return {
                regionX,
                regionY,
                worldOffsetX: -(regionX * REGION_SIZE),
                worldOffsetZ: regionY * REGION_SIZE,
            };
        }

        const [regionX, regionY] = regionKey.split(',').map(Number);
        return {
            regionX,
            regionY,
            worldOffsetX: sample.worldOffsetX,
            worldOffsetZ: sample.worldOffsetZ,
        };
    }

    async refreshObjectInMemory(objID, options = {}) {
        this.invalidateObjectRuntime(objID, {
            clearMaterialCaches: !!options.clearMaterialCaches,
            clearPathCache: true,
        });

        const affectedRegionKeys = [];
        for (const [key, o2Data] of this.regionO2Data) {
            if (!this.regionObjects.has(key)) continue;
            if (o2Data?.entries?.some((entry) => entry.objID === objID)) {
                affectedRegionKeys.push(key);
            }
        }

        for (const key of affectedRegionKeys) {
            const context = this._getRegionReloadContext(key);
            if (!context) continue;
            await this.spawnRegionObjectsFromData(
                context.regionX,
                context.regionY,
                context.worldOffsetX,
                context.worldOffsetZ,
            );
        }

        return affectedRegionKeys;
    }

    async refreshObjectsUsingParticleEffect(efpPath) {
        const normalizedPath = this._normalizeParticlePath(efpPath);
        if (!normalizedPath) return [];

        this._efpCache.delete(normalizedPath);

        const affectedObjectIds = [];
        for (const [objID, particleFx] of this._particleCache) {
            if (particleFx?.some((fx) => fx.efpPath === normalizedPath)) {
                affectedObjectIds.push(objID);
            }
        }

        for (const objID of affectedObjectIds) {
            await this.refreshObjectInMemory(objID);
        }

        return affectedObjectIds;
    }

    /**
     * Build a particleFx list (one entry per BSR particle attachment).
     * Each entry is a serializable record with resolved texture/mesh paths and
     * the raw EFP data, ready to be consumed by the renderer.
     * @param {Array<{efpPath:string,position:{x:number,y:number,z:number}}>} particles
     * @param {string} logTag — used for warning messages
     */
    async _buildParticleFxList(particles, logTag = '') {
        const particleFx = [];
        for (const p of particles) {
            const efpData = await this._loadEFP(p.efpPath);
            if (!efpData) {
                console.warn(`[${logTag}] EFP load failed: ${p.efpPath}`);
                continue;
            }

            // Collect texture paths from EFP layers (for preloading)
            const layers = extractEFPLayers(efpData);
            const texturePaths = layers.map((layer) => {
                if (layer.texturePath) {
                    return 'particles/' + layer.texturePath.toLowerCase();
                }
                return null;
            });

            // Collect mesh paths from EFP for RenderMesh effects (fire, etc.)
            const { meshPaths: efpMeshPaths } = collectEFPResources(efpData);
            const meshPaths = efpMeshPaths.map((mp) => 'particles/' + mp.toLowerCase());

            particleFx.push({
                efpPath: this._normalizeParticlePath(p.efpPath),
                efpData,
                texturePaths,
                meshPaths,
                attachPos: p.position,
            });
        }
        return particleFx;
    }

    async _doLoadObject(objID) {
        const objInfo = this.objectInfoMap.get(objID);
        if (!objInfo) {
            console.warn(`[OBJ ${objID}] Not found in object.ifo`);
            this.failedObjects.add(objID);
            return null;
        }

        let result;
        if (objInfo.isCPD) {
            result = await this._loadCPD(objInfo.path);
        } else {
            result = await this._loadBSR(objInfo.path);
        }

        if (result) {
            for (const m of result.meshes) m.geometry.computeBoundingSphere();
            this.objectCache.set(objID, result.meshes);

            // Load particle effects if any
            if (result.particles.length > 0) {
                console.log(`[OBJ ${objID}] BSR has ${result.particles.length} particle attachments`);
                const particleFx = await this._buildParticleFxList(result.particles, `OBJ ${objID}`);
                if (particleFx.length > 0) {
                    this._particleCache.set(objID, particleFx);
                }
            }

            return result.meshes;
        } else {
            console.warn(`[OBJ ${objID}] Mesh load failed — path: ${objInfo.path} (${objInfo.isCPD ? 'CPD' : 'BSR'})`);
            this.failedObjects.add(objID);
        }

        return null;
    }

    /**
     * Get collision info for an object ID: bounding box from BSR, collision flag from BMS.
     * Results are cached per objID.
     * @returns {{ hasCollision: boolean, boundingBox: { width, depth, min, max } | null, bsrFilename: string }} or null
     */
    async getBSRCollisionInfo(objID) {
        if (this._collisionInfoCache.has(objID)) return this._collisionInfoCache.get(objID);

        const objInfo = this.objectInfoMap.get(objID);
        if (!objInfo) {
            this._collisionInfoCache.set(objID, null);
            return null;
        }

        try {
            let bb, bsrFilename;

            if (objInfo.isCPD) {
                // CPD: load collision BSR from compound's collisionResourcePath
                const cpdBuffer = await this._readFile(objInfo.path);
                if (!cpdBuffer) {
                    this._collisionInfoCache.set(objID, null);
                    return null;
                }
                const cpdData = parseCPD(cpdBuffer);
                if (!cpdData.collisionResourcePath) {
                    this._collisionInfoCache.set(objID, null);
                    return null;
                }

                const colBsrBuffer = await this._readFile(cpdData.collisionResourcePath);
                if (!colBsrBuffer) {
                    this._collisionInfoCache.set(objID, null);
                    return null;
                }
                const colBsrData = parseBSR(colBsrBuffer);
                bb = colBsrData.boundingBox;
                bsrFilename = cpdData.collisionResourcePath;
            } else {
                // Direct BSR
                const bsrBuffer = await this._readFile(objInfo.path);
                if (!bsrBuffer) {
                    this._collisionInfoCache.set(objID, null);
                    return null;
                }
                const bsrData = parseBSR(bsrBuffer);
                bb = bsrData.boundingBox;
                bsrFilename = objInfo.path;
            }

            if (!bb) {
                this._collisionInfoCache.set(objID, null);
                return null;
            }

            // Load root BMS to check if it has a navmesh section.
            // The game includes an object in the NVM if and only if the rootMesh BMS
            // has navMeshOffset > 0. Verified against 1965 objects from original NVMs:
            // 99.9% accuracy (1423 TP, 0 FP, 2 FN, 15 TN).
            let hasCollision = false;
            if (bb.rootMesh) {
                const bmsPath = bb.rootMesh.replace(/\\/g, '/').toLowerCase();
                const bmsBuffer = await this._readFile(bmsPath);
                if (bmsBuffer) {
                    try {
                        const bmsData = parseBMS(bmsBuffer);
                        hasCollision = bmsData.navMeshOffset !== 0;
                    } catch {
                        /* parse error → no collision */
                    }
                }
            }

            const result = {
                hasCollision,
                boundingBox: { width: bb.width, depth: bb.depth, min: bb.min, max: bb.max },
                bsrFilename,
            };
            this._collisionInfoCache.set(objID, result);
            return result;
        } catch {
            this._collisionInfoCache.set(objID, null);
            return null;
        }
    }

    /**
     * Get parsed NavMesh data for an object ID (cached).
     * Resolves objID → BSR/CPD → BMS → parseBMSNavMesh.
     * @returns {{ outlineEdges: Array, vertices: Array }} or null
     */
    async getNavMeshData(objID) {
        if (this._navMeshCache.has(objID)) return this._navMeshCache.get(objID);

        const objInfo = this.objectInfoMap.get(objID);
        if (!objInfo) {
            this._navMeshCache.set(objID, null);
            return null;
        }

        try {
            let bmsPath;

            if (objInfo.isCPD) {
                // CPD: load collision BSR → get rootMesh BMS path
                const cpdBuffer = await this._readFile(objInfo.path);
                if (!cpdBuffer) {
                    this._navMeshCache.set(objID, null);
                    return null;
                }
                const cpdData = parseCPD(cpdBuffer);
                if (!cpdData.collisionResourcePath) {
                    this._navMeshCache.set(objID, null);
                    return null;
                }

                const colBsrBuffer = await this._readFile(cpdData.collisionResourcePath);
                if (!colBsrBuffer) {
                    this._navMeshCache.set(objID, null);
                    return null;
                }
                const colBsrData = parseBSR(colBsrBuffer);
                if (!colBsrData.boundingBox?.rootMesh) {
                    this._navMeshCache.set(objID, null);
                    return null;
                }
                bmsPath = colBsrData.boundingBox.rootMesh.replace(/\\/g, '/').toLowerCase();
            } else {
                // Direct BSR → get rootMesh BMS path
                const bsrBuffer = await this._readFile(objInfo.path);
                if (!bsrBuffer) {
                    this._navMeshCache.set(objID, null);
                    return null;
                }
                const bsrData = parseBSR(bsrBuffer);
                if (!bsrData.boundingBox?.rootMesh) {
                    this._navMeshCache.set(objID, null);
                    return null;
                }
                bmsPath = bsrData.boundingBox.rootMesh.replace(/\\/g, '/').toLowerCase();
            }

            const bmsBuffer = await this._readFile(bmsPath);
            if (!bmsBuffer) {
                this._navMeshCache.set(objID, null);
                return null;
            }

            const bmsData = parseBMS(bmsBuffer);
            if (!bmsData.navMeshOffset || bmsData.navMeshOffset === 0) {
                this._navMeshCache.set(objID, null);
                return null;
            }

            const navMesh = parseBMSNavMesh(bmsBuffer, bmsData.navMeshOffset, bmsData.navFlag);
            const result = {
                outlineEdges: navMesh.outlineEdges,
                inlineEdges: navMesh.inlineEdges,
                vertices: navMesh.vertices,
                cells: navMesh.cells,
            };
            this._navMeshCache.set(objID, result);
            return result;
        } catch {
            this._navMeshCache.set(objID, null);
            return null;
        }
    }

    /**
     * Attach particle effects to a placed Three.js object.
     */
    _attachParticles(target, objID) {
        const particleFx = this._particleCache.get(objID);
        if (!particleFx) return;

        for (const fx of particleFx) {
            // Build texture map for the emitter factory
            const texMap = new Map();
            for (const tp of fx.texturePaths) {
                if (tp) {
                    const tex = this._textureCache.get(tp);
                    if (tex) texMap.set(tp, tex);
                }
            }

            // Build mesh geometry map for RenderMesh effects (fire, etc.)
            const meshGeoMap = new Map();
            if (fx.meshPaths) {
                for (const mp of fx.meshPaths) {
                    const geo = this._particleMeshCache.get(mp);
                    if (geo) meshGeoMap.set(mp, geo);
                }
            }

            // Create real particle emitters from the full EFP data
            const emitters = createEmittersFromEFP(fx.efpData, texMap, meshGeoMap);
            for (const emitter of emitters) {
                const obj3d = emitter.getObject3D();
                // Position the emitter at the attachment point (parent has scale.x=-1 for X mirror)
                if (fx.attachPos) {
                    obj3d.position.set(fx.attachPos.x || 0, fx.attachPos.y || 0, fx.attachPos.z || 0);
                }
                target.add(obj3d);
                particleManager.register(emitter);
            }
        }
    }

    async loadRegionObjects(regionX, regionY, worldOffsetX, worldOffsetZ) {
        const key = `${regionX},${regionY}`;
        // A placeholder group only holds objects moved in before the region
        // loaded (checkAndMigrateRegionGroup); it must not stop the region's
        // own objects from rendering.
        const placeholder = this.regionObjects.get(key);
        if (placeholder && !placeholder.userData?._placeholder) return;

        // Reuse the in-memory .o2 if we already have one.
        //
        // regionO2Data can hold a region that has no rendered group: deleting
        // or moving an object force-loads its neighbours (_purgeStaleCopies /
        // _staleNeighborRefs) to mark their stale cross-region refs, without
        // ever building meshes for them. Re-reading the file here would throw
        // that edited copy away and put the purged refs back — which is
        // exactly how a deleted object reappeared once you flew close enough
        // for the region to render, and why it then saved back to disk.
        // _ensureO2DataLoaded keeps any in-memory copy and shares a read
        // already in flight.
        const o2Data = await this._ensureO2DataLoaded(regionX, regionY);
        if (!o2Data) {
            console.warn(`[O2 ${key}] file Map/${regionY}/${regionX}.o2 not found`);
            return;
        }

        const group = new THREE.Group();
        group.name = `objects_${regionX}_${regionY}`;
        group.userData = { regionKey: key, regionX, regionY, worldOffsetX, worldOffsetZ };

        const uniqueObjects = getUniqueObjects(o2Data);
        if (uniqueObjects.length === 0) {
            this._replacePlaceholderGroup(key, group);
            return;
        }

        // Preload all unique objects
        const uniqueObjIDs = [...new Set(uniqueObjects.map((o) => o.objID))];
        await Promise.all(uniqueObjIDs.map((id) => this.getObject(id)));

        // Preload all unique textures needed (mesh + particle)
        const ddjPaths = new Set();
        for (const id of uniqueObjIDs) {
            const meshes = this.objectCache.get(id);
            if (!meshes) continue;
            for (const m of meshes) {
                if (m.ddjPath) ddjPaths.add(m.ddjPath);
            }
            // Particle textures and meshes (all layers)
            const particleFx = this._particleCache.get(id);
            if (particleFx) {
                for (const fx of particleFx) {
                    for (const tp of fx.texturePaths) {
                        if (tp) ddjPaths.add(tp);
                    }
                }
            }
        }
        await Promise.all([...ddjPaths].map((p) => this._getMaterial(p)));

        // Preload particle BMS meshes (fire, etc.)
        const particleMeshPaths = new Set();
        for (const id of uniqueObjIDs) {
            const particleFx = this._particleCache.get(id);
            if (particleFx) {
                for (const fx of particleFx) {
                    if (fx.meshPaths) {
                        for (const mp of fx.meshPaths) particleMeshPaths.add(mp);
                    }
                }
            }
        }
        await Promise.all([...particleMeshPaths].map((p) => this._loadParticleMesh(p)));

        // ─── Collect valid objects and group by (objID, homeRegionID) ───
        // A .o2 can contain cross-region copies: entries whose home is a
        // neighbor region. Positions in those entries are stored in the HOME
        // region's local frame, so they must be rendered using the home
        // region's worldOffset, not this file's. Ownership keys on
        // (regionID, uid) — confirmed unique per world object — so the same
        // world object that appears in multiple .o2 files is deduped, while
        // different objects that happen to share (uid, objID) but have
        // different home regionIDs stay distinct.
        const validObjects = [];
        let skippedOwned = 0;
        let skippedMesh = 0;
        for (const obj of uniqueObjects) {
            const ownKey = objectIdentityKey(obj.regionID, obj.uid, obj.objID);
            if (this.objectOwnership.has(ownKey)) {
                skippedOwned++;
                continue;
            }
            const meshes = this.objectCache.get(obj.objID);
            if (!meshes) {
                skippedMesh++;
                continue;
            }
            validObjects.push(obj);
            this.objectOwnership.set(ownKey, key);
        }

        // Group by (objID, homeRegionID) so each InstancedMesh has uniform
        // home frame — we compute the home offset once per group.
        const objGroups = new Map(); // "objID_regionID" → { objID, regionID, objs }
        for (const obj of validObjects) {
            const gk = `${obj.objID}_${obj.regionID}`;
            let g = objGroups.get(gk);
            if (!g) {
                g = { objID: obj.objID, regionID: obj.regionID, objs: [] };
                objGroups.set(gk, g);
            }
            g.objs.push(obj);
        }

        let placedCount = 0;
        let instancedCount = 0;
        const _tempMatrix = new THREE.Matrix4();
        const _tempQuat = new THREE.Quaternion();
        const _tempScale = new THREE.Vector3();

        for (const [, gEntry] of objGroups) {
            const { objID, regionID: homeRegionID, objs } = gEntry;
            const meshes = this.objectCache.get(objID);
            const hasParticles = this._particleCache.has(objID);
            const hasTexAni = meshes.some((m) => m.texAni);

            // Home region's worldOffset: identical to container's when the
            // entry's home == this file; otherwise shifted by region deltas.
            const homeRx = regionXFromID(homeRegionID);
            const homeRy = regionYFromID(homeRegionID);
            const homeKey = `${homeRx},${homeRy}`;
            const homeWorldOffsetX = worldOffsetX - (homeRx - regionX) * REGION_SIZE;
            const homeWorldOffsetZ = worldOffsetZ + (homeRy - regionY) * REGION_SIZE;

            // Use InstancedMesh for single-submesh objects with 2+ instances, no particles, no UV animation
            if (meshes.length === 1 && objs.length >= 2 && !hasParticles && !hasTexAni) {
                const m = meshes[0];
                const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                const instMesh = new THREE.InstancedMesh(m.geometry, material, objs.length);
                instMesh.userData._instanceMap = []; // instanceId → object data

                for (let i = 0; i < objs.length; i++) {
                    const obj = objs[i];
                    const px = homeWorldOffsetX + REGION_SIZE / 2 - obj.position.x;
                    const py = obj.position.y;
                    const pz = homeWorldOffsetZ - REGION_SIZE / 2 + obj.position.z;

                    _tempQuat.setFromAxisAngle(_yAxis, obj.yaw);
                    _tempScale.set(-1, 1, 1); // mirror X
                    _tempMatrix.compose(_tempVec.set(px, py, pz), _tempQuat, _tempScale);
                    instMesh.setMatrixAt(i, _tempMatrix);

                    instMesh.userData._instanceMap.push({
                        objID: obj.objID,
                        uid: obj.uid,
                        regionID: homeRegionID,
                        short0: obj.short0 ?? 0,
                        regionKey: homeKey,
                        worldOffsetX: homeWorldOffsetX,
                        worldOffsetZ: homeWorldOffsetZ,
                    });
                }
                instMesh.instanceMatrix.needsUpdate = true;
                instMesh.userData._isInstanced = true;
                instMesh.userData.regionKey = homeKey;
                group.add(instMesh);
                instancedCount += objs.length;
                placedCount += objs.length;
            } else {
                // Individual meshes (multi-submesh, unique objects, or objects with particles/texAni)
                for (const obj of objs) {
                    let target;
                    if (meshes.length === 1) {
                        const m = meshes[0];
                        let material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                        // Clone material for UV animation so offset changes are per-instance
                        if (m.texAni && material.map) {
                            material = material.clone();
                            material.map = material.map.clone();
                            material.map.needsUpdate = true;
                            registerUVAnimation(material, m.texAni.scrollU, m.texAni.scrollV, m.texAni.speedScale);
                        }
                        target = new THREE.Mesh(m.geometry, material);
                    } else {
                        target = new THREE.Group();
                        for (const m of meshes) {
                            let material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                            if (m.texAni && material.map) {
                                material = material.clone();
                                material.map = material.map.clone();
                                material.map.needsUpdate = true;
                                registerUVAnimation(material, m.texAni.scrollU, m.texAni.scrollV, m.texAni.speedScale);
                            }
                            target.add(new THREE.Mesh(m.geometry, material));
                        }
                    }

                    target.position.set(
                        homeWorldOffsetX + REGION_SIZE / 2 - obj.position.x,
                        obj.position.y,
                        homeWorldOffsetZ - REGION_SIZE / 2 + obj.position.z,
                    );
                    target.scale.x = -1;
                    target.rotation.y = obj.yaw;
                    target.userData = {
                        objID: obj.objID,
                        uid: obj.uid,
                        regionID: homeRegionID,
                        short0: obj.short0 ?? 0,
                        regionKey: homeKey,
                        worldOffsetX: homeWorldOffsetX,
                        worldOffsetZ: homeWorldOffsetZ,
                    };

                    this._attachParticles(target, obj.objID);
                    group.add(target);
                    placedCount++;
                }
            }
        }

        if (this._replacePlaceholderGroup(key, group) || placedCount > 0 || skippedMesh > 0) {
            this.scene.add(group);
            this.regionObjects.set(key, group);
            let msg = `[O2] ${regionX},${regionY}: ${placedCount} placed`;
            if (instancedCount > 0) msg += ` (${instancedCount} instanced)`;
            if (skippedOwned > 0) msg += `, ${skippedOwned} owned elsewhere`;
            if (skippedMesh > 0) msg += `, ${skippedMesh} mesh failed`;
            console.log(msg);
        }
    }

    /**
     * Hand the objects of a placeholder group (see checkAndMigrateRegionGroup)
     * over to the region's real group. Returns true when the placeholder was
     * replaced; `group` is then in the scene.
     */
    _replacePlaceholderGroup(key, group) {
        const placeholder = this.regionObjects.get(key);
        if (!placeholder?.userData?._placeholder) return false;
        for (const child of [...placeholder.children]) group.add(child);
        this.scene.remove(placeholder);
        this.scene.add(group);
        this.regionObjects.set(key, group);
        return true;
    }

    /**
     * Real-time region migration when an object's center crosses a boundary.
     * Moves the Three.js object between groups, migrates the O2 entry,
     * and updates userData. Called after every position change.
     */
    checkAndMigrateRegionGroup(obj) {
        normalizeObjectYaw(obj);
        const { uid, objID, regionID, regionKey, worldOffsetX, worldOffsetZ } = obj.userData;
        const [oldRx, oldRy] = regionKey.split(',').map(Number);
        const cx = oldRx + worldOffsetX / REGION_SIZE;
        const cy = oldRy - worldOffsetZ / REGION_SIZE;
        const newRx = Math.round(-obj.position.x / REGION_SIZE + cx);
        const newRy = Math.round(obj.position.z / REGION_SIZE + cy);
        const newKey = `${newRx},${newRy}`;
        if (newKey === regionKey) return;

        // ── Move Three.js object between groups ──
        // userData.regionKey is the HOME region; obj.parent is the CONTAINER
        // group the renderer chose (same as home for home entries, a loaded
        // neighbor for cross-region entries), so remove from parent directly.
        // A detached object (an extracted instance baked back on deselect,
        // edited again by undo) is drawn by its InstancedMesh and stays out.
        const oldGroup = obj.parent;
        if (oldGroup) {
            oldGroup.remove(obj);
            let newGroup = this.regionObjects.get(newKey);
            if (!newGroup) {
                // Placeholder until the region loads: loadRegionObjects takes its
                // children over instead of skipping a region that has a group.
                newGroup = new THREE.Group();
                newGroup.name = `objects_${newRx}_${newRy}`;
                newGroup.userData = { _placeholder: true };
                this.scene.add(newGroup);
                this.regionObjects.set(newKey, newGroup);
            }
            newGroup.add(obj);
        }

        // ── Migrate O2 entry to new region ──
        // Only into a target whose .o2 is already in memory. Migrating into an
        // empty stand-in lost the object: the file read the purge below starts
        // replaced the stand-in with the disk copy, which doesn't have it. The
        // syncObjectToO2 call at the end loads the target first instead.
        const oldO2 = this.regionO2Data.get(regionKey);
        let mother = oldO2?.mothers.get(uid) || null;
        if (mother && (mother.objID !== objID || (regionID != null && mother.regionID !== regionID))) {
            mother = null;
        }
        const newO2 = this.regionO2Data.get(newKey);
        const migrateNow = Boolean(mother && newO2 && !newO2._diskMergePending);
        if (migrateNow) {
            const { isBig, isStruct, lodGroup, regionID: homeRegionID } = mother;
            const short0 = mother.short0 ?? 0;
            const isStatic = mother.isStatic ?? -1;

            // Remove from old region (all block copies)
            deleteO2Object(oldO2, uid, objID, homeRegionID);
            oldO2.dirty = true;
            this._bumpUidHighWater(oldO2.fileRegionID, uid);

            // Purge stale copies across nearby .o2 files. Fire-and-forget
            // because this runs in drag/move hot paths; saveAll is user-driven
            // and waits for pending purges before writing.
            this._trackO2Purge(this._purgeStaleCopies(uid, objID, homeRegionID, regionKey));

            // Compute new local position and add entry
            const newWorldOffsetX = -(newRx - cx) * REGION_SIZE;
            const newWorldOffsetZ = (newRy - cy) * REGION_SIZE;
            const newLocalX = newWorldOffsetX + REGION_SIZE / 2 - obj.position.x;
            const newLocalY = obj.position.y;
            const newLocalZ = obj.position.z - newWorldOffsetZ + REGION_SIZE / 2;
            const newRegionID = (newRy << 8) | newRx;
            // Preserve the old UID when possible — SRO scripts, quests, triggers
            // and server-side state reference objects by (regionID, uid). Only
            // allocate a fresh UID if the old one is already taken in the target
            // region's .o2 file.
            const newUid = this._uidTakenIn(newO2, uid, objID) ? this._generateUID(newO2) : uid;
            if (newUid !== uid) {
                console.log(`[OBJ] UID collision in ${newKey}, reassigning ${uid} → ${newUid}`);
            }

            const newBoundingRadius = this._getObjBoundingRadius(obj);
            addO2Object(newO2, {
                objID,
                position: { x: newLocalX, y: newLocalY, z: newLocalZ },
                yaw: obj.rotation.y,
                uid: newUid,
                regionID: newRegionID,
                isBig,
                isStruct,
                lodGroup,
                short0,
                isStatic,
                boundingRadius: newBoundingRadius,
            });
            newO2.dirty = true;

            obj.userData.uid = newUid;
            obj.userData.regionID = newRegionID;

            // Re-evaluate cross-region refs for the new home position.
            // Fire-and-forget; save flow awaits via waitForPendingO2Purges().
            this._trackO2Purge(
                this._syncCrossRegionRefs({
                    regionX: newRx,
                    regionY: newRy,
                    localX: newLocalX,
                    localY: newLocalY,
                    localZ: newLocalZ,
                    uid: newUid,
                    objID,
                    regionID: newRegionID,
                    isBig,
                    isStruct,
                    lodGroup,
                    yaw: obj.rotation.y,
                    short0,
                    isStatic,
                    boundingRadius: newBoundingRadius,
                }),
            );

            // Transfer render ownership to the new region.
            this.objectOwnership.delete(objectIdentityKey(homeRegionID, uid, objID));
            this.objectOwnership.set(objectIdentityKey(newRegionID, newUid, objID), newKey);
        }

        // ── Update userData ──
        obj.userData.regionKey = newKey;
        obj.userData.worldOffsetX = -(newRx - cx) * REGION_SIZE;
        obj.userData.worldOffsetZ = (newRy - cy) * REGION_SIZE;
        console.log(`[OBJ] Migrated objID=${objID} from ${regionKey} → ${newKey}`);

        // Target not in memory yet, or the record lives elsewhere (an adopted
        // object whose home unloaded): the fallback path finds, loads and
        // migrates it.
        if (!migrateNow) this.syncObjectToO2(obj);
    }

    /**
     * Commit an edited object's transform to the .o2 model: re-file it in the
     * region its center now sits in, then write position and yaw. Every edit
     * path (gizmo, drag, keyboard, numeric fields, undo/redo) ends here, so a
     * move marks its region dirty the moment it happens instead of relying on
     * the region already being dirty at save.
     */
    commitObjectTransform(obj) {
        if (!obj?.userData?.regionKey || obj.userData.uid == null) return;
        this.checkAndMigrateRegionGroup(obj);
        this.syncObjectToO2(obj);
        this._rebakeDetachedInstance(obj);
    }

    /**
     * An extracted instance goes back into its InstancedMesh on deselect and
     * its mesh is dropped, so an undo/redo that edits that mesh afterwards
     * must redraw the instance too. Skipped while the instance is extracted
     * again (zero scale): the new mesh is what shows it then.
     */
    _rebakeDetachedInstance(obj) {
        const src = obj.userData._extractedFrom;
        if (obj.parent || !src?.instMesh?.parent) return;
        const { instMesh, instanceId } = src;
        const current = new THREE.Matrix4();
        instMesh.getMatrixAt(instanceId, current);
        const scale = new THREE.Vector3().setFromMatrixScale(current);
        if (scale.lengthSq() === 0) return;
        current.compose(obj.position, obj.quaternion, obj.scale);
        instMesh.setMatrixAt(instanceId, current);
        instMesh.instanceMatrix.needsUpdate = true;
        const { objID, uid, regionID, short0, regionKey, worldOffsetX, worldOffsetZ } = obj.userData;
        instMesh.userData._instanceMap[instanceId] = {
            objID, uid, regionID, short0, regionKey, worldOffsetX, worldOffsetZ,
        };
    }

    /**
     * Sync a modified Three.js object's position/rotation back to the O2 data.
     * checkAndMigrateRegionGroup() handles real-time migration (group + O2),
     * so this mostly just updates position. Fallback migration handles edge cases.
     */
    /**
     * Change a placed object's .o2 flags (lodGroup, isBig, isStruct, isStatic)
     * without moving it. Goes through updateMother so the mother drops its
     * byte-exact originalCells — they still carry the OLD flags, and the panel
     * reads them back on re-selection — and stales the copies neighbours hold,
     * which syncObjectToO2 only does on a move: without it a border-crossing
     * object kept its old-LOD copy in the neighbour next to the new one.
     * Returns true when something actually changed.
     */
    updateObjectFlags(obj, updates) {
        const { uid, objID, regionID, regionKey } = obj.userData;
        const o2 = this.regionO2Data.get(regionKey);
        const mother = o2?.mothers.get(uid);
        if (!mother || mother.objID !== objID) return false;
        if (regionID != null && mother.regionID !== regionID) return false;
        // The serializer spreads a dirty mother by its radius; without one it
        // would shrink a big object to 3x3 cells and emit no neighbour copies.
        const boundingRadius = this._getObjBoundingRadius(obj);
        if (!updateMother(o2, uid, { ...updates, boundingRadius })) return false;
        const [rx, ry] = regionKey.split(',').map((v) => parseInt(v, 10));
        this._trackO2Purge(this._staleNeighborRefs(rx, ry, uid, objID, mother.regionID));
        return true;
    }

    syncObjectToO2(obj, opts = {}) {
        normalizeObjectYaw(obj);
        const { uid, objID, regionID, regionKey, worldOffsetX, worldOffsetZ } = obj.userData;
        // Regions this call already waited for, so a missing file can't loop.
        const loadedKeys = opts.loadedKeys || new Set();

        // Normal path: O2 entry is in the current region (already migrated by checkAndMigrateRegionGroup)
        //
        // Look the mother up by uid instead of scanning `entries`: that compat
        // getter re-flattens the whole 6x6x4 grid on every access, and this
        // runs once per object of every dirty region on both save and unload.
        const currentO2 = this.regionO2Data.get(regionKey);
        let entryInCurrent = currentO2?.mothers.get(uid) || null;
        if (entryInCurrent && (entryInCurrent.objID !== objID
            || (regionID != null && entryInCurrent.regionID !== regionID))) {
            entryInCurrent = null;
        }

        if (entryInCurrent) {
            // O2 entry is in the correct region — just update position
            const localX = worldOffsetX + REGION_SIZE / 2 - obj.position.x;
            const localY = obj.position.y;
            const localZ = obj.position.z - worldOffsetZ + REGION_SIZE / 2;
            const boundingRadius = this._getObjBoundingRadius(obj);
            const moved = updateO2Object(
                currentO2,
                uid,
                objID,
                { x: localX, y: localY, z: localZ },
                obj.rotation.y,
                boundingRadius,
                regionID,
            );

            // Nothing actually changed — this is a re-sync of an untouched
            // object, which is what most of a dirty region's objects are.
            // Rebuilding its cross-region refs would only churn neighbors.
            if (!moved) return;

            // Re-evaluate cross-region refs after move/rotate. Lazy approach:
            // we clean stale neighbor refs and rebuild them based on the new
            // position. Fire-and-forget — the save flow awaits pending purges
            // via waitForPendingO2Purges() before serializing.
            const [rxStr, ryStr] = regionKey.split(',');
            this._trackO2Purge(
                this._syncCrossRegionRefs({
                    regionX: parseInt(rxStr, 10),
                    regionY: parseInt(ryStr, 10),
                    localX,
                    localY,
                    localZ,
                    uid,
                    objID,
                    regionID: entryInCurrent.regionID,
                    isBig: entryInCurrent.isBig,
                    isStruct: entryInCurrent.isStruct,
                    lodGroup: entryInCurrent.lodGroup,
                    yaw: obj.rotation.y,
                    short0: entryInCurrent.short0 ?? 0,
                    isStatic: entryInCurrent.isStatic ?? -1,
                    boundingRadius,
                }),
            );
            return;
        }

        // O2 entry is NOT in the current region — find it in old region and migrate
        let sourceKey = null;
        let sourceO2 = null;
        let entry = null;
        for (const [key, o2Data] of this.regionO2Data) {
            if (key === regionKey) continue;
            // mothers.get, not the entries getter — same reason as above.
            const found = o2Data.mothers.get(uid);
            if (!found) continue;
            if (found.objID !== objID) continue;
            if (regionID != null && found.regionID !== regionID) continue;
            sourceKey = key;
            sourceO2 = o2Data;
            entry = found;
            break;
        }
        if (!entry) {
            // Not in memory at all: an object adopted by a neighbour after its
            // home region unloaded. Its record is in the home .o2 (or the
            // unsaved copy parked for it) — load that and try again, instead
            // of dropping the edit.
            const homeKey = regionID != null ? regionKeyFromID(regionID) : null;
            if (homeKey && !this.regionO2Data.has(homeKey) && !loadedKeys.has(homeKey)) {
                this._syncAfterLoading(obj, homeKey, loadedKeys);
            }
            return;
        }

        // The target's own objects must be in memory before this one joins
        // them, or its file read would land on top of the migrated record.
        const pendingTarget = this.regionO2Data.get(regionKey);
        if ((!pendingTarget || pendingTarget._diskMergePending) && !loadedKeys.has(regionKey)) {
            this._syncAfterLoading(obj, regionKey, loadedKeys);
            return;
        }

        const { isBig, isStruct, lodGroup, regionID: homeRegionID } = entry;
        const short0 = entry.short0 ?? 0;
        const isStatic = entry.isStatic ?? -1;

        // Remove from old region (all block copies)
        deleteO2Object(sourceO2, uid, objID, homeRegionID);
        sourceO2.dirty = true;
        this._bumpUidHighWater(sourceO2.fileRegionID, uid);

        // V2: mark stale all foreignRefs to the old home in other regions,
        // including the neighbours that aren't in memory.
        for (const [key, neighborO2] of this.regionO2Data) {
            if (key === sourceKey) continue;
            markForeignRefsStale(neighborO2, uid, objID, homeRegionID);
        }
        this._trackO2Purge(this._purgeStaleCopies(uid, objID, homeRegionID, sourceKey));

        // Target o2Data: loaded above, so a missing one means no file on disk
        // (or a read that keeps failing, which the save then refuses).
        const [newRx, newRy] = regionKey.split(',').map(Number);
        const targetO2 = this._getOrCreateO2Sync(newRx, newRy);

        // Compute new local position
        const newLocalX = worldOffsetX + REGION_SIZE / 2 - obj.position.x;
        const newLocalY = obj.position.y;
        const newLocalZ = obj.position.z - worldOffsetZ + REGION_SIZE / 2;
        const newRegionID = (newRy << 8) | newRx;
        // Preserve UID if it doesn't collide in the target region.
        const newUid = this._uidTakenIn(targetO2, uid, objID) ? this._generateUID(targetO2) : uid;
        if (newUid !== uid) {
            console.log(`[OBJ] UID collision in ${regionKey}, reassigning ${uid} → ${newUid}`);
        }

        const fallbackBoundingRadius = this._getObjBoundingRadius(obj);
        addO2Object(targetO2, {
            objID,
            position: { x: newLocalX, y: newLocalY, z: newLocalZ },
            yaw: obj.rotation.y,
            uid: newUid,
            regionID: newRegionID,
            isBig,
            isStruct,
            lodGroup,
            short0,
            isStatic,
            boundingRadius: fallbackBoundingRadius,
        });
        targetO2.dirty = true;

        // Update Three.js userData with new UID
        obj.userData.uid = newUid;
        obj.userData.regionID = newRegionID;

        // Re-key ownership (uid may have changed on collision).
        this.objectOwnership.delete(objectIdentityKey(homeRegionID, uid, objID));
        this.objectOwnership.set(objectIdentityKey(newRegionID, newUid, objID), regionKey);

        // Re-evaluate cross-region refs for the new home position.
        this._trackO2Purge(
            this._syncCrossRegionRefs({
                regionX: newRx,
                regionY: newRy,
                localX: newLocalX,
                localY: newLocalY,
                localZ: newLocalZ,
                uid: newUid,
                objID,
                regionID: newRegionID,
                isBig,
                isStruct,
                lodGroup,
                yaw: obj.rotation.y,
                short0,
                isStatic,
                boundingRadius: fallbackBoundingRadius,
            }),
        );
    }

    /**
     * Load one region's .o2, then re-run syncObjectToO2 on the object's
     * transform as it is by then. Tracked, so a save waits for it.
     */
    _syncAfterLoading(obj, key, loadedKeys) {
        const [rx, ry] = key.split(',').map(Number);
        const retryKeys = new Set(loadedKeys).add(key);
        this._trackO2Purge(
            // A delete issued meanwhile waits for this job (deleteObjectFromO2)
            // and removes the record from wherever it lands.
            this._ensureO2DataLoaded(rx, ry).then(() => this.syncObjectToO2(obj, { loadedKeys: retryKeys })),
        );
    }

    /**
     * Force-load a region's .o2 data into memory (for editing/purging only,
     * without creating Three.js meshes). No-op if already loaded. Silently
     * skips missing files. Returns the O2 data or null.
     *
     * Never replaces what is already in memory: a copy parked by the region
     * loader is taken back first, concurrent calls share one read, and a read
     * that lands after an entry appeared keeps that entry (merging the disk
     * objects into a `_diskMergePending` stand-in).
     */
    async _ensureO2DataLoaded(regionX, regionY) {
        const key = `${regionX},${regionY}`;
        const existing = this.regionO2Data.get(key);
        if (existing && !existing._diskMergePending) return existing;
        if (!existing) {
            const preserved = this.reclaimPreservedO2?.(key);
            if (preserved) {
                this.regionO2Data.set(key, preserved);
                if (!preserved._diskMergePending) return preserved;
            }
        }
        let job = this._o2LoadJobs.get(key);
        if (!job) {
            job = this._loadO2FromDisk(regionX, regionY).finally(() => this._o2LoadJobs.delete(key));
            this._o2LoadJobs.set(key, job);
        }
        await job;
        return this.regionO2Data.get(key) || null;
    }

    async _loadO2FromDisk(regionX, regionY) {
        const key = `${regionX},${regionY}`;
        const filePath = joinPath(this.mapDirPath, String(regionY), `${regionX}.o2`);
        let buffer;
        try {
            buffer = await readBinary(filePath);
        } catch (err) {
            const stub = this.regionO2Data.get(key);
            if (!stub?._diskMergePending) return;
            // A stand-in only becomes the region's whole content when there
            // is really no file; a failed read of an existing one stays
            // pending so the save refuses to overwrite it.
            let exists = false;
            try {
                exists = await fileExists(filePath);
            } catch {
                exists = true;
            }
            if (!exists) delete stub._diskMergePending;
            else console.warn(`[O2] Could not read ${key}, will retry before saving:`, err?.message ?? err);
            return;
        }

        let parsed;
        try {
            parsed = parseO2(buffer, (regionY << 8) | regionX);
        } catch (err) {
            // Unreadable file: same outcome as before this stand-in existed —
            // the region is saved with what the session put in it.
            console.warn(`[O2] Parse error ${regionX},${regionY}:`, err?.message ?? err);
            const stub = this.regionO2Data.get(key);
            if (stub?._diskMergePending) delete stub._diskMergePending;
            return;
        }

        let current = this.regionO2Data.get(key);
        if (!current) {
            current = this.reclaimPreservedO2?.(key) || parsed;
            this.regionO2Data.set(key, current);
        }
        if (current._diskMergePending) {
            this._mergeDiskO2(key, current, parsed);
            delete current._diskMergePending;
        }
        // Otherwise something filled the slot while we read (a restored or
        // pasted region): memory wins, the file is older.
    }

    /**
     * Fold a region's disk objects into the stand-in created before they were
     * read (see _getOrCreateO2Sync). The disk records keep their uids — the
     * game and the server reference them — so a session object that took the
     * same uid is moved to a free one.
     */
    _mergeDiskO2(key, target, disk) {
        const displaced = [];
        for (const [uid, diskMother] of disk.mothers) {
            const mine = target.mothers.get(uid);
            if (mine && mine.objID === diskMother.objID && mine.regionID === diskMother.regionID) continue;
            if (mine) displaced.push(mine);
            target.mothers.set(uid, diskMother);
        }
        for (const mother of displaced) {
            const oldUid = mother.uid;
            const newUid = this._generateUID(target);
            mother.uid = newUid;
            mother.dirty = true;
            target.mothers.set(newUid, mother);
            this._reassignSceneUid(mother.regionID, oldUid, newUid, mother.objID);
            console.log(`[OBJ] UID collision in ${key} after load, reassigning ${oldUid} → ${newUid}`);
        }
        target.foreignRefs.push(...disk.foreignRefs);
        target.rawBuffer = disk.rawBuffer;
        target.dirty = true;
    }

    /** Point the rendered object (or instance) of a re-uid'd record at its new uid. */
    _reassignSceneUid(regionID, oldUid, newUid, objID) {
        const matches = (d) => d && d.uid === oldUid && d.objID === objID && d.regionID === regionID;
        for (const group of this.regionObjects.values()) {
            for (const child of group.children) {
                if (matches(child.userData)) child.userData.uid = newUid;
                for (const inst of child.userData?._instanceMap || []) {
                    if (matches(inst)) inst.uid = newUid;
                }
            }
        }
        const oldKey = objectIdentityKey(regionID, oldUid, objID);
        const owner = this.objectOwnership.get(oldKey);
        if (owner !== undefined) {
            this.objectOwnership.delete(oldKey);
            this.objectOwnership.set(objectIdentityKey(regionID, newUid, objID), owner);
        }
    }

    /**
     * The o2Data an edit must go into right now (drag hot path, undo): the
     * in-memory or parked copy, else an empty stand-in whose disk objects are
     * merged in when the read started here lands. The save waits for that.
     */
    _getOrCreateO2Sync(regionX, regionY) {
        const key = `${regionX},${regionY}`;
        let o2Data = this.regionO2Data.get(key) || this.reclaimPreservedO2?.(key) || null;
        if (o2Data) {
            this.regionO2Data.set(key, o2Data);
            return o2Data;
        }
        o2Data = createEmptyO2Data((regionY << 8) | regionX);
        o2Data._diskMergePending = true;
        this.regionO2Data.set(key, o2Data);
        this._trackO2Purge(this._ensureO2DataLoaded(regionX, regionY));
        return o2Data;
    }

    /**
     * Force-load the 3×3 region neighborhood around a home regionID and purge
     * every stale (uid, objID, regionID) triple from those regions' O2 data.
     *
     * Why: big objects are written into all blocks their bounding sphere
     * touches — often spilling across region boundaries. If a region wasn't
     * loaded when the user deleted/moved the object, its stale copy would
     * survive on disk and reappear in-game after repack.
     */
    _trackO2Purge(promise) {
        const tracked = Promise.resolve(promise).catch((e) => {
            console.warn('[OBJ] neighbor purge failed', e);
        });
        this._pendingO2Purges.add(tracked);
        tracked.finally(() => this._pendingO2Purges.delete(tracked));
        return tracked;
    }

    async _drainPendingO2Jobs() {
        while (this._pendingO2Purges.size > 0) {
            await Promise.all([...this._pendingO2Purges]);
        }
    }

    /**
     * Save gate: wait for every background purge/load, then make sure no
     * region still waits for its disk objects. Throws rather than let the save
     * write such a region with only the objects this session added to it.
     */
    async waitForPendingO2Purges() {
        await this._drainPendingO2Jobs();
        const pending = [...this.regionO2Data].filter(([, o2]) => o2?._diskMergePending).map(([key]) => key);
        if (pending.length === 0) return;
        await Promise.all(
            pending.map((key) => {
                const [rx, ry] = key.split(',').map(Number);
                return this._ensureO2DataLoaded(rx, ry);
            }),
        );
        await this._drainPendingO2Jobs();
        const failed = pending.filter((key) => this.regionO2Data.get(key)?._diskMergePending);
        if (failed.length > 0) {
            throw new Error(
                `Could not read the .o2 of region ${failed.join(', ')}; saving now would overwrite it ` +
                    `with only this session's objects. Try saving again.`,
            );
        }
    }

    /**
     * V2: mark stale all foreignRefs to (uid, objID, homeRegionID) across the
     * 7×7 neighbor regions around home. The serializer drops them and
     * regenerates fresh ones from the home mother's bbox (if it's still
     * present and dirty).
     */
    async _purgeStaleCopies(uid, objID, homeRegionID, excludeKey = null) {
        if (homeRegionID == null) return 0;
        const homeRx = regionXFromID(homeRegionID);
        const homeRy = regionYFromID(homeRegionID);
        const radius = 3;

        const loadJobs = [];
        for (let dz = -radius; dz <= radius; dz++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const rx = homeRx + dx;
                const ry = homeRy + dz;
                if (rx < 0 || ry < 0 || rx > 255 || ry > 255) continue;
                loadJobs.push(this._ensureO2DataLoaded(rx, ry));
            }
        }
        await Promise.all(loadJobs);

        let totalMarked = 0;
        for (const [key, o2] of this.regionO2Data) {
            if (key === excludeKey) continue;
            const n = markForeignRefsStale(o2, uid, objID, homeRegionID);
            if (n > 0) totalMarked += n;
        }
        return totalMarked;
    }

    _queueGhostAudit(uid, objID, regionID, sourceKey) {
        if (regionID == null) return;
        const key = objectIdentityKey(regionID, uid, objID);
        this._ghostAuditQueue.set(key, { uid, objID, regionID, sourceKey });
    }

    /**
     * V2: ensure 3×3 neighbor regions around (regionX, regionY) are loaded
     * into memory, and mark all their foreignRefs to (uid, objID, regionID)
     * as stale. The save flow's serializer will then drop them and regenerate
     * fresh ones from the home mother's bbox (if the mother still exists and
     * extends into those neighbors).
     *
     * Critical: loads neighbors even if they don't currently have any refs
     * to this mother — this ensures the SAVE flow sees them in regionO2Data
     * and can re-serialize them with newly-injected cross-region refs from
     * a dirty NEW mother whose bbox extends into them.
     *
     * Called after any change to a mother that might affect its cross-region
     * footprint: add, move, rotate, isBig change, delete.
     */
    async _staleNeighborRefs(regionX, regionY, uid, objID, regionID) {
        const loadJobs = [];
        for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dz === 0) continue;
                const rx = regionX + dx;
                const ry = regionY + dz;
                if (rx < 0 || ry < 0 || rx > 255 || ry > 255) continue;
                loadJobs.push(this._ensureO2DataLoaded(rx, ry));
            }
        }
        await Promise.all(loadJobs);
        for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dz === 0) continue;
                const rx = regionX + dx;
                const ry = regionY + dz;
                if (rx < 0 || ry < 0 || rx > 255 || ry > 255) continue;
                const o2 = this.regionO2Data.get(`${rx},${ry}`);
                if (!o2) continue;
                markForeignRefsStale(o2, uid, objID, regionID);
            }
        }
    }

    /**
     * @deprecated V1 cross-region writer. Replaced by serializer auto-injection
     * + _staleNeighborRefs for cleanup. Kept as a no-op shim during the transition.
     */
    async _syncCrossRegionRefs({
        regionX,
        regionY,
        localX,
        localY,
        localZ,
        uid,
        objID,
        regionID,
        isBig,
        isStruct,
        lodGroup,
        yaw = 0,
        short0 = 0,
        isStatic = -1,
        boundingRadius,
    }) {
        // V2: cross-region writes are auto-generated by the serializer from
        // dirty mothers. Existing stale refs in neighbors are cleared here so
        // the serializer's regenerated set wins. The mother itself should
        // already be marked dirty by its caller (addMother / updateMother).
        await this._staleNeighborRefs(regionX, regionY, uid, objID, regionID);
    }

    async auditQueuedGhostObjects(options = {}) {
        const repair = Boolean(options.repair);
        await this.waitForPendingO2Purges();

        const checks = [...this._ghostAuditQueue.values()];
        const issues = [];
        let repairedEntries = 0;
        if (checks.length === 0) return { checked: 0, clean: 0, issues, repairedEntries };

        for (const item of checks) {
            const homeRx = regionXFromID(item.regionID);
            const homeRy = regionYFromID(item.regionID);
            const purgeRadius = 3;
            const loadJobs = [];
            for (let dz = -purgeRadius; dz <= purgeRadius; dz++) {
                for (let dx = -purgeRadius; dx <= purgeRadius; dx++) {
                    const rx = homeRx + dx;
                    const ry = homeRy + dz;
                    if (rx < 0 || ry < 0 || rx > 255 || ry > 255) continue;
                    loadJobs.push(this._ensureO2DataLoaded(rx, ry));
                }
            }
            await Promise.all(loadJobs);

            const hits = [];
            for (const [regionKey, o2Data] of this.regionO2Data) {
                const matches = o2Data.entries.filter(
                    (entry) =>
                        entry.uid === item.uid && entry.objID === item.objID && entry.regionID === item.regionID,
                );
                if (matches.length === 0) continue;
                hits.push({
                    regionKey,
                    entries: matches.length,
                    blocks: [...new Set(matches.map((entry) => `${entry.xBlock},${entry.zBlock}`))],
                });
            }

            if (hits.length > 0) {
                issues.push({ ...item, hits });

                if (repair) {
                    for (const hit of hits) {
                        const o2Data = this.regionO2Data.get(hit.regionKey);
                        if (!o2Data) continue;
                        // V2 repair: if this region IS the home (regionID matches
                        // its fileRegionID), remove the mother. Otherwise mark
                        // foreignRefs stale.
                        if (o2Data.fileRegionID === item.regionID) {
                            if (o2Data.mothers.has(item.uid)) {
                                removeMother(o2Data, item.uid);
                                repairedEntries += hit.entries;
                            }
                        } else {
                            const n = markForeignRefsStale(o2Data, item.uid, item.objID, item.regionID);
                            if (n > 0) repairedEntries += n;
                        }
                    }
                }
            }
        }

        return { checked: checks.length, clean: checks.length - issues.length, issues, repairedEntries };
    }

    clearGhostAuditQueue() {
        this._ghostAuditQueue.clear();
    }

    /**
     * Delete an object from the O2 data.
     * Awaits the cross-region purge so the next save definitely writes clean
     * neighbor .o2 files.
     *
     * Returns a copy of the removed record for restoreDeletedObject (undo),
     * or null when there was none.
     */
    async deleteObjectFromO2(obj) {
        // A move into a region that was still loading lands its record there
        // only when that load finishes; delete it from where it ends up.
        await this._drainPendingO2Jobs();
        const { uid, objID, regionID, regionKey } = obj.userData;

        // userData.regionKey points to the object's HOME region, which may not be
        // currently loaded (big objects overflow into neighbors — you can click
        // a mesh rendered in region A whose home .o2 is in region B). Force-load
        // the home .o2 so we can resolve homeRegionID and write the edit to disk.
        let o2Data = this.regionO2Data.get(regionKey);
        if (!o2Data) {
            const [rxStr, ryStr] = regionKey.split(',');
            o2Data = await this._ensureO2DataLoaded(parseInt(rxStr, 10), parseInt(ryStr, 10));
        }
        if (!o2Data) return null;

        // V2: lookup directly in the mothers Map (uid is unique per region).
        const mother = o2Data.mothers.get(uid);
        const homeRegionID = mother ? mother.regionID : null;
        let removed = null;
        if (mother && (objID == null || mother.objID === objID) &&
            (regionID == null || mother.regionID === regionID)) {
            removed = {
                ...mother,
                position: { ...mother.position },
                originalCells: mother.originalCells ? mother.originalCells.map((c) => [...c]) : null,
            };
            removeMother(o2Data, uid);
            // Never hand this uid out again this session: a new object taking
            // it matches the ghost-audit entry queued below, and the save's
            // repair deleted it.
            this._bumpUidHighWater(o2Data.fileRegionID, uid);
        }

        if (homeRegionID != null) this.objectOwnership.delete(objectIdentityKey(homeRegionID, uid, objID));

        await this._purgeStaleCopies(uid, objID, homeRegionID, regionKey);
        this._queueGhostAudit(uid, objID, homeRegionID, regionKey);
        return removed;
    }

    /**
     * Undo of deleteObjectFromO2: put the record back in its home region and
     * drop the ghost-audit entry the delete queued — the save's repair would
     * otherwise delete it again. The record comes back dirty, with the mesh's
     * radius, so the save re-injects the neighbour copies the delete purged.
     */
    restoreDeletedObject(obj, motherBackup) {
        if (!motherBackup) return;
        const { uid, objID, regionID } = motherBackup;
        this._ghostAuditQueue.delete(objectIdentityKey(regionID, uid, objID));

        const homeKey = regionKeyFromID(regionID);
        const [rx, ry] = homeKey.split(',').map(Number);
        const o2Data = this._getOrCreateO2Sync(rx, ry);
        // Once a save cleared the ghost queue, an object migrating in may have
        // kept this uid; the restored record then takes a fresh one.
        let restoredUid = uid;
        const clash = o2Data.mothers.get(uid);
        if (clash && (clash.objID !== objID || clash.regionID !== regionID)) {
            restoredUid = this._generateUID(o2Data);
            obj.userData.uid = restoredUid;
        }
        addMother(o2Data, {
            ...motherBackup,
            uid: restoredUid,
            boundingRadius: this._getObjBoundingRadius(obj),
        });

        let containerKey = homeKey;
        for (const [key, group] of this.regionObjects) {
            if (group === obj.parent) containerKey = key;
        }
        this.objectOwnership.set(objectIdentityKey(regionID, restoredUid, objID), containerKey);
        this._trackO2Purge(this._staleNeighborRefs(rx, ry, restoredUid, objID, regionID));
    }

    _bumpUidHighWater(fileRegionID, uid) {
        if (fileRegionID == null) return;
        if (uid > (this._uidHighWater.get(fileRegionID) || 0)) this._uidHighWater.set(fileRegionID, uid);
    }

    /** Whether a record migrating into `o2Data` has to give up its uid there. */
    _uidTakenIn(o2Data, uid, objID) {
        return (
            o2Data.mothers.has(uid) ||
            this._ghostAuditQueue.has(objectIdentityKey(o2Data.fileRegionID, uid, objID))
        );
    }

    /**
     * Generate a unique UID for a new object in a region's O2 data.
     * UIDs are uint16. Returns one above both the highest uid in the region
     * and the highest uid this session freed there (deleted or moved away),
     * or searches for gaps on overflow.
     */
    _generateUID(o2Data) {
        // V2: UIDs are unique per region in o2Data.mothers (keyed by uid).
        const fileRegionID = o2Data.fileRegionID;
        let maxUID = this._uidHighWater.get(fileRegionID) || 0;
        for (const uid of o2Data.mothers.keys()) {
            if (uid > maxUID) maxUID = uid;
        }
        if (maxUID < 0xffff) {
            this._bumpUidHighWater(fileRegionID, maxUID + 1);
            return maxUID + 1;
        }
        // Overflow (uint16 range): find first unused UID, skipping the ones a
        // queued ghost audit would delete again.
        const queued = new Set();
        for (const item of this._ghostAuditQueue.values()) {
            if (item.regionID === fileRegionID) queued.add(item.uid);
        }
        for (let uid = 1; uid <= 0xffff; uid++) {
            if (!o2Data.mothers.has(uid) && !queued.has(uid)) return uid;
        }
        throw new Error('No available UIDs in region');
    }

    /** Get the bounding radius of a Three.js object (Mesh or Group). */
    _getObjBoundingRadius(obj) {
        let radius = 0;
        obj.traverse((child) => {
            if (child.isMesh && child.geometry) {
                if (!child.geometry.boundingSphere) child.geometry.computeBoundingSphere();
                if (child.geometry.boundingSphere) {
                    radius = Math.max(radius, child.geometry.boundingSphere.radius);
                }
            }
        });
        return radius;
    }

    /**
     * Look up an existing entry with the same objID across all loaded regions.
     * Returns { isBig, isStruct, lodGroup } or null if not found.
     */
    _lookupObjDefaults(objID) {
        // V2: scan mothers across all loaded regions.
        for (const o2Data of this.regionO2Data.values()) {
            for (const mother of o2Data.mothers.values()) {
                if (mother.objID === objID) {
                    return {
                        isBig: mother.isBig,
                        isStruct: mother.isStruct,
                        lodGroup: mother.lodGroup,
                    };
                }
            }
        }
        return null;
    }

    /**
     * Add a new object to the scene and O2 data.
     * Returns the created Three.js mesh/group for auto-selection.
     */
    async addObject(objID, worldPos, regionX, regionY, worldOffsetX, worldOffsetZ) {
        const key = `${regionX},${regionY}`;

        // Get or create O2 data for this region.
        //
        // _ensureO2DataLoaded first: falling straight through to an EMPTY
        // o2Data whenever the region wasn't in memory meant that dropping one
        // object into a region loaded a blank file, and the save then wrote
        // that blank file over every object the region already had. Only
        // synthesize an empty one when there is genuinely no .o2 on disk (a
        // read that failed for another reason leaves it pending, and the save
        // retries it rather than overwrite the file).
        let o2Data = await this._ensureO2DataLoaded(regionX, regionY);
        if (!o2Data) o2Data = this._getOrCreateO2Sync(regionX, regionY);

        // Load geometry (retry in case it was previously marked as failed)
        const meshes = await this.retryObject(objID);
        if (!meshes) throw new Error(`Failed to load object ${objID}`);

        // Preload materials
        for (const m of meshes) {
            if (m.ddjPath && !this._materialCache.has(m.ddjPath)) {
                await this._getMaterial(m.ddjPath);
            }
        }

        // Preload particle meshes (fire, etc.)
        const particleFx = this._particleCache.get(objID);
        if (particleFx) {
            for (const fx of particleFx) {
                if (fx.meshPaths) {
                    await Promise.all(fx.meshPaths.map((mp) => this._loadParticleMesh(mp)));
                }
            }
        }

        // Generate UID
        const uid = this._generateUID(o2Data);

        // Convert world → local coords (X mirrored)
        const localX = worldOffsetX + REGION_SIZE / 2 - worldPos.x;
        const localY = worldPos.y;
        const localZ = worldPos.z - worldOffsetZ + REGION_SIZE / 2;

        // Look up field defaults from existing entries with the same objID
        const defaults = this._lookupObjDefaults(objID);

        let isBig, isStruct, lodGroup;
        if (defaults) {
            isBig = defaults.isBig;
            isStruct = defaults.isStruct;
            lodGroup = defaults.lodGroup;
        } else {
            const objInfo = this.objectInfoMap.get(objID);
            const path = objInfo?.path?.toLowerCase().replace(/\\/g, '/') ?? '';

            // LOD 3 = ground decoration (grass, flowers, weeds, herbage, bushes, low branches).
            // Everything else stays on the default LOD 2. (LOD 0 and 1 are never used by vSRO.)
            const isFoliage =
                /\/grass\//.test(path) ||
                /\/flower\//.test(path) ||
                /(weed|herbage|barley|branch|bush)/.test(path);
            lodGroup = isFoliage ? 3 : 2;

            // isBig=1 forces the engine to place the object across a 3×3 block grid instead of
            // a single block. Reserved for very large landmarks (cliffs, castle walls, scarps).
            // Detect either from a huge bounding sphere or from known big-asset path patterns.
            isBig = 0;
            for (const m of meshes) {
                if (m.geometry.boundingSphere && m.geometry.boundingSphere.radius > 200) {
                    isBig = 1;
                    break;
                }
            }
            if (!isBig && /(cliff|castle_wall|caswall|scarp|seventop)/.test(path)) {
                isBig = 1;
            }

            // isStruct (byte +0x1B, bit 0) makes the CLIENT skip the object (SWorld, FLAG_SKIP):
            // it is for the structures the server spawns itself, whose static copy must not be
            // drawn as well. Stock vSRO sets it on 174 of 151k entries, only these assets
            // (fortress HQ, defensive positions, guard towers, barricades, fort stones, big
            // gates, Togui doors); the 2558 other guild/togui entries (walls, parts) do not have it.
            isStruct = isServerSpawnedStructure(path) ? 1 : 0;
        }

        const regionID = (regionY << 8) | regionX;

        // Compute bounding radius from loaded geometry
        let boundingRadius = 0;
        for (const m of meshes) {
            if (m.geometry.boundingSphere) {
                boundingRadius = Math.max(boundingRadius, m.geometry.boundingSphere.radius);
            } else {
                m.geometry.computeBoundingSphere();
                if (m.geometry.boundingSphere) {
                    boundingRadius = Math.max(boundingRadius, m.geometry.boundingSphere.radius);
                }
            }
        }

        // V2: add as a mother. The serializer will compute cell coverage
        // (bbox + 3x3 min) and inject cross-region refs at save time.
        addMother(o2Data, {
            objID,
            uid,
            regionID,
            position: { x: localX, y: localY, z: localZ },
            yaw: 0,
            isStatic: -1,
            isBig,
            isStruct,
            short0: 0,
            lodGroup,
            boundingRadius,
        });

        // V2: pre-load 3x3 neighbors so the save flow can see them and
        // serialize fresh cross-region refs into any whose grid the bbox
        // touches. Fire-and-forget; the save flow awaits via
        // waitForPendingO2Purges() before serializing.
        this._trackO2Purge(this._staleNeighborRefs(regionX, regionY, uid, objID, regionID));

        // Create Three.js mesh
        let target;
        if (meshes.length === 1) {
            const m = meshes[0];
            const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
            target = new THREE.Mesh(m.geometry, material);
        } else {
            target = new THREE.Group();
            for (const m of meshes) {
                const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                target.add(new THREE.Mesh(m.geometry, material));
            }
        }

        target.position.copy(worldPos);
        // Mirror X to match terrain's geometry.scale(-1,1,1)
        target.scale.x = -1;
        target.rotation.y = 0;
        target.userData = { objID, uid, regionID, regionKey: key, worldOffsetX, worldOffsetZ };
        this._attachParticles(target, objID);

        // Get or create region group
        let group = this.regionObjects.get(key);
        if (!group) {
            group = new THREE.Group();
            group.name = `objects_${regionX}_${regionY}`;
            this.scene.add(group);
            this.regionObjects.set(key, group);
        }

        group.add(target);
        this.objectOwnership.set(objectIdentityKey(regionID, uid, objID), key);
        return target;
    }

    /**
     * Spawn 3D objects from already-stored regionO2Data (no disk read).
     * Used after copying a region's o2Data into regionO2Data.
     */
    async spawnRegionObjectsFromData(regionX, regionY, worldOffsetX, worldOffsetZ) {
        const key = `${regionX},${regionY}`;

        // Remove existing 3D objects if present.
        // Release any ownership this region held so the rebuild below can
        // re-claim the same objects (or decide to skip if someone else owns).
        const existingGroup = this.regionObjects.get(key);
        if (existingGroup) {
            this.scene.remove(existingGroup);
            this.regionObjects.delete(key);
        }
        for (const [ok, rk] of this.objectOwnership) {
            if (rk === key) this.objectOwnership.delete(ok);
        }

        const o2Data = this.regionO2Data.get(key);
        if (!o2Data) return;

        const uniqueObjects = getUniqueObjects(o2Data);
        if (uniqueObjects.length === 0) return;

        const group = new THREE.Group();
        group.name = `objects_${regionX}_${regionY}`;
        group.userData = { regionKey: key, regionX, regionY, worldOffsetX, worldOffsetZ };

        const uniqueObjIDs = [...new Set(uniqueObjects.map((o) => o.objID))];
        await Promise.all(uniqueObjIDs.map((id) => this.getObject(id)));

        const ddjPaths = new Set();
        for (const id of uniqueObjIDs) {
            const meshes = this.objectCache.get(id);
            if (!meshes) continue;
            for (const m of meshes) {
                if (m.ddjPath) ddjPaths.add(m.ddjPath);
            }
            const particleFx = this._particleCache.get(id);
            if (particleFx) {
                for (const fx of particleFx) {
                    for (const tp of fx.texturePaths) {
                        if (tp) ddjPaths.add(tp);
                    }
                }
            }
        }
        await Promise.all([...ddjPaths].map((p) => this._getMaterial(p)));

        const particleMeshPaths = new Set();
        for (const id of uniqueObjIDs) {
            const particleFx = this._particleCache.get(id);
            if (particleFx) {
                for (const fx of particleFx) {
                    if (fx.meshPaths) {
                        for (const mp of fx.meshPaths) particleMeshPaths.add(mp);
                    }
                }
            }
        }
        await Promise.all([...particleMeshPaths].map((p) => this._loadParticleMesh(p)));

        let placedCount = 0;
        for (const obj of uniqueObjects) {
            const ownKey = objectIdentityKey(obj.regionID, obj.uid, obj.objID);
            if (this.objectOwnership.has(ownKey)) continue;

            const meshes = this.objectCache.get(obj.objID);
            if (!meshes) continue;

            this.objectOwnership.set(ownKey, key);

            let target;
            if (meshes.length === 1) {
                const m = meshes[0];
                const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                target = new THREE.Mesh(m.geometry, material);
            } else {
                target = new THREE.Group();
                for (const m of meshes) {
                    const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                    target.add(new THREE.Mesh(m.geometry, material));
                }
            }

            const homeRx = regionXFromID(obj.regionID);
            const homeRy = regionYFromID(obj.regionID);
            const homeKey = `${homeRx},${homeRy}`;
            const homeWorldOffsetX = worldOffsetX - (homeRx - regionX) * REGION_SIZE;
            const homeWorldOffsetZ = worldOffsetZ + (homeRy - regionY) * REGION_SIZE;

            target.position.set(
                homeWorldOffsetX + REGION_SIZE / 2 - obj.position.x,
                obj.position.y,
                homeWorldOffsetZ - REGION_SIZE / 2 + obj.position.z,
            );
            // Mirror X to match terrain's geometry.scale(-1,1,1)
            target.scale.x = -1;
            target.rotation.y = obj.yaw;
            target.userData = {
                objID: obj.objID,
                uid: obj.uid,
                regionID: obj.regionID,
                short0: obj.short0 ?? 0,
                regionKey: homeKey,
                worldOffsetX: homeWorldOffsetX,
                worldOffsetZ: homeWorldOffsetZ,
            };

            this._attachParticles(target, obj.objID);

            group.add(target);
            placedCount++;
        }

        if (placedCount > 0) {
            this.scene.add(group);
            this.regionObjects.set(key, group);
            console.log(`[O2 Copy] ${regionX},${regionY}: ${placedCount} placed`);
        }
    }

    /**
     * Drop a region's o2Data, giving the owner a chance to keep it.
     *
     * Every eviction path used to just delete the entry, so a region edited
     * without its terrain ever being loaded (a paste, a cross-region purge)
     * lost those edits with no trace. `onO2Evicted` is wired by the region
     * loader to park anything dirty in `_preservedRegions`.
     */
    _evictO2Data(key) {
        const o2Data = this.regionO2Data.get(key);
        // A stand-in still waiting for its disk objects stays: the pending read
        // merges into it and the save must see it to wait for that.
        if (o2Data?._diskMergePending) return;
        this.regionO2Data.delete(key);
        if (o2Data && this.onO2Evicted) this.onO2Evicted(key, o2Data);
    }

    unloadRegionObjects(regionX, regionY) {
        const key = `${regionX},${regionY}`;
        const group = this.regionObjects.get(key);
        if (!group) {
            // Keep ownership/o2Data consistent even if no rendered group existed.
            this._evictO2Data(key);
            return;
        }

        // Collect objects this region was rendering so we can try to hand them
        // off to another loaded region that holds a copy.
        const orphaned = [];
        for (const [ownKey, regionKey] of this.objectOwnership) {
            if (regionKey === key) orphaned.push(ownKey);
        }
        for (const ownKey of orphaned) this.objectOwnership.delete(ownKey);

        this.scene.remove(group);
        this.regionObjects.delete(key);
        this._evictO2Data(key);

        for (const ownKey of orphaned) {
            const [homeRegionID, uid, objID] = ownKey.split('_').map(Number);
            this._tryAdoptObject(homeRegionID, uid, objID);
        }
    }

    /**
     * When a region unloads, scan other loaded regions' .o2 data for a copy
     * of this object. If found, render the object under that region's group
     * using its local coords. This keeps cross-region objects visible as long
     * as any region that holds a copy is still loaded.
     */
    _tryAdoptObject(homeRegionID, uid, objID) {
        for (const [adopterKey, o2Data] of this.regionO2Data) {
            if (!this.regionObjects.has(adopterKey)) continue; // must have a live group

            // Match on (regionID, uid, objID) — the unique world-object identity.
            //
            // Read mothers/foreignRefs directly rather than o2Data.entries:
            // `entries` is a compat GETTER that rebuilds the whole flattened
            // array on every access. This runs once per orphaned object per
            // candidate region, so with a large load radius one region unload
            // was synthesizing tens of millions of objects — a multi-second
            // freeze every time you flew far enough for a region to drop.
            const mother = o2Data.mothers.get(uid);
            let entry =
                mother && mother.objID === objID && mother.regionID === homeRegionID ? mother : null;
            if (!entry) {
                entry = o2Data.foreignRefs.find(
                    (r) => r.uid === uid && r.objID === objID && r.regionID === homeRegionID,
                );
            }
            if (!entry) continue;

            const meshes = this.objectCache.get(objID);
            if (!meshes) return; // can't render without geometry; give up

            const group = this.regionObjects.get(adopterKey);
            const [adRegionX, adRegionY] = adopterKey.split(',').map(Number);
            // Container's worldOffsets (the adopter group's own frame).
            const containerWorldOffsetX = group.userData?.worldOffsetX;
            const containerWorldOffsetZ = group.userData?.worldOffsetZ;
            if (containerWorldOffsetX === undefined || containerWorldOffsetZ === undefined) return;

            // Entry positions are in HOME region's local frame, so we render
            // using home's worldOffset regardless of which container adopts.
            const homeRx = regionXFromID(homeRegionID);
            const homeRy = regionYFromID(homeRegionID);
            const homeKey = `${homeRx},${homeRy}`;
            const homeWorldOffsetX = containerWorldOffsetX - (homeRx - adRegionX) * REGION_SIZE;
            const homeWorldOffsetZ = containerWorldOffsetZ + (homeRy - adRegionY) * REGION_SIZE;

            let target;
            if (meshes.length === 1) {
                const m = meshes[0];
                const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                target = new THREE.Mesh(m.geometry, material);
            } else {
                target = new THREE.Group();
                for (const m of meshes) {
                    const material = this._materialCache.get(m.ddjPath) || this.fallbackMaterial;
                    target.add(new THREE.Mesh(m.geometry, material));
                }
            }

            target.position.set(
                homeWorldOffsetX + REGION_SIZE / 2 - entry.position.x,
                entry.position.y,
                homeWorldOffsetZ - REGION_SIZE / 2 + entry.position.z,
            );
            target.scale.x = -1;
            target.rotation.y = entry.yaw;
            target.userData = {
                objID,
                uid,
                regionID: homeRegionID,
                short0: entry.short0 ?? 0,
                regionKey: homeKey,
                worldOffsetX: homeWorldOffsetX,
                worldOffsetZ: homeWorldOffsetZ,
            };

            this._attachParticles(target, objID);
            group.add(target);
            this.objectOwnership.set(objectIdentityKey(homeRegionID, uid, objID), adopterKey);
            return;
        }
    }

    unloadFarObjects(centerX, centerY, maxDistance = 8) {
        for (const [key] of this.regionObjects) {
            const [rx, ry] = key.split(',').map(Number);
            const dist = Math.max(Math.abs(rx - centerX), Math.abs(ry - centerY));
            if (dist > maxDistance) {
                this.unloadRegionObjects(rx, ry);
            }
        }
    }
}
