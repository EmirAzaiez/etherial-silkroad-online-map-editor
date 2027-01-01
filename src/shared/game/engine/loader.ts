// @ts-nocheck
import * as THREE from 'three';
import { parseMFO } from '@/shared/game/parsers/mfo';
import { parseMesh, extractTextureIdMap } from '@/shared/game/parsers/mesh';
import { parseTile2D } from '@/shared/game/parsers/tile2d';
import { parseDDJ } from '@/shared/game/parsers/ddj';
import { parseEnvironment } from '@/shared/game/parsers/environment';
import { parseO2, createEmptyO2Data, cloneO2DataForRegion, adoptWrittenO2 } from '@/shared/game/parsers/o2';
import {
    parseRefRegion,
    serializeRefRegion,
    createDefaultEntry,
    describeRegionIDs,
    dropRegionsInactiveInMfo,
} from '@/shared/game/parsers/refregion';
import { parseRegionCode } from '@/shared/game/parsers/regioncode';
import { parseEffectEnvSnd } from '@/shared/game/parsers/effectenvsnd';
import { decodeTextFile, defaultTextFileFormat, encodeTextFile } from '@/shared/game/parsers/text-codec';
import { parseRegionInfo } from '@/shared/game/parsers/regioninfo';
import { parseNVM } from '@/shared/game/parsers/serialize-nvm';
// The .m/.o2/.t writers run in this tab. serializeRegions() drives them off the
// staging blobs + o2 manifest gathered below; those two carry no format
// knowledge and stay as the marshalling layer between editor state and writers.
import { shouldSerializeRegion } from '@/shared/game/parsers/serialize-o2';
import { parseT, createWhiteLightmap } from '@/shared/game/parsers/lightmap';
import { serializeRegions } from '@/shared/game/serializers/serialize-map';
import { encodeMeshStaging } from '@/shared/game/serializers/mesh-staging';
import { buildO2Manifest } from '@/shared/game/serializers/o2-manifest';
import { bakeLightmap, gatherOccludersAround } from './lightmap-baker';
import { DEFAULT_REGION_LOAD_RADIUS } from './constants';
import { createTerrainMesh, createTerrainMeshGPU, createWaterMesh } from './terrain';
import { ObjectLoader } from './objectloader';
import { FileSystemIndex } from './fsindex';
import {
    pickDirectory,
    getRootHandle,
    clearOutputHandle,
    joinPath,
    readBinary,
    readBinarySaved,
    readText,
    writeBinary,
    ensureDir,
    listDir,
    fileExists,
    fileExistsSaved,
} from './fs';

const REGION_SIZE = 1920;
const TILES = 96; // 6 blocks * 16 tiles
const TILE_PX = 8; // pixels per tile in the composite
const COMPOSITE_SIZE = TILES * TILE_PX; // 768
const NVM_TILE_COUNT = TILES * TILES;
import { TILE_FLAG_FORCE_WALKABLE } from '@/shared/game/nvm/nvm-slope';

/** Private ArrayBuffer copy of written bytes (ArrayBuffer or typed-array view). */
function toOwnedArrayBuffer(data) {
    if (data instanceof ArrayBuffer) return data.slice(0);
    if (ArrayBuffer.isView(data)) {
        return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    }
    return data;
}

function initializeNvmWalkability(nvmData, forcedTiles = null) {
    const forcedWalkable = new Set(forcedTiles || []);
    if (nvmData.tileFlags) {
        for (let i = 0; i < NVM_TILE_COUNT; i++) {
            if ((nvmData.tileFlags[i] & TILE_FLAG_FORCE_WALKABLE) !== 0) forcedWalkable.add(i);
        }
    }

    nvmData.walkability = new Uint8Array(NVM_TILE_COUNT);
    for (let i = 0; i < NVM_TILE_COUNT; i++) {
        nvmData.walkability[i] = forcedWalkable.has(i) ? 2 : nvmData.cellIDs[i] < nvmData.openCellCount ? 1 : 0;
    }
    nvmData.forcedWalkable = forcedWalkable;
}

/**
 * Handles loading map data from the file system.
 * User selects the root directory containing both Map/ and Data/.
 */
function _disposeTerrainMaterial(mat) {
    if (mat.map) mat.map.dispose();
    // GPU shader terrain: dispose uniform textures
    if (mat.uniforms) {
        if (mat.uniforms.uTileTextures?.value) mat.uniforms.uTileTextures.value.dispose();
        if (mat.uniforms.uIndexMap?.value) mat.uniforms.uIndexMap.value.dispose();
        if (mat.uniforms.uBrightnessMap?.value) mat.uniforms.uBrightnessMap.value.dispose();
        if (mat.uniforms.uLightmap?.value) mat.uniforms.uLightmap.value.dispose();
    }
    mat.dispose();
}

export class MapLoader {
    constructor(scene) {
        this.scene = scene;
        this.mapInfo = null;
        this.rootDirPath = null;
        this.mapDirPath = null;
        this.dataDirPath = null;
        this.loadedRegions = new Map();
        this.loading = new Set();
        this.failedRegions = new Set();
        this._bounds = null;

        // Preserved data for visited-then-unloaded regions (for saving)
        // key: "x,y" → { meshData, o2Data }
        this._preservedRegions = new Map();

        this.objectLoader = new ObjectLoader(scene);
        // Last line of defence for unsaved object edits: the object loader drops
        // `regionO2Data` on every unload, including regions unloadFarRegions
        // never saw (a paste into a region whose terrain was never loaded).
        // Anything dirty gets parked in _preservedRegions instead of vanishing.
        this.objectLoader.onO2Evicted = (key, o2Data) => {
            if (!o2Data?.dirty) return;
            const existing = this._preservedRegions.get(key);
            if (existing) {
                if (!existing.o2Data) existing.o2Data = o2Data;
                return;
            }
            this._preservedRegions.set(key, {
                meshData: null,
                o2Data,
                nvmData: null,
                lightmap: null,
            });
        };
        // ...and hand it back when the object loader needs that region's .o2
        // again (a move, a purge), instead of re-reading the older file. The
        // entry stays parked: it is the same object, and loadRegion restores it.
        this.objectLoader.reclaimPreservedO2 = (key) => this._preservedRegions.get(key)?.o2Data || null;
        this.dataIndex = null;
        this.environmentData = null;

        // Texture system
        this.tile2dTable = null; // array indexed by texture ID → { id, folder, filename }
        this.tile2dDirPath = null; // path to Map/Tile2D/
        this._textureCanvasCache = new Map(); // filename → offscreen Canvas


        // RefRegion data
        this.refRegionData = null; // { headerLines, entries: Map<wRegionID, entry> }
        this._refRegionDeleted = []; // entries removed (for SQL generation)
        // wRegionIDs whose row was added/changed/removed since the last _RefRegion
        // sync; pushed to the local snapshot after a map save (refregion-sync).
        this._refRegionChanged = new Set();

        // How each whole-file text table was stored (encoding, BOM, EOL), so
        // saves write it back the same way instead of as UTF-8 (text-codec.ts).
        this.textFileFormats = {};
        this.effectEnvSndText = null; // raw effectenvsnd.txt, base for block-preserving saves

        // RegionCode + EffectEnvSnd data (for RegionSound editor)
        this.regionCodeData = null; // { headerLines, entries: Map<regionID, {service, regionID, codeName, soundRef}> }
        this.effectEnvSndData = null; // Map<string, {name, music, periods[]}>
        this.regionInfoData = null; // { zones: Array<{ type, name, folder, regions[] }> }

        // Shared minimap composite cache (built once, reused by all editors).
        // Map<boundsKey, { image, minX, maxX, minZ, maxZ }> to avoid evictions
        // when callers request different bounds (panel = full grid, editors = tight).
        this._minimapCache = new Map();
        this._minimapCachePromises = new Map();

        // Copied .t (lightmap) files: key "x,y" → ArrayBuffer
        this._copiedTFiles = new Map();

        // NVM regen targets driven by MFO toggles. Mesh data isn't dirty so
        // the normal dirty path misses them.
        this._mfoNvmDirty = new Set();

        // Regions that came back from a regen with no .nvm. They get ONE
        // automatic retry on the next save (see saveAll) — a region listed here
        // has already had its retry, so it won't force an NVM pass forever.
        this._nvmFailedOnce = new Set();

        // Last save's disconnected-bridge diagnostics (consumed by the map overlay
        // to draw warning markers). [{rx,ry,posX,posZ,reason,objID,uid,...}]
        this.bridgeWarnings = [];
    }

    markRegionMfoChanged(rx, ry) {
        // The MFO flag also decides whether the region's refregion row is
        // written at all (dropRegionsInactiveInMfo), so re-sync that row too.
        if (rx >= 0 && ry >= 0 && rx <= 0xff && ry <= 0x7f) this.markRefRegionChanged((ry << 8) | rx);
        const push = (x, y) => {
            if (x < 0 || y < 0 || x > 0xFF || y > 0xFF) return;
            this._mfoNvmDirty.add(`${x},${y}`);
        };
        push(rx, ry);
        push(rx + 1, ry);
        push(rx - 1, ry);
        push(rx, ry + 1);
        push(rx, ry - 1);
    }

    /**
     * Get or build a shared minimap composite image.
     * Cached so all editors (RefRegion, RegionSound, Music) reuse it.
     * @param {number} minX @param {number} maxX @param {number} minZ @param {number} maxZ
     * @returns {Promise<ImageBitmap|null>}
     */
    getMinimapComposite(minX, maxX, minZ, maxZ) {
        const key = `${minX},${maxX},${minZ},${maxZ}`;
        const cached = this._minimapCache.get(key);
        if (cached) return Promise.resolve(cached.image);

        const inflight = this._minimapCachePromises.get(key);
        if (inflight) return inflight;

        const promise = this._buildMinimapComposite(minX, maxX, minZ, maxZ).then((img) => {
            this._minimapCachePromises.delete(key);
            return img;
        });
        this._minimapCachePromises.set(key, promise);
        return promise;
    }

    async _buildMinimapComposite(minX, maxX, minZ, maxZ) {
        const dirPath = joinPath(this.rootDirPath, 'Media', 'minimap');
        let files = [];
        try {
            const entries = await listDir(dirPath);
            for (const entry of entries) {
                if (!entry.isFile) continue;
                const match = entry.name.match(/^(\d+)x(\d+)\.ddj$/i);
                if (!match) continue;
                const rx = parseInt(match[1]);
                const ry = parseInt(match[2]);
                if (rx < minX || rx > maxX || ry < minZ || ry > maxZ) continue;
                files.push({ rx, ry, name: entry.name });
            }
        } catch (err) {
            console.warn('[Minimap] Failed to scan minimap dir:', err.message);
            return null;
        }
        if (files.length === 0) return null;

        const TILE = 16;
        const compW = (maxX - minX + 1) * TILE;
        const compH = (maxZ - minZ + 1) * TILE;
        const compCanvas = document.createElement('canvas');
        compCanvas.width = compW;
        compCanvas.height = compH;
        const compCtx = compCanvas.getContext('2d');
        compCtx.imageSmoothingEnabled = true;
        compCtx.imageSmoothingQuality = 'high';

        const BATCH_SIZE = 30;
        let loaded = 0;
        for (let i = 0; i < files.length; i += BATCH_SIZE) {
            const chunk = files.slice(i, i + BATCH_SIZE);
            const results = await Promise.allSettled(
                chunk.map(async ({ rx, ry, name }) => {
                    const buffer = await readBinary(joinPath(dirPath, name));
                    const { width, height, rgba } = parseDDJ(buffer);
                    const imageData = new ImageData(
                        new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength),
                        width,
                        height,
                    );
                    const bitmap = await createImageBitmap(imageData);
                    return { rx, ry, bitmap };
                }),
            );

            for (const r of results) {
                if (r.status !== 'fulfilled') continue;
                const { rx, ry, bitmap } = r.value;
                const px = (rx - minX) * TILE;
                const py = (maxZ - ry) * TILE;
                compCtx.drawImage(bitmap, px, py, TILE, TILE);
                bitmap.close();
                loaded++;
            }
        }

        if (loaded === 0) {
            console.warn('[Minimap] No minimap textures were loaded from Media/minimap');
            return null;
        }

        const image = await createImageBitmap(compCanvas);
        const key = `${minX},${maxX},${minZ},${maxZ}`;
        this._minimapCache.set(key, { image, minX, maxX, minZ, maxZ });
        console.log(`[Minimap] Built composite: ${loaded} tiles (bounds ${key}, cached)`);
        return image;
    }

    /**
     * Generate a default full-white .t (lightmap) file buffer.
     * Format: JMXVMAPT1001 signature + 96×96 lightmap (0xFF) + DDS DXT1 512×512 (white).
     */
    _generateDefaultTBuffer() {
        const totalSize = 140436;
        const buf = new ArrayBuffer(totalSize);
        const view = new DataView(buf);
        const bytes = new Uint8Array(buf);

        const sig = [0x4a, 0x4d, 0x58, 0x56, 0x4d, 0x41, 0x50, 0x54, 0x31, 0x30, 0x30, 0x31];
        for (let i = 0; i < 12; i++) bytes[i] = sig[i];

        bytes.fill(0xff, 12, 12 + 9216);

        const off = 12 + 9216;
        view.setUint32(off, 131208, true);
        view.setUint32(off + 4, 3, true);

        const ddsOff = off + 8;
        bytes[ddsOff] = 0x44;
        bytes[ddsOff + 1] = 0x44;
        bytes[ddsOff + 2] = 0x53;
        bytes[ddsOff + 3] = 0x20;

        const h = ddsOff + 4;
        view.setUint32(h, 124, true);
        view.setUint32(h + 4, 0x1007, true);
        view.setUint32(h + 8, 512, true);
        view.setUint32(h + 12, 512, true);
        view.setUint32(h + 16, 131072, true);

        const pf = h + 72;
        view.setUint32(pf, 32, true);
        view.setUint32(pf + 4, 0x4, true);
        bytes[pf + 8] = 0x44;
        bytes[pf + 9] = 0x58;
        bytes[pf + 10] = 0x54;
        bytes[pf + 11] = 0x31;

        view.setUint32(h + 104, 0x1000, true);

        const pixelStart = ddsOff + 128;
        for (let i = 0; i < 16384; i++) {
            const bo = pixelStart + i * 8;
            view.setUint16(bo, 0xffff, true);
            view.setUint16(bo + 2, 0xffff, true);
        }

        return buf;
    }

    /**
     * Open the root directory containing Map/ and Data/.
     * @param {function} onProgress - Called during Data scan with (fileCount, dirCount)
     */
    async openRootDirectory(onProgress) {
        clearOutputHandle();

        // Skip picker if directory was already selected (e.g. from dashboard)
        if (getRootHandle()) {
            this.rootDirPath = '';
        } else {
            this.rootDirPath = await pickDirectory();
        }

        // License check removed — handled by server-side auth in web version

        this.mapDirPath = joinPath(this.rootDirPath, 'Map');
        this.dataDirPath = joinPath(this.rootDirPath, 'Data');

        // Read mapinfo.mfo
        const mfoPath = joinPath(this.mapDirPath, 'mapinfo.mfo');
        const mfoBuffer = await readBinary(mfoPath);
        this.mapInfo = parseMFO(mfoBuffer);

        // Precompute bounds
        const nonDungeon = this.mapInfo.regions.filter((r) => !r.isDungeon);
        this._bounds = {
            minX: Math.min(...nonDungeon.map((r) => r.x)),
            maxX: Math.max(...nonDungeon.map((r) => r.x)),
            minY: Math.min(...nonDungeon.map((r) => r.y)),
            maxY: Math.max(...nonDungeon.map((r) => r.y)),
        };
        this._bounds.centerX = Math.round((this._bounds.minX + this._bounds.maxX) / 2);
        this._bounds.centerY = Math.round((this._bounds.minY + this._bounds.maxY) / 2);

        // Parse tile2d.ifo (texture definition table)
        try {
            const tile2dPath = joinPath(this.mapDirPath, 'tile2d.ifo');
            const { text: tile2dText, format: tile2dFormat } = decodeTextFile(await readBinary(tile2dPath));
            this.textFileFormats.tile2d = tile2dFormat;
            this.tile2dTable = parseTile2D(tile2dText);
            this.tile2dDirPath = joinPath(this.mapDirPath, 'Tile2D');
            console.log(`[Tile2D] Loaded ${this.tile2dTable.filter(Boolean).length} texture entries`);
        } catch (err) {
            console.warn('[Tile2D] Could not load tile2d.ifo, textures disabled:', err);
        }

        // Parse environment.ifo (lighting profiles)
        try {
            const envPath = joinPath(this.mapDirPath, 'environment.ifo');
            const envBuffer = await readBinary(envPath);
            this.environmentData = parseEnvironment(envBuffer);
        } catch (err) {
            console.warn('[Env] Could not load environment.ifo:', err.message);
            this.environmentData = null;
        }

        // Load refregion.txt (non-fatal if absent)
        try {
            const refRegionPath = joinPath(
                this.rootDirPath,
                'Media',
                'server_dep',
                'silkroad',
                'textdata',
                'refregion.txt',
            );
            console.log(`[RefRegion] Trying path: ${refRegionPath}`);
            const { text: refRegionText, format } = decodeTextFile(await readBinary(refRegionPath), 'utf-8');
            this.textFileFormats.refRegion = format;
            this.refRegionData = parseRefRegion(refRegionText);
            this._refRegionDeleted = [];
            this._refRegionChanged = new Set();
            console.log(`[RefRegion] Loaded ${this.refRegionData.entries.size} entries`);
        } catch (err) {
            console.warn('[RefRegion] Could not load refregion.txt:', err.message);
            this.refRegionData = { headerLines: [], entries: new Map() };
            this.textFileFormats.refRegion = defaultTextFileFormat('utf-8');
            this._refRegionDeleted = [];
            this._refRegionChanged = new Set();
        }

        // Load regioncode.txt (non-fatal if absent)
        try {
            const regionCodePath = joinPath(
                this.rootDirPath,
                'Media',
                'server_dep',
                'silkroad',
                'textdata',
                'regioncode.txt',
            );
            const { text: regionCodeText, format } = decodeTextFile(await readBinary(regionCodePath));
            this.textFileFormats.regionCode = format;
            this.regionCodeData = parseRegionCode(regionCodeText);
            console.log(`[RegionCode] Loaded ${this.regionCodeData.entries.size} entries`);
        } catch (err) {
            console.warn('[RegionCode] Could not load regioncode.txt:', err.message);
            this.regionCodeData = { headerLines: [], entries: new Map() };
            this.textFileFormats.regionCode = defaultTextFileFormat();
        }

        // Load effectenvsnd.txt (non-fatal if absent)
        try {
            const sndPath = joinPath(
                this.rootDirPath,
                'Media',
                'server_dep',
                'silkroad',
                'textdata',
                'effectenvsnd.txt',
            );
            const { text: sndText, format } = decodeTextFile(await readBinary(sndPath));
            this.textFileFormats.effectEnvSnd = format;
            this.effectEnvSndText = sndText;
            this.effectEnvSndData = parseEffectEnvSnd(sndText);
            console.log(`[EffectEnvSnd] Loaded ${this.effectEnvSndData.size} sound profiles`);
        } catch (err) {
            console.warn('[EffectEnvSnd] Could not load effectenvsnd.txt:', err.message);
            this.effectEnvSndData = new Map();
            this.effectEnvSndText = null;
            this.textFileFormats.effectEnvSnd = defaultTextFileFormat();
        }

        // Load regioninfo.txt (non-fatal if absent)
        try {
            const regionInfoPath = joinPath(this.rootDirPath, 'Data', 'regioninfo.txt');
            const { text: riText, format } = decodeTextFile(await readBinary(regionInfoPath));
            this.textFileFormats.regionInfo = format;
            this.regionInfoData = parseRegionInfo(riText);
            console.log(`[RegionInfo] Loaded ${this.regionInfoData.zones.length} zones`);
        } catch (err) {
            console.warn('[RegionInfo] Could not load regioninfo.txt:', err.message);
            this.regionInfoData = { zones: [] };
            this.textFileFormats.regionInfo = defaultTextFileFormat();
        }

        // Build Data/ file index (case-insensitive resolution)
        this.dataIndex = new FileSystemIndex();
        await this.dataIndex.scan(this.dataDirPath, '', onProgress);
        console.log(`[Index] Data/ indexed: ${this.dataIndex.fileCount} files, ${this.dataIndex.dirCount} dirs`);

        // Also index Particles/ for EFP effect textures
        const particlesDir = joinPath(this.rootDirPath, 'Particles');
        try {
            await this.dataIndex.scan(particlesDir, 'particles', onProgress);
            console.log(`[Index] Particles/ added: ${this.dataIndex.fileCount} total files`);
        } catch {
            // Particles directory may not exist
        }

        // Initialize object loader with the index
        await this.objectLoader.init(this.mapDirPath, this.dataIndex);

        // Reset the in-memory object metadata cache whenever a new project is opened.
        const { clearObjectCache } = await import('@/shared/game/engine/object-cache');
        clearObjectCache();

        console.log(`Map loaded: ${this.mapInfo.activeCount} active regions`);
        return this.mapInfo;
    }

    /**
     * Scan Map/ subdirectories for .m, .o2, .nvm files.
     * @returns {{ m: Set<string>, o2: Set<string>, nvm: Set<string> }} Sets of "x,y" keys
     */
    async scanMapFiles() {
        const result = { m: new Set(), o2: new Set(), nvm: new Set() };

        const topEntries = await listDir(this.mapDirPath);
        for (const entry of topEntries) {
            if (!entry.isDirectory) continue;
            const y = parseInt(entry.name);
            if (isNaN(y)) continue;

            const subEntries = await listDir(joinPath(this.mapDirPath, entry.name));
            for (const sub of subEntries) {
                if (!sub.isFile) continue;
                const dot = sub.name.lastIndexOf('.');
                if (dot < 0) continue;
                const ext = sub.name.slice(dot + 1).toLowerCase();
                const x = parseInt(sub.name.slice(0, dot));
                if (isNaN(x)) continue;

                if (ext === 'm') result.m.add(`${x},${y}`);
                else if (ext === 'o2') result.o2.add(`${x},${y}`);
                else if (ext === 'nvm') result.nvm.add(`${x},${y}`);
            }
        }

        console.log(`[Scan] .m=${result.m.size}, .o2=${result.o2.size}, .nvm=${result.nvm.size}`);
        return result;
    }

    regionWorldOffset(x, y) {
        const { centerX, centerY } = this._bounds;
        return {
            worldX: -(x - centerX) * REGION_SIZE,
            worldZ: (y - centerY) * REGION_SIZE,
        };
    }

    // ─── Texture Loading ───

    /**
     * Load and decode a single DDJ tile texture, returning a cached canvas.
     */
    async _loadTileTexture(filename) {
        if (this._textureCanvasCache.has(filename)) return this._textureCanvasCache.get(filename);
        if (!this.tile2dDirPath) return null;

        try {
            const filePath = joinPath(this.tile2dDirPath, filename);
            const buffer = await readBinary(filePath);
            const { width, height, rgba } = parseDDJ(buffer);

            // Create an offscreen canvas with the decoded pixels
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

            this._textureCanvasCache.set(filename, canvas);
            return canvas;
        } catch (err) {
            // Cache the failure so we don't retry
            this._textureCanvasCache.set(filename, null);
            return null;
        }
    }

    /**
     * Build a composite terrain texture for one region from per-vertex texture IDs.
     */
    async _buildCompositeTexture(meshData) {
        if (!this.tile2dTable) return null;

        const { textureIds } = extractTextureIdMap(meshData);

        const uniqueIds = new Set();
        for (let i = 0; i < textureIds.length; i++) {
            uniqueIds.add(textureIds[i]);
        }

        const loadPromises = [];
        for (const id of uniqueIds) {
            const entry = this.tile2dTable[id];
            if (entry) {
                loadPromises.push(this._loadTileTexture(entry.filename));
            }
        }
        await Promise.all(loadPromises);

        const canvas = document.createElement('canvas');
        canvas.width = COMPOSITE_SIZE;
        canvas.height = COMPOSITE_SIZE;
        const ctx = canvas.getContext('2d');

        // Fill default background
        ctx.fillStyle = '#5a4a3a';
        ctx.fillRect(0, 0, COMPOSITE_SIZE, COMPOSITE_SIZE);

        // Cache source pixel data per texture filename for blending
        const srcPixelCache = new Map();
        const getSrcPixels = (filename) => {
            if (srcPixelCache.has(filename)) return srcPixelCache.get(filename);
            const texCanvas = this._textureCanvasCache.get(filename);
            if (!texCanvas) {
                srcPixelCache.set(filename, null);
                return null;
            }
            const texCtx = texCanvas.getContext('2d');
            const data = texCtx.getImageData(0, 0, texCanvas.width, texCanvas.height);
            const result = {
                data: data.data,
                width: texCanvas.width,
                height: texCanvas.height,
                srcSize: texCanvas.width / 16,
            };
            srcPixelCache.set(filename, result);
            return result;
        };

        const output = ctx.getImageData(0, 0, COMPOSITE_SIZE, COMPOSITE_SIZE);
        const out = output.data;

        for (let tz = 0; tz < TILES; tz++) {
            for (let tx = 0; tx < TILES; tx++) {
                const idTL = textureIds[tz * 97 + tx];
                const idTR = textureIds[tz * 97 + tx + 1];
                const idBL = textureIds[(tz + 1) * 97 + tx];
                const idBR = textureIds[(tz + 1) * 97 + tx + 1];

                const entryTL = this.tile2dTable[idTL];
                if (!entryTL) continue;

                const uniform = idTL === idTR && idTL === idBL && idTL === idBR;

                if (uniform) {
                    // ─── Fast path: single texture, copy 8×8 block directly ───
                    const src = getSrcPixels(entryTL.filename);
                    if (!src) continue;

                    const srcSize = src.srcSize;
                    const srcX0 = (tx * srcSize) % src.width;
                    const srcY0 = (tz * srcSize) % src.height;

                    for (let pz = 0; pz < TILE_PX; pz++) {
                        for (let px = 0; px < TILE_PX; px++) {
                            const sx = (srcX0 + ((px + 0.5) * srcSize) / TILE_PX) | 0;
                            const sy = (srcY0 + ((pz + 0.5) * srcSize) / TILE_PX) | 0;
                            const si = (sy * src.width + sx) * 4;
                            const di = ((tz * TILE_PX + pz) * COMPOSITE_SIZE + tx * TILE_PX + px) * 4;
                            out[di] = src.data[si];
                            out[di + 1] = src.data[si + 1];
                            out[di + 2] = src.data[si + 2];
                            out[di + 3] = src.data[si + 3];
                        }
                    }
                } else {
                    // ─── Slow path: bilinear blend between up to 4 corner textures ───
                    const entryTR = this.tile2dTable[idTR];
                    const entryBL = this.tile2dTable[idBL];
                    const entryBR = this.tile2dTable[idBR];

                    const srcTL = getSrcPixels(entryTL ? entryTL.filename : null);
                    const srcTR = getSrcPixels(entryTR ? entryTR.filename : null);
                    const srcBL = getSrcPixels(entryBL ? entryBL.filename : null);
                    const srcBR = getSrcPixels(entryBR ? entryBR.filename : null);

                    if (!srcTL) continue; // Need at least the primary texture

                    const srcSize = srcTL.srcSize;
                    const srcX0 = (tx * srcSize) % srcTL.width;
                    const srcY0 = (tz * srcSize) % srcTL.height;

                    for (let pz = 0; pz < TILE_PX; pz++) {
                        const v = (pz + 0.5) / TILE_PX;
                        const v1 = 1 - v;
                        for (let px = 0; px < TILE_PX; px++) {
                            const u = (px + 0.5) / TILE_PX;
                            const u1 = 1 - u;

                            const wTL = u1 * v1;
                            const wTR = u * v1;
                            const wBL = u1 * v;
                            const wBR = u * v;

                            const sx = (srcX0 + ((px + 0.5) * srcSize) / TILE_PX) | 0;
                            const sy = (srcY0 + ((pz + 0.5) * srcSize) / TILE_PX) | 0;

                            let r = 0,
                                g = 0,
                                b = 0,
                                a = 0;

                            // TL contribution
                            const siTL = (sy * srcTL.width + sx) * 4;
                            r += wTL * srcTL.data[siTL];
                            g += wTL * srcTL.data[siTL + 1];
                            b += wTL * srcTL.data[siTL + 2];
                            a += wTL * srcTL.data[siTL + 3];

                            // TR contribution
                            if (srcTR) {
                                const sxTR =
                                    (((tx * srcTR.srcSize) % srcTR.width) + ((px + 0.5) * srcTR.srcSize) / TILE_PX) | 0;
                                const syTR =
                                    (((tz * srcTR.srcSize) % srcTR.height) + ((pz + 0.5) * srcTR.srcSize) / TILE_PX) |
                                    0;
                                const siTR = (syTR * srcTR.width + sxTR) * 4;
                                r += wTR * srcTR.data[siTR];
                                g += wTR * srcTR.data[siTR + 1];
                                b += wTR * srcTR.data[siTR + 2];
                                a += wTR * srcTR.data[siTR + 3];
                            } else {
                                r += wTR * srcTL.data[siTL];
                                g += wTR * srcTL.data[siTL + 1];
                                b += wTR * srcTL.data[siTL + 2];
                                a += wTR * srcTL.data[siTL + 3];
                            }

                            // BL contribution
                            if (srcBL) {
                                const sxBL =
                                    (((tx * srcBL.srcSize) % srcBL.width) + ((px + 0.5) * srcBL.srcSize) / TILE_PX) | 0;
                                const syBL =
                                    (((tz * srcBL.srcSize) % srcBL.height) + ((pz + 0.5) * srcBL.srcSize) / TILE_PX) |
                                    0;
                                const siBL = (syBL * srcBL.width + sxBL) * 4;
                                r += wBL * srcBL.data[siBL];
                                g += wBL * srcBL.data[siBL + 1];
                                b += wBL * srcBL.data[siBL + 2];
                                a += wBL * srcBL.data[siBL + 3];
                            } else {
                                r += wBL * srcTL.data[siTL];
                                g += wBL * srcTL.data[siTL + 1];
                                b += wBL * srcTL.data[siTL + 2];
                                a += wBL * srcTL.data[siTL + 3];
                            }

                            // BR contribution
                            if (srcBR) {
                                const sxBR =
                                    (((tx * srcBR.srcSize) % srcBR.width) + ((px + 0.5) * srcBR.srcSize) / TILE_PX) | 0;
                                const syBR =
                                    (((tz * srcBR.srcSize) % srcBR.height) + ((pz + 0.5) * srcBR.srcSize) / TILE_PX) |
                                    0;
                                const siBR = (syBR * srcBR.width + sxBR) * 4;
                                r += wBR * srcBR.data[siBR];
                                g += wBR * srcBR.data[siBR + 1];
                                b += wBR * srcBR.data[siBR + 2];
                                a += wBR * srcBR.data[siBR + 3];
                            } else {
                                r += wBR * srcTL.data[siTL];
                                g += wBR * srcTL.data[siTL + 1];
                                b += wBR * srcTL.data[siTL + 2];
                                a += wBR * srcTL.data[siTL + 3];
                            }

                            const di = ((tz * TILE_PX + pz) * COMPOSITE_SIZE + tx * TILE_PX + px) * 4;
                            out[di] = (r + 0.5) | 0;
                            out[di + 1] = (g + 0.5) | 0;
                            out[di + 2] = (b + 0.5) | 0;
                            out[di + 3] = (a + 0.5) | 0;
                        }
                    }
                }
            }
        }

        ctx.putImageData(output, 0, 0);
        return canvas;
    }

    /**
     * Build GPU texture data for high-quality terrain rendering.
     * Returns { arrayData, layerCount, indexMapData, brightnessData, lightmapRGBA, lightmapSize, texSize, gridSize } or null.
     */
    async _buildTerrainGPUData(meshData, lightmap = null) {
        if (!this.tile2dTable) return null;

        const { textureIds, brightness, size } = extractTextureIdMap(meshData);

        // Collect unique texture IDs and build mapping: textureID → layer index
        const uniqueIds = [];
        const idToLayer = new Map();
        for (let i = 0; i < textureIds.length; i++) {
            const id = textureIds[i];
            if (!idToLayer.has(id)) {
                idToLayer.set(id, uniqueIds.length);
                uniqueIds.push(id);
            }
        }

        // Load all tile textures
        const TEX_SIZE = 512; // standardize all textures to 512×512
        const loadPromises = [];
        for (const id of uniqueIds) {
            const entry = this.tile2dTable[id];
            if (entry) loadPromises.push(this._loadTileTexture(entry.filename));
        }
        await Promise.all(loadPromises);

        // Build DataArrayTexture: pack all textures into a flat RGBA array.
        // The packed RGBA for a given tile filename is identical across every
        // region that uses it, so we cache it once (keyed by filename) and reuse
        // it — this avoids a synchronous drawImage + getImageData readback per
        // region per layer, which was the main source of region-load jank.
        const layerCount = uniqueIds.length;
        const arrayData = new Uint8Array(TEX_SIZE * TEX_SIZE * 4 * layerCount);
        const layerBytes = TEX_SIZE * TEX_SIZE * 4;
        this._tileLayerCache ??= new Map(); // filename → Uint8Array(layerBytes)
        let resizeCtx = null;

        for (let layer = 0; layer < layerCount; layer++) {
            const id = uniqueIds[layer];
            const entry = this.tile2dTable[id];
            const offset = layer * layerBytes;
            const filename = entry?.filename;

            let cached = filename ? this._tileLayerCache.get(filename) : null;
            if (!cached) {
                cached = new Uint8Array(layerBytes);
                const texCanvas = filename ? this._textureCanvasCache.get(filename) : null;
                if (texCanvas) {
                    if (!resizeCtx) {
                        const resizeCanvas = document.createElement('canvas');
                        resizeCanvas.width = TEX_SIZE;
                        resizeCanvas.height = TEX_SIZE;
                        resizeCtx = resizeCanvas.getContext('2d', { willReadFrequently: true });
                    }
                    resizeCtx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
                    resizeCtx.drawImage(texCanvas, 0, 0, TEX_SIZE, TEX_SIZE);
                    cached.set(resizeCtx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data);
                } else {
                    // Fill with default brown
                    for (let p = 0; p < TEX_SIZE * TEX_SIZE; p++) {
                        cached[p * 4] = 90;
                        cached[p * 4 + 1] = 74;
                        cached[p * 4 + 2] = 58;
                        cached[p * 4 + 3] = 255;
                    }
                }
                // Only cache resolved textures — a missing canvas may load later.
                if (filename && texCanvas) this._tileLayerCache.set(filename, cached);
            }
            arrayData.set(cached, offset);
        }

        // Build index map: 97×97, each byte = layer index
        const indexMapData = new Uint8Array(size * size);
        for (let i = 0; i < textureIds.length; i++) {
            indexMapData[i] = idToLayer.get(textureIds[i]) || 0;
        }

        return {
            arrayData,
            layerCount,
            indexMapData,
            brightnessData: brightness,
            texSize: TEX_SIZE,
            gridSize: size,
            lightmapRGBA: lightmap?.hiResRGBA || null,
            lightmapSize: lightmap?.hiResWidth || 0,
        };
    }

    // ─── Data File Reading ───

    async _readDataFile(path) {
        const absPath = this.dataIndex.get(path);
        if (!absPath) return null;
        return readBinary(absPath);
    }

    // ─── Region Loading ───

    async loadRegion(x, y) {
        const key = `${x},${y}`;
        if (this.loadedRegions.has(key) || this.loading.has(key)) return;
        if (this.failedRegions.has(key)) return; // already failed, see console for reason


        this.loading.add(key);

        try {
            // ── Check preserved data first (from previous unload or World Editor copy) ──
            // An o2-only entry (parked by onO2Evicted for a region whose terrain
            // was never loaded) has no meshData — it can't rebuild a terrain, so
            // fall through to the disk path and let it re-adopt the o2 below.
            const preserved = this._preservedRegions.get(key);
            if (preserved?.meshData) {
                this._preservedRegions.delete(key);
                const { centerX, centerY } = this._bounds;
                const meshData = preserved.meshData;
                const lightmap = preserved.lightmap || null;

                let terrainMesh;
                const gpuData = await this._buildTerrainGPUData(meshData, lightmap);
                if (gpuData) {
                    terrainMesh = createTerrainMeshGPU(meshData, x - centerX, y - centerY, gpuData);
                } else {
                    const textureCanvas = await this._buildCompositeTexture(meshData);
                    terrainMesh = createTerrainMesh(meshData, x - centerX, y - centerY, textureCanvas);
                }
                this.scene.add(terrainMesh);

                const waterMesh = createWaterMesh(meshData, x - centerX, y - centerY);
                if (waterMesh) this.scene.add(waterMesh);

                const nvmData = preserved.nvmData || null;
                this.loadedRegions.set(key, { terrain: terrainMesh, water: waterMesh, meshData, nvmData, lightmap });

                // Restore o2Data and spawn objects
                if (preserved.o2Data) {
                    this.objectLoader.regionO2Data.set(key, preserved.o2Data);
                    const { worldX, worldZ } = this.regionWorldOffset(x, y);
                    await this.objectLoader.spawnRegionObjectsFromData(x, y, worldX, worldZ);
                }

                console.log(`[Region ${key}] Restored from preserved data`);
                return;
            }

            const mFilePath = joinPath(this.mapDirPath, String(y), `${x}.m`);
            let buffer;
            try {
                buffer = await readBinary(mFilePath);
            } catch {
                console.warn(`[Region ${key}] FAIL: file Map/${y}/${x}.m not found`);
                this.failedRegions.add(key);
                return;
            }

            const meshData = parseMesh(buffer);

            const { centerX, centerY } = this._bounds;

            // Load the baked lightmap (.t). If absent/corrupt, use a full-white placeholder.
            let lightmap = null;
            try {
                const tPath = joinPath(this.mapDirPath, String(y), `${x}.t`);
                const tBuffer = await readBinary(tPath);
                lightmap = parseT(tBuffer);
            } catch (err) {
                console.warn(`[Region ${key}] No .t lightmap (${err.message}) — using white`);
                lightmap = createWhiteLightmap();
            }

            // Build terrain texture — GPU path (full-res) with composite fallback
            let terrainMesh;
            const gpuData = await this._buildTerrainGPUData(meshData, lightmap);
            if (gpuData) {
                terrainMesh = createTerrainMeshGPU(meshData, x - centerX, y - centerY, gpuData);
            } else {
                const textureCanvas = await this._buildCompositeTexture(meshData);
                terrainMesh = createTerrainMesh(meshData, x - centerX, y - centerY, textureCanvas);
            }
            this.scene.add(terrainMesh);

            const waterMesh = createWaterMesh(meshData, x - centerX, y - centerY);
            if (waterMesh) this.scene.add(waterMesh);

            // Load NVM from disk (Data/navmesh/nv_XXXX.nvm)
            let nvmData = null;
            try {
                const regionID = (y << 8) | x;
                const nvmPath = joinPath(
                    this.dataDirPath,
                    'navmesh',
                    `nv_${regionID.toString(16).padStart(4, '0')}.nvm`,
                );
                const nvmBuffer = await readBinary(nvmPath);
                nvmData = parseNVM(nvmBuffer);
                initializeNvmWalkability(nvmData);
            } catch (e) {
                console.warn(`[NVM] No NVM on disk for ${x},${y}:`, e.message);
            }

            // Load forced walkable tiles from emirdevgigola folder
            if (nvmData) {
                try {
                    const fwPath = joinPath(this.mapDirPath, 'emirdevgigola', `forcewalkable_${x}_${y}.json`);
                    const fwJson = JSON.parse(await readText(fwPath));
                    if (fwJson.tiles && fwJson.tiles.length > 0) {
                        initializeNvmWalkability(nvmData, fwJson.tiles);
                    }
                } catch {
                    // No forced walkable file — OK
                }
            }

            this.loadedRegions.set(key, { terrain: terrainMesh, water: waterMesh, meshData, nvmData, lightmap });

            // Hand back an o2-only preserved entry (see onO2Evicted) so the
            // unsaved edits it holds are what gets spawned — and saved — rather
            // than the stale copy still sitting on disk.
            if (preserved?.o2Data) {
                this.objectLoader.regionO2Data.set(key, preserved.o2Data);
                this._preservedRegions.delete(key);
            }

            const { worldX, worldZ } = this.regionWorldOffset(x, y);
            this.objectLoader.loadRegionObjects(x, y, worldX, worldZ).catch((err) => {
                console.warn(`Objects for ${x},${y}:`, err.message);
            });
        } catch (err) {
            console.warn(`[Region ${key}] FAIL: ${err.message}`, err);
            this.failedRegions.add(key);
        } finally {
            this.loading.delete(key);
        }
    }

    async loadRegionsAround(centerX, centerY, radius = DEFAULT_REGION_LOAD_RADIUS) {
        const before = this.failedRegions.size;

        // Sort regions by distance from center (closest first) for better pop-in
        const coords = [];
        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                coords.push({ x: centerX + dx, y: centerY + dy, dist: dx * dx + dy * dy });
            }
        }
        coords.sort((a, b) => a.dist - b.dist);

        // Load regions sequentially, yielding between each so the browser
        // can process keyboard/mouse events — prevents stuck keys during loading.
        for (const c of coords) {
            await this.loadRegion(c.x, c.y);
        }

        const newFails = this.failedRegions.size - before;
        if (newFails > 0) {
            console.warn(
                `[Loader] ${newFails} region(s) failed around (${centerX},${centerY}). Total failed: ${this.failedRegions.size}`,
            );
        }
    }

    unloadFarRegions(centerX, centerY, maxDistance = 8) {
        for (const [key, data] of this.loadedRegions) {
            const [rx, ry] = key.split(',').map(Number);
            const dist = Math.max(Math.abs(rx - centerX), Math.abs(ry - centerY));

            if (dist > maxDistance) {
                // ── Preserve data before disposing (for save) ──
                // Sync terrain heights from geometry → meshData
                this.syncTerrainHeights(key);

                // Sync object transforms → O2 data
                const group = this.objectLoader.regionObjects.get(key);
                if (group) {
                    const objs = [];
                    group.traverse((child) => {
                        if (child.userData && child.userData.uid !== undefined) objs.push(child);
                    });
                    for (const child of objs) {
                        this.objectLoader.syncObjectToO2(child);
                    }
                }

                // Store meshData + o2Data + nvmData + lightmap for later saving
                const o2Data = this.objectLoader.regionO2Data.get(key);
                this._preservedRegions.set(key, {
                    meshData: data.meshData,
                    o2Data: o2Data || null,
                    nvmData: data.nvmData || null,
                    lightmap: data.lightmap || null,
                });

                // ── Dispose Three.js objects ──
                if (data.terrain) {
                    this.scene.remove(data.terrain);
                    data.terrain.geometry.dispose();
                    _disposeTerrainMaterial(data.terrain.material);
                }
                if (data.water) {
                    this.scene.remove(data.water);
                    data.water.traverse((child) => {
                        if (child.geometry) child.geometry.dispose();
                        if (child.material) child.material.dispose();
                    });
                }
                this.loadedRegions.delete(key);
                this.objectLoader.unloadRegionObjects(rx, ry);
            }
        }
        this.objectLoader.unloadFarObjects(centerX, centerY, maxDistance);
    }

    // ─── Lightmap baking ───

    /**
     * Re-bake the .t lightmap for one currently-loaded region and upload the
     * result to the live terrain material. The new lightmap will be written to
     * disk on the next saveAll. No-op if the region isn't loaded.
     * @param {number} x region X
     * @param {number} y region Y
     * @param {object} [options] forwarded to bakeLightmap (sunDir, ambient)
     */
    bakeLightmapForRegion(x, y, options = {}) {
        const key = `${x},${y}`;
        const data = this.loadedRegions.get(key);
        if (!data || !data.meshData) return false;

        // Pull any live terrain edits back into meshData first so the bake
        // matches what the user sees.
        this.syncTerrainHeights(key);

        const { worldX, worldZ } = this.regionWorldOffset(x, y);
        const baked = bakeLightmap(data.meshData, {
            occluders: gatherOccludersAround(this.objectLoader, x, y),
            worldOffset: { worldOffsetX: worldX, worldOffsetZ: worldZ },
            ...options,
        });
        data.lightmap = baked;
        this._uploadLightmapToMaterial(data.terrain, baked);

        // Force the .t to be rewritten (bypasses the _copiedTFiles cache).
        this._copiedTFiles.delete(key);
        return true;
    }

    /** Bake the lightmap for all currently-loaded regions. */
    bakeLightmapForAllLoadedRegions(options = {}) {
        const keys = [...this.loadedRegions.keys()];
        let baked = 0;
        for (const key of keys) {
            const [rx, ry] = key.split(',').map(Number);
            if (this.bakeLightmapForRegion(rx, ry, options)) baked++;
        }
        console.log(`[Bake] Rebaked ${baked}/${keys.length} region lightmaps`);
        return baked;
    }

    /**
     * Re-read every loaded region's `.t` from disk and push the fresh lightmap
     * to the GPU. Use this if `.t` files were modified externally, or to refresh
     * after a save pipeline that wrote to disk without hot-swapping.
     * @returns {Promise<number>} count of regions whose lightmap was refreshed
     */
    async reloadLightmapsFromDisk() {
        let refreshed = 0;
        for (const [key, data] of this.loadedRegions) {
            if (!data?.terrain) continue;
            const [rx, ry] = key.split(',').map(Number);
            const tPath = joinPath(this.mapDirPath, String(ry), `${rx}.t`);
            try {
                // Output tree first: this is meant to be called after the save
                // pipeline, which writes to the output tree under "Save As".
                const buffer = await readBinarySaved(tPath);
                const lightmap = parseT(buffer);
                data.lightmap = lightmap;
                this._uploadLightmapToMaterial(data.terrain, lightmap);
                refreshed++;
            } catch (err) {
                console.warn(`[Reload .t] Skipped ${key}: ${err.message}`);
            }
        }
        console.log(`[Reload .t] Refreshed ${refreshed} region(s)`);
        return refreshed;
    }

    /**
     * Hot-swap the `uLightmap` uniform on a terrain mesh's material. Safe to
     * call even if the terrain isn't a GPU-shader terrain (it just no-ops).
     */
    _uploadLightmapToMaterial(terrainMesh, lightmap) {
        const mat = terrainMesh?.material;
        if (!mat?.uniforms?.uLightmap || !lightmap?.hiResRGBA) return;

        const old = mat.uniforms.uLightmap.value;
        const lightTex = new THREE.DataTexture(
            lightmap.hiResRGBA,
            lightmap.hiResWidth,
            lightmap.hiResHeight,
            THREE.RGBAFormat,
            THREE.UnsignedByteType,
        );
        lightTex.minFilter = THREE.LinearFilter;
        lightTex.magFilter = THREE.LinearFilter;
        lightTex.wrapS = THREE.ClampToEdgeWrapping;
        lightTex.wrapT = THREE.ClampToEdgeWrapping;
        lightTex.needsUpdate = true;
        mat.uniforms.uLightmap.value = lightTex;
        if (old?.dispose) old.dispose();
    }

    /**
     * The lightmap for a region, live copy first, preserved copy second.
     *
     * A region the Shadow brush dirtied and that then scrolled out of the load
     * radius keeps its lightmap in `_preservedRegions` — looking only at
     * `loadedRegions` silently dropped those edits at save time.
     */
    _lightmapForKey(key) {
        return this.loadedRegions.get(key)?.lightmap
            || this._preservedRegions.get(key)?.lightmap
            || null;
    }

    // ─── Terrain Height Sync ───

    /**
     * Sync vertex heights from the Three.js geometry back into meshData.
     * Must be called before saving after terrain brush edits.
     */
    syncTerrainHeights(regionKey) {
        const data = this.loadedRegions.get(regionKey);
        if (!data || !data.terrain) return;

        const posAttr = data.terrain.geometry.attributes.position;
        const meshData = data.meshData;
        const GRID = 97; // 6*16 + 1

        for (const block of meshData.blocks) {
            for (let z = 0; z < 17; z++) {
                for (let x = 0; x < 17; x++) {
                    const globalX = block.xBlock * 16 + x;
                    const globalZ = block.zBlock * 16 + z;
                    const vtxIdx = globalZ * GRID + globalX;

                    block.vertices[z * 17 + x].height = posAttr.getY(vtxIdx);
                }
            }

            // Recompute height bounds
            let min = Infinity,
                max = -Infinity;
            for (const v of block.vertices) {
                if (v.height < min) min = v.height;
                if (v.height > max) max = v.height;
            }
            block.heightMin = min;
            block.heightMax = max;
        }
    }

    // ─── Save ───

    /**
     * Save all VISITED regions to a user-chosen output directory.
     * - Currently loaded regions: syncs live edits, serializes from memory
     * - Previously visited (unloaded) regions: serializes from preserved data
     *   (heights + object transforms were synced at unload time)
     *
     * Non-visited regions are NOT saved (use compare script to verify).
     *
     * Saves in-place to the game client folder, then runs nvm-generator server-side.
     * @param {string} _unused - Kept for API compat (no longer used)
     * @param {function} onProgress - Called with (savedCount, totalCount, description)
     * @returns {Promise<{total: number, loaded: number, preserved: number}>}
     */
    getDirtyRegionCount() {
        let count = 0;
        const keys = new Set([
            ...this.loadedRegions.keys(),
            ...this._preservedRegions.keys(),
            ...(this.objectLoader?.regionO2Data?.keys() ?? []),
        ]);
        for (const key of keys) {
            const loaded = this.loadedRegions.get(key);
            const preserved = this._preservedRegions.get(key);
            const o2Data = this.objectLoader?.regionO2Data?.get(key) || preserved?.o2Data;
            if (loaded?.meshData?.dirty || preserved?.meshData?.dirty || o2Data?.dirty) count++;
        }
        return count;
    }

    /** adoptWrittenO2 over the o2Data whose rawBuffer a save just wrote. */
    _adoptWrittenO2(o2ByKey) {
        if (o2ByKey.size === 0) return;
        const written = new Map();
        for (const [key, o2Data] of o2ByKey) written.set(key, { o2Data, buffer: o2Data.rawBuffer });
        const adopted = adoptWrittenO2(written);
        console.log(`[Save] ${adopted} object(s) now match their written .o2`);
    }

    /**
     * The COMPLETE in-memory o2 view: live regions plus the ones that were
     * unloaded by unloadFarRegions.
     *
     * `unloadRegionObjects` deletes the key from `objectLoader.regionO2Data`
     * and the only surviving copy lives in `_preservedRegions[key].o2Data`
     * until the region is loaded again. Any save path that derives o2 targets
     * from loaded+preserved but builds the manifest from `regionO2Data` alone
     * ships a manifest that is missing exactly those regions — the server then
     * throws `Missing o2 manifest entry for region rx,ry`. It also silently
     * degrades cross-region ref injection, because a preserved region's dirty
     * mothers become invisible to its neighbors' serialization.
     * @returns {Map<string, object>} key "rx,ry" → o2Data
     */
    _collectAllO2Data() {
        const merged = new Map();
        for (const [key, pres] of this._preservedRegions) {
            if (pres?.o2Data) merged.set(key, pres.o2Data);
        }
        // Live entries win: a re-loaded region drops its preserved copy, but if
        // the two ever coexist the one the tools are mutating is authoritative.
        for (const [key, o2Data] of this.objectLoader.regionO2Data) {
            if (o2Data) merged.set(key, o2Data);
        }
        return merged;
    }

    async saveAll(_unused, onProgress) {
        const report = {
            startedAt: new Date().toISOString(),
            total: 0,
            loaded: 0,
            preserved: 0,
            visitedRegions: 0,
            dirtyRegions: 0,
            files: {
                queued: 0,
                written: 0,
                byKind: {},
                failures: [],
            },
            nvm: {
                requested: 0,
                written: 0,
                /** Regions asked for that produced no .nvm. */
                missing: [],
                /** Dirty regions skipped because mapinfo.mfo marks them inactive. */
                mfoSkipped: [],
                errors: [],
                bridgeWarnings: [],
                /** Objects whose collision files failed to read — walk-through in these NVMs. */
                missingCollisionIDs: [],
                /** SR_GameServer navmesh copy: 'written' | 'absent' | 'failed' | null (no NVM run). */
                gameServerMirror: null,
            },
            metadata: {
                mapinfo: 'skipped',
                refregion: 'skipped',
                objectIfo: 'skipped',
            },
            mirrors: {
                written: [],
                failures: [],
            },
            ghostAudit: {
                checked: 0,
                clean: 0,
                issues: [],
                repairedEntries: 0,
            },
            warnings: [],
        };

        if (this.objectLoader?.waitForPendingO2Purges) {
            if (onProgress) onProgress(0, 100, 'Finalizing object edits...');
            await this.objectLoader.waitForPendingO2Purges();
        }
        if (this.objectLoader?.auditQueuedGhostObjects) {
            if (onProgress) onProgress(2, 100, 'Auditing deleted objects...');
            report.ghostAudit = await this.objectLoader.auditQueuedGhostObjects({ repair: true });
        }

        // Include force-loaded O2 regions too. _ensureO2DataLoaded (used by
        // cross-region purge on delete/move) only registers in regionO2Data,
        // so neighbor regions whose stale copies were purged are invisible to
        // loadedRegions / _preservedRegions. Without this we'd skip them and
        // ghost entries would survive on disk → deleted objects reappearing
        // in-game after repack.
        const visitedKeys = new Set([
            ...this.loadedRegions.keys(),
            ...this._preservedRegions.keys(),
            ...this.objectLoader.regionO2Data.keys(),
        ]);
        report.visitedRegions = visitedKeys.size;

        // Filter to only regions that have been actually edited (dirty flags set
        // by tools when objects/terrain/walkability change).
        const dirtyKeys = [];
        for (const key of visitedKeys) {
            let meshData = null, o2Data = null;
            if (this.loadedRegions.has(key)) {
                meshData = this.loadedRegions.get(key).meshData;
                o2Data = this.objectLoader.regionO2Data.get(key);
            } else if (this._preservedRegions.has(key)) {
                const pres = this._preservedRegions.get(key);
                meshData = pres?.meshData;
                o2Data = pres?.o2Data;
            } else {
                // Purge-only region: only o2Data is in memory, no mesh/nvm.
                o2Data = this.objectLoader.regionO2Data.get(key);
            }
            const lightmapDirty = this._lightmapForKey(key)?._dirty;
            if (meshData?.dirty || o2Data?.dirty || lightmapDirty) dirtyKeys.push(key);
        }
        report.dirtyRegions = dirtyKeys.length;
        console.log(`[Save] ${dirtyKeys.length}/${visitedKeys.size} regions dirty`);
        let loaded = 0;
        let preserved = 0;

        // ─── Step 0: Sync live data ───
        if (onProgress) onProgress(0, 100, 'Syncing...');
        // Yield once immediately so React can mount the progress UI before we
        // start hammering the main thread with terrain/object sync.
        await new Promise((r) => setTimeout(r, 0));
        for (const key of dirtyKeys) {
            if (!this.loadedRegions.has(key)) continue;
            this.syncTerrainHeights(key);
            const group = this.objectLoader.regionObjects.get(key);
            if (group) {
                const objs = [];
                group.traverse((child) => {
                    if (child.userData?.uid !== undefined) objs.push(child);
                });
                for (const child of objs) {
                    this.objectLoader.syncObjectToO2(child);
                }
            }
        }

        // syncObjectToO2 fires _syncCrossRegionRefs as a tracked async job for
        // each moved/rotated object. Wait for those to finish before we
        // serialize, so newly-written cross-region refs land in the right files.
        if (this.objectLoader?.waitForPendingO2Purges) {
            await this.objectLoader.waitForPendingO2Purges();
        }

        // V2: Re-scan dirtyKeys using shouldSerializeRegion — this catches
        // BOTH directly-dirty regions AND regions whose neighbor's dirty
        // mother has a bbox extending INTO them (cross-region cascade).
        // Without this, a new object placed in A whose bbox touches B would
        // never write its cross-region ref into B.
        // Uses the merged view (live + preserved) so a dirty mother sitting in
        // an unloaded-but-preserved region still cascades into its neighbors.
        const allRegions = this._collectAllO2Data();
        const dirtySet = new Set(dirtyKeys);
        for (const [key, o2Data] of allRegions) {
            if (dirtySet.has(key)) continue;
            if (shouldSerializeRegion(o2Data, allRegions)) {
                o2Data.dirty = true;
                dirtySet.add(key);
                dirtyKeys.push(key);
            }
        }

        // Shadow baking is temporarily disabled — existing .t files are copied
        // through unchanged so in-editor shadows keep working from whatever was
        // last baked on disk. Re-enable by restoring the bake + neighbor-rebake
        // blocks (see git history around lightmap-baker.ts).
        const yieldToBrowser = () => new Promise((r) => setTimeout(r, 0));
        if (onProgress) onProgress(10, 100, 'Serializing...');
        await yieldToBrowser();

        const filesToWrite = []; // { path, data, kind }
        // `owner` = the meshData/o2Data the bytes came from: once they are on
        // disk they become its new rawBuffer (see the write loop below).
        const queueFile = (path, data, kind, owner = null) => {
            filesToWrite.push({ path, data, kind, owner });
            report.files.byKind[kind] = (report.files.byKind[kind] || 0) + 1;
        };

        // ─── Serialization pass (.m/.o2/.t) ───
        // Gather only the modified artifacts: clean .m/.o2 are written from
        // their untouched rawBuffer and clean .t is passed through, so none of
        // those are re-serialized.
        const meshStaging = new Map();   // key -> ArrayBuffer (dirty mesh)
        const lightmapBlobs = new Map(); // key -> { l96, rgba } (dirty lightmap)
        const o2Targets = [];            // keys whose .o2 must be recomputed
        for (const key of dirtyKeys) {
            let meshData = null, o2Data = null;
            if (this.loadedRegions.has(key)) {
                meshData = this.loadedRegions.get(key).meshData;
                o2Data = this.objectLoader.regionO2Data.get(key);
            } else if (this._preservedRegions.has(key)) {
                const pres = this._preservedRegions.get(key);
                meshData = pres.meshData;
                o2Data = pres.o2Data;
            } else {
                o2Data = this.objectLoader.regionO2Data.get(key);
            }
            if (meshData && (meshData.dirty || !meshData.rawBuffer)) {
                meshStaging.set(key, encodeMeshStaging(meshData));
            }
            const lm = this._lightmapForKey(key);
            if (lm?._dirty && lm.lightmap96 && lm.hiResRGBA) {
                lightmapBlobs.set(key, { l96: lm.lightmap96, rgba: lm.hiResRGBA });
            }
            if (o2Data && (o2Data.dirty || !o2Data.rawBuffer)) {
                o2Targets.push(key);
            }
        }

        const o2Manifest = o2Targets.length > 0
            ? buildO2Manifest(this._collectAllO2Data())
            : null;

        const serialized = await serializeRegions({
            mesh: meshStaging,
            lightmaps: lightmapBlobs,
            o2Manifest,
            o2Targets,
            crossRegion: true,
            onProgress: (pct, msg) => {
                if (onProgress) onProgress(10 + Math.round((pct / 100) * 30), 100, msg);
            },
        });
        const o2Reserialized = new Map(); // key -> o2Data, for adoptWrittenO2

        for (const key of dirtyKeys) {
            const [rx, ry] = key.split(',').map(Number);
            const folder = joinPath(this.mapDirPath, String(ry));

            let meshData, o2Data;
            if (this.loadedRegions.has(key)) {
                meshData = this.loadedRegions.get(key).meshData;
                o2Data = this.objectLoader.regionO2Data.get(key);
                loaded++;
            } else if (this._preservedRegions.has(key)) {
                const pres = this._preservedRegions.get(key);
                meshData = pres.meshData;
                o2Data = pres.o2Data;
                preserved++;
            } else {
                // Purge-only region (force-loaded by cross-region purge).
                // Only the o2 is in memory; mesh/nvm stay on disk untouched.
                o2Data = this.objectLoader.regionO2Data.get(key);
                preserved++;
            }

            if (meshData) {
                // .m: dirty (or never-loaded raw) → server-serialized bytes from
                // the round-trip above; clean → untouched rawBuffer (no upload).
                const mBytes = (meshData.dirty || !meshData.rawBuffer)
                    ? serialized.get(key)?.m
                    : meshData.rawBuffer;
                if (!mBytes) throw new Error(`Serialized .m missing for region ${key}`);
                queueFile(joinPath(folder, `${rx}.m`), mBytes, 'm', meshData);

                // Lightmap (.t):
                //   - If the loaded region's lightmap is dirty (Shadow brush
                //     edits), use the server-serialized .t from the round-trip.
                //   - Otherwise pass through the cached/disk .t (baking is
                //     disabled at this point in the save pipeline).
                const lm = this._lightmapForKey(key);
                let tBuffer = null;
                if (lm?._dirty && lm.lightmap96 && lm.hiResRGBA) {
                    tBuffer = serialized.get(key)?.t || null;
                    if (tBuffer) {
                        this._copiedTFiles.set(key, tBuffer);
                        lm._dirty = false;
                    }
                }
                if (!tBuffer) tBuffer = this._copiedTFiles.get(key);
                const tPath = joinPath(this.mapDirPath, String(ry), `${rx}.t`);
                if (!tBuffer) {
                    // readBinarySaved, not readBinary: under "Save As" the write
                    // below targets the output tree, so reading the SOURCE .t
                    // here would overwrite a lightmap saved in a previous
                    // session with the original one.
                    try {
                        tBuffer = await readBinarySaved(tPath);
                    } catch {}
                }
                if (!tBuffer) {
                    // Only synthesize a blank lightmap when no .t exists at all.
                    // If one exists but the read failed (locked file, transient
                    // permission error), leave the file on disk alone rather
                    // than replacing a baked lightmap with a white one.
                    if (await fileExistsSaved(tPath)) {
                        console.warn(`[Save] ${key}.t exists but could not be read — leaving it untouched`);
                    } else {
                        tBuffer = this._generateDefaultTBuffer();
                    }
                }
                if (tBuffer) queueFile(joinPath(folder, `${rx}.t`), tBuffer, 't');
            }

            if (o2Data) {
                // .o2: dirty (or never-loaded raw) → server-serialized bytes
                // (the server injects fresh cross-region refs from dirty
                // neighbors via the o2 manifest); clean → untouched rawBuffer.
                const o2Bytes = (o2Data.dirty || !o2Data.rawBuffer)
                    ? serialized.get(key)?.o2
                    : o2Data.rawBuffer;
                if (!o2Bytes) throw new Error(`Serialized .o2 missing for region ${key}`);
                queueFile(joinPath(folder, `${rx}.o2`), o2Bytes, 'o2', o2Data);
                if (o2Bytes !== o2Data.rawBuffer) o2Reserialized.set(key, o2Data);
            }

            const nvmSrc = this.loadedRegions.has(key)
                ? this.loadedRegions.get(key).nvmData
                : (this._preservedRegions.get(key) || {}).nvmData;
            if (nvmSrc && nvmSrc.forcedWalkable) {
                queueFile(
                    joinPath(this.mapDirPath, 'emirdevgigola', `forcewalkable_${rx}_${ry}.json`),
                    new TextEncoder().encode(
                        JSON.stringify({ tiles: [...nvmSrc.forcedWalkable].sort((a, b) => a - b) }),
                    ),
                    'forcewalkable',
                );
            }
        }
        report.files.queued = filesToWrite.length;

        // ─── Ensure directories exist (deduplicated) ───
        const dirsNeeded = new Set(filesToWrite.map((f) => f.path.split('/').slice(0, -1).join('/')));
        for (const dir of dirsNeeded) await ensureDir(dir);

        // ─── Write all files in parallel batches ───
        if (onProgress) onProgress(40, 100, `Writing ${filesToWrite.length} files...`);
        const BATCH = 8;
        const writeFailures = [];
        for (let i = 0; i < filesToWrite.length; i += BATCH) {
            const batch = filesToWrite.slice(i, i + BATCH);
            const results = await Promise.allSettled(batch.map((f) => writeBinary(f.path, f.data)));
            for (let j = 0; j < results.length; j += 1) {
                const result = results[j];
                const file = batch[j];
                if (result.status !== 'rejected') {
                    report.files.written += 1;
                    // The dirty flag is cleared after this save, and a clean
                    // region is later written straight from its rawBuffer. If
                    // rawBuffer still held the session-start bytes, the next
                    // save touching only the OTHER file of this region (.o2 vs
                    // .m) would silently revert this one on disk.
                    if (file.owner) file.owner.rawBuffer = toOwnedArrayBuffer(file.data);
                    continue;
                }
                const message = result.reason?.message || String(result.reason);
                writeFailures.push({ path: file.path, message });
                report.files.failures.push({ path: file.path, kind: file.kind, message });
                console.warn(`[Save] ${file.path}:`, message);
            }
            if (onProgress) {
                const pct = 40 + Math.round(((i + BATCH) / filesToWrite.length) * 10);
                onProgress(
                    Math.min(pct, 50),
                    100,
                    `Writing files ${Math.min(i + BATCH, filesToWrite.length)}/${filesToWrite.length}...`,
                );
            }
        }
        if (writeFailures.length > 0) {
            const preview = writeFailures
                .slice(0, 3)
                .map((failure) => `${failure.path}: ${failure.message}`)
                .join('; ');
            throw new Error(`Failed to write ${writeFailures.length} file(s). ${preview}`);
        }
        console.log(
            `[Save] Wrote ${filesToWrite.length} files for ${dirtyKeys.length} regions (${loaded} loaded, ${preserved} preserved)`,
        );
        // Teach the .o2 model the cells and cross-region refs the serializer
        // just wrote, so a later delete/move can find (and stale) those refs.
        this._adoptWrittenO2(o2Reserialized);

        // ─── Step 2: Generate NVMs ───
        // writeSet = dirty + 3 rings (7×7 box per dirty region) + MFO-flipped regions.
        // We also regen NVMs when only the MFO bitmap changed (no mesh edits)
        // so neighbors of newly-enabled/disabled regions update their cross-
        // region edges.
        const hasNvmWork = dirtyKeys.length > 0 || this._mfoNvmDirty.size > 0;
        if (hasNvmWork && onProgress) onProgress(50, 100, 'Generating NVMs...');

        if (hasNvmWork) {
            try {
                const { regenNVMs } = await import('@/shared/game/serializers/nvm-regen');
                const NVM_REBUILD_RING = 3;
                const writeSet = new Set();
                const regionsForNVM = [];
                const hasMfoFilter = typeof this.mapInfo?.hasRegion === 'function';
                let skippedInactive = 0;
                const skippedInactiveKeys = new Set();
                const considerKey = (nrx, nry) => {
                    if (nrx < 0 || nry < 0 || nrx > 0xFF || nry > 0xFF) return;
                    const nk = `${nrx},${nry}`;
                    if (writeSet.has(nk)) return;
                    writeSet.add(nk);
                    if (hasMfoFilter && !this.mapInfo.hasRegion(nrx, nry)) {
                        skippedInactive++;
                        skippedInactiveKeys.add(nk);
                        return;
                    }
                    regionsForNVM.push({ rx: nrx, ry: nry });
                };
                for (const key of dirtyKeys) {
                    const [rx, ry] = key.split(',').map(Number);
                    for (let dy = -NVM_REBUILD_RING; dy <= NVM_REBUILD_RING; dy++) {
                        for (let dx = -NVM_REBUILD_RING; dx <= NVM_REBUILD_RING; dx++) {
                            considerKey(rx + dx, ry + dy);
                        }
                    }
                }
                // MFO-only changes (region enabled/disabled, no mesh edit) must
                // also expand by the full ring: a newly-active region's NEIGHBORS
                // need rewriting so their cross-region edges point into it, and a
                // bridge crossing the flipped boundary must have BOTH ends
                // regenerated from the same snapshot (else cell0/cell1 indices
                // desync and the link resolves to a wrong/blocked cell → the
                // bridge becomes impassable while the overlay shows nothing
                // blocked).
                for (const key of this._mfoNvmDirty) {
                    const [rx, ry] = key.split(',').map(Number);
                    for (let dy = -NVM_REBUILD_RING; dy <= NVM_REBUILD_RING; dy++) {
                        for (let dx = -NVM_REBUILD_RING; dx <= NVM_REBUILD_RING; dx++) {
                            considerKey(rx + dx, ry + dy);
                        }
                    }
                }
                report.nvm.requested = regionsForNVM.length;
                console.log(
                    `[Save NVM] Dirty=${dirtyKeys.length} mfo=${this._mfoNvmDirty.size} → writeSet=${writeSet.size} (${NVM_REBUILD_RING}-ring expansion, skipped ${skippedInactive} inactive)`,
                );

                // A region the user actually EDITED that mapinfo.mfo marks
                // inactive gets no .nvm at all. That is a legitimate rule, but
                // it used to happen in total silence — the user edited terrain,
                // hit save, and the navmesh simply never changed. Name them.
                const editedButInactive = [...dirtyKeys, ...this._mfoNvmDirty]
                    .filter((key) => skippedInactiveKeys.has(key));
                if (editedButInactive.length > 0) {
                    const unique = [...new Set(editedButInactive)];
                    report.nvm.mfoSkipped = unique;
                    report.warnings.push(
                        `${unique.length} edited region(s) are inactive in mapinfo.mfo so no .nvm was generated ` +
                        `for them: ${unique.slice(0, 8).join(' ')}${unique.length > 8 ? ` (+${unique.length - 8} more)` : ''}. ` +
                        `Enable them in the region editor if the game server should load them.`,
                    );
                }
                const isRegionActive = hasMfoFilter
                    ? (rx, ry) => Boolean(this.mapInfo.hasRegion(rx, ry))
                    : null;
                const result = await regenNVMs({
                    mapDirPath: this.mapDirPath,
                    dataDirPath: this.dataDirPath,
                    rootDirPath: this.rootDirPath,
                    regions: regionsForNVM,
                    isRegionActive,
                    objectCacheContext: {
                        rootDirPath: this.rootDirPath,
                        dataIndex: this.dataIndex,
                        objectInfoMap: this.objectLoader.objectInfoMap,
                    },
                    onProgress: (pct, msg) => {
                        if (onProgress) onProgress(50 + Math.round(pct * 0.35), 100, msg);
                    },
                });
                report.nvm.written = result.written || 0;
                // The regen promotes the +1 linking ring into the write set,
                // so `requested` here must be what the run actually tried
                // to produce — otherwise written/requested compares two
                // different sets and a partial failure looks like a surplus.
                report.nvm.requested = result.requested ?? report.nvm.requested;
                report.nvm.missing = result.missingKeys || [];
                if (result.errors?.length) report.nvm.errors.push(...result.errors);
                report.nvm.bridgeWarnings = result.bridgeWarnings || [];
                this.bridgeWarnings = result.bridgeWarnings || [];
                report.nvm.missingCollisionIDs = result.missingCollisionIDs || [];
                report.nvm.gameServerMirror = result.gameServerMirror || null;
                console.log(
                    `[Save NVM] Wrote ${result.written} NVM files` +
                    (result.skippedNoMesh?.length
                        ? ` (${result.skippedNoMesh.length} ring region(s) skipped: no .m on disk)`
                        : ''),
                );

                // The regen also writes the promoted +1 linking ring (to keep
                // both ends of every cross-region bridge link in one snapshot),
                // which extends past our local writeSet — fold those keys in so
                // the editor reloads the freshly-written neighbors too.
                const reloadSet = new Set(writeSet);
                for (const k of result.writtenKeys || []) reloadSet.add(k);

                // Reload rebuilt NVMs into memory so the editor displays fresh walkability
                await this._reloadNVMsFromDisk(reloadSet, dirtyKeys);

                // The mesh/object files are on disk, so the dirty flags we just
                // cleared were right to clear — but a region that produced no
                // .nvm still has pending navmesh work. Carry it over so the next
                // save retries it instead of leaving a permanently stale
                // navmesh that no amount of re-saving would ever fix. Exactly
                // one retry: a structurally impossible region (engine error,
                // unreadable .m) must not trigger a server round-trip on every
                // save from now until the page is reloaded.
                this._mfoNvmDirty.clear();
                this._rearmFailedNVMs(result);
            } catch (err) {
                console.error(`[Save NVM] Failed:`, err.message, err.stack);
                report.nvm.errors.push(err.message);
            }
        }

        // ─── Step 3: Write mapinfo.mfo ───
        if (onProgress) onProgress(90, 100, 'Writing metadata...');

        const writeMirrorBinary = async (label, path, data) => {
            try {
                await writeBinary(path, data);
                report.mirrors.written.push({ label, path });
                return true;
            } catch (err) {
                const message = err?.message || String(err);
                report.mirrors.failures.push({ label, path, message });
                report.warnings.push(`${label} mirror failed: ${message}`);
                console.warn(`[Save] Failed to mirror ${label} to ${path}:`, message);
                return false;
            }
        };

        if (this.mapInfo && this.mapInfo.regionData) {
            try {
                const mfoBuffer = this.mapInfo.regionData.buffer;
                await writeBinary(joinPath(this.mapDirPath, 'mapinfo.mfo'), mfoBuffer);
                report.metadata.mapinfo = 'written';
                console.log(`[Save] Wrote mapinfo.mfo (${mfoBuffer.byteLength} bytes)`);
                await writeMirrorBinary(
                    'mapinfo.mfo',
                    joinPath(this.rootDirPath, 'SR_GameServer', 'Data', 'navmesh', 'mapinfo.mfo'),
                    mfoBuffer,
                );
            } catch (err) {
                report.metadata.mapinfo = 'failed';
                report.warnings.push(`mapinfo.mfo write failed: ${err.message}`);
                console.warn(`[Save] Failed to write mapinfo.mfo:`, err.message);
            }
        }

        try {
            const objectIfoBuffer = await readBinary(joinPath(this.mapDirPath, 'object.ifo'));
            const mirroredToNavmesh = await writeMirrorBinary(
                'object.ifo',
                joinPath(this.rootDirPath, 'SR_GameServer', 'Data', 'navmesh', 'object.ifo'),
                objectIfoBuffer,
            );
            report.metadata.objectIfo = mirroredToNavmesh ? 'mirrored' : 'failed';
        } catch (err) {
            report.metadata.objectIfo = 'missing';
            report.warnings.push(`object.ifo mirror skipped: ${err.message}`);
            console.warn('[Save] object.ifo mirror skipped:', err.message);
        }

        // Write refregion.txt
        if (this.refRegionData && this.refRegionData.entries.size > 0) {
            try {
                const refRegionDir = joinPath('Media', 'server_dep', 'silkroad', 'textdata');
                await ensureDir(refRegionDir);
                // Same rule as the RefRegion editor: never write a row for a
                // region mapinfo.mfo marks inactive (no .nvm → server crash).
                const refEntries = new Map(
                    [...this.refRegionData.entries].map(([id, e]) => [id, { ...e }]),
                );
                const droppedRef = dropRegionsInactiveInMfo(refEntries, this.mapInfo);
                if (droppedRef.length > 0) {
                    report.warnings.push(
                        `refregion.txt: ${droppedRef.length} region(s) inactive in mapinfo.mfo left out ` +
                            `(the game server would fail to load them): ${describeRegionIDs(droppedRef)}`,
                    );
                }
                const refRegionText = serializeRefRegion({
                    headerLines: this.refRegionData.headerLines,
                    entries: refEntries,
                });
                await writeBinary(
                    joinPath(refRegionDir, 'refregion.txt'),
                    encodeTextFile(refRegionText, this.textFileFormats.refRegion),
                );
                report.metadata.refregion = 'written';
                console.log(`[Save] Wrote refregion.txt (${this.refRegionData.entries.size} entries)`);
            } catch (err) {
                report.metadata.refregion = 'failed';
                report.warnings.push(`refregion.txt write failed: ${err.message}`);
                console.warn(`[Save] Failed to write refregion.txt:`, err.message);
            }
        }

        const ghostAuditUnresolved = report.ghostAudit.issues.length > 0 && report.ghostAudit.repairedEntries === 0;
        if (!ghostAuditUnresolved) {
            this.objectLoader?.clearGhostAuditQueue?.();
        }

        if (onProgress) onProgress(100, 100, 'Done!');
        report.total = dirtyKeys.length;
        report.loaded = loaded;
        report.preserved = preserved;
        this.lastSaveReport = report;
        console.log('[Save Report]', report);
        return { total: dirtyKeys.length, loaded, preserved, report };
    }

    /**
     * Queue a second attempt for regions a regen failed to produce a .nvm for.
     *
     * Call AFTER `_mfoNvmDirty.clear()`. Keys that already used their retry are
     * dropped so a permanently ungeneratable region can't make every later save
     * run a pointless server pass; keys that succeeded this time get their
     * retry budget back, since the failure was evidently transient.
     * @param {{missingKeys?: string[], writtenKeys?: string[]}} result
     */
    _rearmFailedNVMs(result) {
        for (const key of result?.writtenKeys || []) this._nvmFailedOnce.delete(key);
        const missing = result?.missingKeys || [];
        let requeued = 0;
        for (const key of missing) {
            if (this._nvmFailedOnce.has(key)) continue;
            this._nvmFailedOnce.add(key);
            this._mfoNvmDirty.add(key);
            requeued++;
        }
        if (missing.length > 0) {
            console.warn(
                `[Save NVM] ${missing.length} region(s) produced no .nvm; ${requeued} queued for one retry ` +
                `on the next save, ${missing.length - requeued} already retried once.`,
            );
        }
    }

    /**
     * Reload .nvm files from disk for the given region keys (after an incremental
     * rebuild). The writeSet here is already pre-expanded by the caller to cover
     * all regions whose .nvm was actually written. Clears dirty flags on the
     * originally-dirty regions.
     */
    async _reloadNVMsFromDisk(writeSet, dirtyKeys = null) {
        let reloaded = 0;
        for (const key of writeSet) {
            if (!this.loadedRegions.has(key)) continue; // only reload regions currently in memory
            const data = this.loadedRegions.get(key);
            const [rx, ry] = key.split(',').map(Number);
            try {
                const regionID = (ry << 8) | rx;
                const nvmPath = joinPath(
                    this.dataDirPath,
                    'navmesh',
                    `nv_${regionID.toString(16).padStart(4, '0')}.nvm`,
                );
                const nvmBuffer = await readBinarySaved(nvmPath);
                const nvmData = parseNVM(nvmBuffer);
                // Preserve forced walkable overrides from previous nvmData
                initializeNvmWalkability(nvmData, data.nvmData?.forcedWalkable || null);
                data.nvmData = nvmData;
                reloaded++;
            } catch (err) {
                console.warn(`[Save NVM] Reload failed for ${key}:`, err.message);
            }
        }

        // Clear dirty flags on the originally-dirty regions (not the full writeSet,
        // which contains many regions we expanded purely for NVM correctness).
        const toClear = dirtyKeys || writeSet;
        for (const key of toClear) {
            const data = this.loadedRegions.get(key);
            if (data?.meshData) data.meshData.dirty = false;
            const o2 = this.objectLoader.regionO2Data.get(key);
            if (o2) o2.dirty = false;
            const pres = this._preservedRegions.get(key);
            if (pres?.meshData) pres.meshData.dirty = false;
            if (pres?.o2Data) pres.o2Data.dirty = false;
        }

        console.log(`[Save NVM] Reloaded ${reloaded} NVMs into memory`);
    }

    /**
     * Regenerate NVM files for ALL regions in the map directory.
     * Step 1: Save .m/.o2 for loaded/preserved regions (sync live data to disk).
     * Step 2: Read every .m/.o2 from disk and generate NVMs.
     */
    async regenerateAllNVMs(onProgress) {
        const preSaveFailures = [];

        // ─── Step 1: Save .m/.o2 for loaded regions ───
        const loadedKeys = [...new Set([...this.loadedRegions.keys(), ...this._preservedRegions.keys()])];

        if (loadedKeys.length > 0) {
            if (onProgress) onProgress(0, 100, 'Syncing live data...');

            // Same object pre-pass as saveAll: these .o2 files are written for
            // real, so pending neighbour purges and queued ghost removals must
            // land in them too. The queue itself is cleared by the next save.
            await this.objectLoader.waitForPendingO2Purges();
            await this.objectLoader.auditQueuedGhostObjects({ repair: true });

            // Sync 3D → meshData/o2Data
            for (const key of loadedKeys) {
                if (!this.loadedRegions.has(key)) continue;
                this.syncTerrainHeights(key);
                const group = this.objectLoader.regionObjects.get(key);
                if (group) {
                    const objs = [];
                    group.traverse((child) => {
                        if (child.userData?.uid !== undefined) objs.push(child);
                    });
                    for (const child of objs) {
                        this.objectLoader.syncObjectToO2(child);
                    }
                }
            }

            await this.objectLoader.waitForPendingO2Purges();

            // Serialize (.m/.o2) on the server, then write. This regenerates
            // every loaded/preserved region, so all of them go through the
            // round-trip, plus every o2-only region (force-loaded by a purge)
            // that has changes or receives a neighbour's cross-region refs.
            // crossRegion:true like saveAll: without the neighbour map a new or
            // moved border object lost its copies in the neighbouring files.
            if (onProgress) onProgress(5, 100, 'Serializing .m/.o2...');

            const resolveRegion = (key) => {
                if (this.loadedRegions.has(key)) {
                    return {
                        meshData: this.loadedRegions.get(key).meshData,
                        o2Data: this.objectLoader.regionO2Data.get(key),
                    };
                }
                const pres = this._preservedRegions.get(key);
                if (!pres) return { meshData: null, o2Data: this.objectLoader.regionO2Data.get(key) };
                return { meshData: pres.meshData, o2Data: pres.o2Data };
            };

            const allO2 = this._collectAllO2Data();
            const writeKeys = [...loadedKeys];
            for (const [key, o2Data] of allO2) {
                if (loadedKeys.includes(key)) continue;
                if (shouldSerializeRegion(o2Data, allO2)) writeKeys.push(key);
            }

            const meshStaging = new Map();
            const o2Targets = [];
            for (const key of writeKeys) {
                const { meshData, o2Data } = resolveRegion(key);
                if (meshData) meshStaging.set(key, encodeMeshStaging(meshData));
                if (o2Data) o2Targets.push(key);
            }

            const o2Manifest = o2Targets.length > 0
                ? buildO2Manifest(allO2)
                : null;

            const serialized = await serializeRegions({
                mesh: meshStaging,
                lightmaps: new Map(),
                o2Manifest,
                o2Targets,
                crossRegion: true,
                onProgress: (pct, msg) => {
                    if (onProgress) onProgress(5 + Math.round((pct / 100) * 30), 100, msg);
                },
            });

            const filesToWrite = [];
            const o2Reserialized = new Map();
            for (const key of writeKeys) {
                const [rx, ry] = key.split(',').map(Number);
                const folder = joinPath(this.mapDirPath, String(ry));
                const { meshData, o2Data } = resolveRegion(key);

                if (meshData) {
                    const mBytes = serialized.get(key)?.m;
                    if (!mBytes) throw new Error(`Serialized .m missing for region ${key}`);
                    filesToWrite.push({ path: joinPath(folder, `${rx}.m`), data: mBytes, owner: meshData });
                }
                if (o2Data) {
                    const o2Bytes = serialized.get(key)?.o2;
                    if (!o2Bytes) throw new Error(`Serialized .o2 missing for region ${key}`);
                    filesToWrite.push({ path: joinPath(folder, `${rx}.o2`), data: o2Bytes, owner: o2Data });
                    if (o2Bytes !== o2Data.rawBuffer) o2Reserialized.set(key, o2Data);
                }
            }

            const dirsNeeded = new Set(filesToWrite.map((f) => f.path.split('/').slice(0, -1).join('/')));
            for (const dir of dirsNeeded) await ensureDir(dir);

            const BATCH = 8;
            // A failed .m/.o2 write here silently feeds the NVM pass stale
            // terrain — it must not stay a console-only warning.
            for (let i = 0; i < filesToWrite.length; i += BATCH) {
                const batch = filesToWrite.slice(i, i + BATCH);
                const results = await Promise.allSettled(batch.map((f) => writeBinary(f.path, f.data)));
                for (let j = 0; j < results.length; j += 1) {
                    if (results[j].status !== 'rejected') {
                        // Keep rawBuffer == disk (see the same step in saveAll).
                        if (batch[j].owner) batch[j].owner.rawBuffer = toOwnedArrayBuffer(batch[j].data);
                        continue;
                    }
                    const message = results[j].reason?.message || String(results[j].reason);
                    preSaveFailures.push(`${batch[j].path}: ${message}`);
                    console.warn(`[RegenNVM] ${batch[j].path}:`, message);
                }
            }
            if (preSaveFailures.length > 0) {
                const preview = preSaveFailures.slice(0, 3).join('; ');
                throw new Error(
                    `Could not write ${preSaveFailures.length} source file(s) before NVM regeneration — ` +
                    `the navmesh would be built from stale terrain. ${preview}`,
                );
            }
            this._adoptWrittenO2(o2Reserialized);
            console.log(`[RegenNVM] Saved ${filesToWrite.length} files for ${writeKeys.length} regions`);
        }

        // ─── Step 2: Run NVM generation ───
        // Scan mapDir for all regions with .m files, then filter by MFO active.
        // Inactive regions are skipped: the GS won't load them, and emitting NVMs
        // for them would create cross-region link references that break pathing.
        const { regenNVMs } = await import('@/shared/game/serializers/nvm-regen');
        const allRegions = [];
        let skippedInactive = 0;
        const hasMfoFilter = typeof this.mapInfo?.hasRegion === 'function';
        try {
            const ryDirs = await listDir(this.mapDirPath);
            for (const entry of ryDirs) {
                if (!entry.isDirectory || !/^\d+$/.test(entry.name)) continue;
                const ry = parseInt(entry.name);
                const files = await listDir(joinPath(this.mapDirPath, entry.name));
                for (const f of files) {
                    if (f.isFile && f.name.endsWith('.m')) {
                        const rx = parseInt(f.name.replace('.m', ''));
                        if (isNaN(rx)) continue;
                        if (hasMfoFilter && !this.mapInfo.hasRegion(rx, ry)) {
                            skippedInactive++;
                            continue;
                        }
                        allRegions.push({ rx, ry });
                    }
                }
            }
        } catch (err) {
            console.error('[RegenNVM] Failed to scan map directory:', err.message);
        }

        if (allRegions.length === 0) {
            return { written: 0, total: 0 };
        }

        console.log(
            `[RegenNVM] Found ${allRegions.length} active regions (skipped ${skippedInactive} inactive) — single run`,
        );

        const isRegionActive = hasMfoFilter
            ? (rx, ry) => Boolean(this.mapInfo.hasRegion(rx, ry))
            : null;

        const result = await regenNVMs({
            mapDirPath: this.mapDirPath,
            dataDirPath: this.dataDirPath,
            rootDirPath: this.rootDirPath,
            regions: allRegions,
            isRegionActive,
            objectCacheContext: {
                rootDirPath: this.rootDirPath,
                dataIndex: this.dataIndex,
                objectInfoMap: this.objectLoader.objectInfoMap,
            },
            onProgress: (pct, msg) => {
                if (onProgress) onProgress(pct, 100, msg);
            },
        });

        this._mfoNvmDirty.clear();
        this._rearmFailedNVMs(result);

        return {
            written: result.written,
            total: allRegions.length,
            requested: result.requested ?? allRegions.length,
            missingKeys: result.missingKeys || [],
            errors: result.errors || [],
            missingCollisionIDs: result.missingCollisionIDs || [],
            gameServerMirror: result.gameServerMirror || null,
        };
    }

    // ─── Create Regions ───

    /**
     * Build a blank meshData with flat terrain at the given height and uniform texture.
     */
    _createBlankMeshData(textureID, height, waterType = -1, waterHeight = 0) {
        const blocks = [];
        for (let z = 0; z < 6; z++) {
            for (let x = 0; x < 6; x++) {
                const vertices = [];
                for (let i = 0; i < 289; i++) {
                    // 17×17
                    vertices.push({ height, textureID: textureID & 0x3ff, textureScale: 0, brightness: 128 });
                }
                const tiles = [];
                for (let i = 0; i < 256; i++) {
                    // 16×16
                    tiles.push({ flag: 0, blocked: false });
                }
                blocks.push({
                    xBlock: x,
                    zBlock: z,
                    flag: 0,
                    culled: false,
                    environmentID: 0,
                    vertices,
                    waterType,
                    waterWaveType: 0,
                    waterHeight,
                    tiles,
                    heightMax: height,
                    heightMin: height,
                    reserved: new Array(20).fill(0),
                });
            }
        }
        return { signature: 'JMXVMAPM1000', blocks, rawBuffer: null, dirty: true };
    }

    /**
     * Create fresh region(s) with flat terrain and empty objects.
     * @param {number} centerX - Center region X
     * @param {number} centerY - Center region Y
     * @param {number} radius - 0 = 1×1, 1 = 3×3, etc.
     * @param {number} textureID - Default texture ID for all vertices
     * @param {number} height - Flat terrain height
     * @returns {Promise<number>} Number of regions created
     */
    async createRegions(centerX, centerY, radius, textureID, height, waterType = -1, waterHeight = 0) {

        let created = 0;

        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const rx = centerX + dx;
                const ry = centerY + dy;
                if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
                const key = `${rx},${ry}`;

                // Build fresh data
                const meshData = this._createBlankMeshData(textureID, height, waterType, waterHeight);
                const o2Data = createEmptyO2Data((ry << 8) | rx);

                // Unload existing if loaded
                const existing = this.loadedRegions.get(key);
                if (existing) {
                    if (existing.terrain) {
                        this.scene.remove(existing.terrain);
                        existing.terrain.geometry.dispose();
                        _disposeTerrainMaterial(existing.terrain.material);
                    }
                    if (existing.water) {
                        this.scene.remove(existing.water);
                        existing.water.traverse((child) => {
                            if (child.geometry) child.geometry.dispose();
                            if (child.material) child.material.dispose();
                        });
                    }
                    this.loadedRegions.delete(key);
                    this.objectLoader.unloadRegionObjects(rx, ry);
                }
                this._preservedRegions.delete(key);
                this.failedRegions.delete(key);

                // Create terrain + water meshes
                const { centerX: cx, centerY: cy } = this._bounds;
                let terrainMesh;
                const gpuData = await this._buildTerrainGPUData(meshData);
                if (gpuData) {
                    terrainMesh = createTerrainMeshGPU(meshData, rx - cx, ry - cy, gpuData);
                } else {
                    const textureCanvas = await this._buildCompositeTexture(meshData);
                    terrainMesh = createTerrainMesh(meshData, rx - cx, ry - cy, textureCanvas);
                }
                this.scene.add(terrainMesh);

                const waterMesh = createWaterMesh(meshData, rx - cx, ry - cy);
                if (waterMesh) this.scene.add(waterMesh);

                // NVM will be generated server-side when the user saves
                this.loadedRegions.set(key, { terrain: terrainMesh, water: waterMesh, meshData, nvmData: null });
                this.objectLoader.regionO2Data.set(key, o2Data);

                created++;
                console.log(`[Create] Region ${key} created (texture=${textureID}, height=${height})`);
            }
        }

        return created;
    }

    // ─── Copy Regions ───

    /**
     * Copy region(s) from source to destination, including terrain (.m) and objects (.o2).
     * @param {number} srcX - Source center region X
     * @param {number} srcY - Source center region Y
     * @param {number} dstX - Destination center region X
     * @param {number} dstY - Destination center region Y
     * @param {number} radius - 0 = 1×1, 1 = 3×3, 2 = 5×5, etc.
     * @returns {Promise<number>} Number of regions successfully copied
     */
    async copyRegions(srcX, srcY, dstX, dstY, radius = 0) {

        let copied = 0;

        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const sx = srcX + dx;
                const sy = srcY + dy;
                const tx = dstX + dx;
                const ty = dstY + dy;
                const srcKey = `${sx},${sy}`;
                const dstKey = `${tx},${ty}`;

                // ── 1. Read source meshData + o2Data ──
                let meshData = null;
                let o2Data = null;

                const loaded = this.loadedRegions.get(srcKey);
                if (loaded) {
                    meshData = loaded.meshData;
                    o2Data = this.objectLoader.regionO2Data.get(srcKey) || null;
                } else if (this._preservedRegions.has(srcKey)) {
                    const pres = this._preservedRegions.get(srcKey);
                    meshData = pres.meshData;
                    o2Data = pres.o2Data;
                } else {
                    // Read from disk
                    try {
                        const mPath = joinPath(this.mapDirPath, String(sy), `${sx}.m`);
                        meshData = parseMesh(await readBinary(mPath));

                        try {
                            const o2Path = joinPath(this.mapDirPath, String(sy), `${sx}.o2`);
                            const fileRegionID = (sy << 8) | sx;
                            o2Data = parseO2(await readBinary(o2Path), fileRegionID);
                        } catch {
                            // No .o2 file — that's OK
                        }
                    } catch (err) {
                        console.warn(`[Copy] Failed to read source ${srcKey}:`, err.message);
                        continue;
                    }
                }

                if (!meshData) {
                    console.warn(`[Copy] No meshData for source ${srcKey}`);
                    continue;
                }

                // ── 1b. Copy source .t (lightmap) file ──
                try {
                    let tBuffer = this._copiedTFiles.get(srcKey);
                    if (!tBuffer) {
                        const tPath = joinPath(this.mapDirPath, String(sy), `${sx}.t`);
                        tBuffer = await readBinary(tPath);
                    }
                    if (tBuffer) {
                        this._copiedTFiles.set(dstKey, tBuffer);
                        console.log(`[Copy] ${srcKey}.t → ${dstKey}.t (${tBuffer.byteLength} bytes)`);
                    }
                } catch {
                    // No .t file for source — a default will be generated during save
                    console.log(`[Copy] No .t for source ${srcKey} — will generate default on save`);
                }

                // ── 2. Deep clone meshData (.m is local, no remap needed) ──
                const clonedMesh = structuredClone(meshData);
                // Mark dirty so it gets saved
                clonedMesh.dirty = true;

                // ── 3. Deep clone o2Data re-homed to the destination region ──
                const clonedO2 = o2Data ? cloneO2DataForRegion(o2Data, (ty << 8) | tx) : null;

                // ── 4. Unload destination if loaded ──
                const existingDst = this.loadedRegions.get(dstKey);
                if (existingDst) {
                    if (existingDst.terrain) {
                        this.scene.remove(existingDst.terrain);
                        existingDst.terrain.geometry.dispose();
                        _disposeTerrainMaterial(existingDst.terrain.material);
                    }
                    if (existingDst.water) {
                        this.scene.remove(existingDst.water);
                        existingDst.water.traverse((child) => {
                            if (child.geometry) child.geometry.dispose();
                            if (child.material) child.material.dispose();
                        });
                    }
                    this.loadedRegions.delete(dstKey);
                    this.objectLoader.unloadRegionObjects(tx, ty);
                }
                this._preservedRegions.delete(dstKey);
                this.failedRegions.delete(dstKey);

                // ── 5. Recreate destination ──
                const { centerX, centerY } = this._bounds;
                let terrainMesh;
                const gpuData = await this._buildTerrainGPUData(clonedMesh);
                if (gpuData) {
                    terrainMesh = createTerrainMeshGPU(clonedMesh, tx - centerX, ty - centerY, gpuData);
                } else {
                    const textureCanvas = await this._buildCompositeTexture(clonedMesh);
                    terrainMesh = createTerrainMesh(clonedMesh, tx - centerX, ty - centerY, textureCanvas);
                }
                this.scene.add(terrainMesh);

                const waterMesh = createWaterMesh(clonedMesh, tx - centerX, ty - centerY);
                if (waterMesh) this.scene.add(waterMesh);

                // NVM will be generated server-side when the user saves
                this.loadedRegions.set(dstKey, {
                    terrain: terrainMesh,
                    water: waterMesh,
                    meshData: clonedMesh,
                    nvmData: null,
                });

                // Store o2Data and spawn 3D objects
                if (clonedO2) {
                    this.objectLoader.regionO2Data.set(dstKey, clonedO2);
                    const { worldX, worldZ } = this.regionWorldOffset(tx, ty);
                    await this.objectLoader.spawnRegionObjectsFromData(tx, ty, worldX, worldZ);
                }

                // ── 6. Copy minimap tile ──
                try {
                    const minimapDir = joinPath(this.rootDirPath, 'Media', 'minimap');
                    const srcTile = joinPath(minimapDir, `${sx}x${sy}.ddj`);
                    const dstTile = joinPath(minimapDir, `${tx}x${ty}.ddj`);
                    const tileBuf = await readBinary(srcTile);
                    await ensureDir(minimapDir);
                    await writeBinary(dstTile, tileBuf);
                    console.log(`[Copy] Minimap ${sx}x${sy}.ddj → ${tx}x${ty}.ddj`);
                } catch {
                    console.log(`[Copy] No minimap tile for ${srcKey}`);
                }

                // ── 7. Copy RefRegion entry ──
                if (this.refRegionData) {
                    const srcID = (sy << 8) | sx;
                    const dstID = (ty << 8) | tx;
                    const srcRef = this.refRegionData.entries.get(srcID);
                    if (srcRef) {
                        const clonedRef = { ...srcRef, wRegionID: dstID, X: tx, Z: ty };
                        this.refRegionData.entries.set(dstID, clonedRef);
                        this.markRefRegionChanged(dstID);
                        console.log(`[Copy] RefRegion ${srcID} → ${dstID}`);
                    }
                }

                // ── 8. Copy RegionInfo zones (music) ──
                if (this.regionInfoData) {
                    for (const zone of this.regionInfoData.zones) {
                        const hasSrc = zone.regions.some((r) => r.rx === sx && r.ry === sy);
                        if (!hasSrc) continue;
                        const hasDst = zone.regions.some((r) => r.rx === tx && r.ry === ty);
                        if (!hasDst) {
                            zone.regions.push({ rx: tx, ry: ty, shape: 'ALL' });
                            console.log(`[Copy] RegionInfo zone "${zone.name}" ← (${tx},${ty})`);
                        }
                    }
                }

                copied++;
                console.log(`[Copy] ${srcKey} → ${dstKey} OK`);
            }
        }

        // Invalidate minimap cache so it gets rebuilt
        this._minimapCache.clear();

        return copied;
    }

    /**
     * Paste regions from an in-memory chunk manifest + files dict at a target origin.
     * Mirrors copyRegions but sources buffers from a zip files dict instead of disk.
     *
     * @param {ChunkManifest} manifest
     * @param {Record<string, Uint8Array>} files - zip entries, paths like "regions/<y>/<x>.m"
     * @param {number} targetX1 - target origin region X (top-left of pasted rectangle)
     * @param {number} targetY1 - target origin region Y (top-left of pasted rectangle)
     * @param {(stage:string, current:number, total:number) => void} [onProgress]
     * @returns {Promise<number>} number of regions pasted
     */
    async pasteChunk(manifest, files, targetX1, targetY1, onProgress) {
        const offsetX = targetX1 - manifest.origin.x1;
        const offsetY = targetY1 - manifest.origin.y1;
        let pasted = 0;
        const total = manifest.regions.length;
        let processed = 0;

        for (const entry of manifest.regions) {
            const sx = entry.x;
            const sy = entry.y;
            const tx = sx + offsetX;
            const ty = sy + offsetY;
            const dstKey = `${tx},${ty}`;

            processed++;
            if (tx < 0 || ty < 0 || tx > 255 || ty > 127) {
                onProgress?.('paste', processed, total);
                continue;
            }

            const mBuf = files[`regions/${sy}/${sx}.m`];
            if (!mBuf) {
                console.warn(`[ChunkPaste] Missing .m for ${sx},${sy}`);
                onProgress?.('paste', processed, total);
                continue;
            }

            let meshData;
            try {
                meshData = parseMesh(mBuf.buffer.slice(mBuf.byteOffset, mBuf.byteOffset + mBuf.byteLength));
            } catch (err) {
                console.warn(`[ChunkPaste] parseMesh fail ${sx},${sy}:`, err.message);
                onProgress?.('paste', processed, total);
                continue;
            }

            let o2Data = null;
            const o2Buf = files[`regions/${sy}/${sx}.o2`];
            if (o2Buf) {
                try {
                    const srcFileRegionID = (sy << 8) | sx;
                    o2Data = parseO2(
                        o2Buf.buffer.slice(o2Buf.byteOffset, o2Buf.byteOffset + o2Buf.byteLength),
                        srcFileRegionID,
                    );
                } catch (err) {
                    console.warn(`[ChunkPaste] parseO2 fail ${sx},${sy}:`, err.message);
                }
            }

            const tBuf = files[`regions/${sy}/${sx}.t`];
            if (tBuf) {
                this._copiedTFiles.set(
                    dstKey,
                    tBuf.buffer.slice(tBuf.byteOffset, tBuf.byteOffset + tBuf.byteLength),
                );
            }

            const clonedMesh = structuredClone(meshData);
            clonedMesh.dirty = true;

            const clonedO2 = o2Data ? cloneO2DataForRegion(o2Data, (ty << 8) | tx) : null;

            const existingDst = this.loadedRegions.get(dstKey);
            if (existingDst) {
                if (existingDst.terrain) {
                    this.scene.remove(existingDst.terrain);
                    existingDst.terrain.geometry.dispose();
                    _disposeTerrainMaterial(existingDst.terrain.material);
                }
                if (existingDst.water) {
                    this.scene.remove(existingDst.water);
                    existingDst.water.traverse((child) => {
                        if (child.geometry) child.geometry.dispose();
                        if (child.material) child.material.dispose();
                    });
                }
                this.loadedRegions.delete(dstKey);
                this.objectLoader.unloadRegionObjects(tx, ty);
            }
            this._preservedRegions.delete(dstKey);
            this.failedRegions.delete(dstKey);

            const { centerX, centerY } = this._bounds;
            let terrainMesh;
            const gpuData = await this._buildTerrainGPUData(clonedMesh);
            if (gpuData) {
                terrainMesh = createTerrainMeshGPU(clonedMesh, tx - centerX, ty - centerY, gpuData);
            } else {
                const textureCanvas = await this._buildCompositeTexture(clonedMesh);
                terrainMesh = createTerrainMesh(clonedMesh, tx - centerX, ty - centerY, textureCanvas);
            }
            this.scene.add(terrainMesh);

            const waterMesh = createWaterMesh(clonedMesh, tx - centerX, ty - centerY);
            if (waterMesh) this.scene.add(waterMesh);

            this.loadedRegions.set(dstKey, {
                terrain: terrainMesh,
                water: waterMesh,
                meshData: clonedMesh,
                nvmData: null,
            });

            if (clonedO2) {
                this.objectLoader.regionO2Data.set(dstKey, clonedO2);
                const { worldX, worldZ } = this.regionWorldOffset(tx, ty);
                await this.objectLoader.spawnRegionObjectsFromData(tx, ty, worldX, worldZ);
            }

            const minimapBuf = files[`minimap/${sx}x${sy}.ddj`];
            if (minimapBuf) {
                try {
                    const minimapDir = joinPath(this.rootDirPath, 'Media', 'minimap');
                    const dstTile = joinPath(minimapDir, `${tx}x${ty}.ddj`);
                    await ensureDir(minimapDir);
                    await writeBinary(
                        dstTile,
                        minimapBuf.buffer.slice(minimapBuf.byteOffset, minimapBuf.byteOffset + minimapBuf.byteLength),
                    );
                } catch (err) {
                    console.warn(`[ChunkPaste] minimap write fail ${tx}x${ty}:`, err.message);
                }
            }

            // MFO active bit
            const srcWRegionID = (sy << 8) | sx;
            if (manifest.mfo?.[String(srcWRegionID)]) {
                this.mapInfo.setRegionActive(tx, ty, true);
                this.markRegionMfoChanged(tx, ty);
            }

            // RefRegion entry (only if chunk includes continent info)
            if (manifest.includeContinentInfo && Array.isArray(manifest.refRegion) && this.refRegionData) {
                const srcRef = manifest.refRegion.find((r) => r.wRegionID === srcWRegionID);
                if (srcRef) {
                    const dstID = (ty << 8) | tx;
                    const clonedRef = { ...srcRef, wRegionID: dstID, X: tx, Z: ty };
                    this.refRegionData.entries.set(dstID, clonedRef);
                    this.markRefRegionChanged(dstID);
                }
            }

            // RegionInfo zones — append target region to any zone whose name matches a chunk zone
            if (this.regionInfoData && Array.isArray(manifest.regionInfoZones)) {
                const zoneNameSet = new Set(manifest.regionInfoZones);
                for (const zone of this.regionInfoData.zones) {
                    if (!zoneNameSet.has(zone.name)) continue;
                    const hasDst = zone.regions.some((r) => r.rx === tx && r.ry === ty);
                    if (!hasDst) {
                        zone.regions.push({ rx: tx, ry: ty, shape: 'ALL' });
                    }
                }
            }

            pasted++;
            onProgress?.('paste', processed, total);
            await new Promise((resolve) => setTimeout(resolve, 0));
        }

        this._minimapCache.clear();
        return pasted;
    }

    // ─── Delete Regions ───

    /**
     * Delete region(s) — replace with flat terrain + empty objects, deactivate MFO.
     * @param {number} centerX - Center region X
     * @param {number} centerY - Center region Y
     * @param {number} radius - 0 = 1×1, 1 = 3×3, etc.
     * @returns {Promise<number>} Number of regions deleted
     */
    async deleteRegions(centerX, centerY, radius = 0) {
        let deleted = 0;

        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const rx = centerX + dx;
                const ry = centerY + dy;
                if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
                const key = `${rx},${ry}`;

                // Build blank data
                const meshData = this._createBlankMeshData(1, 0);
                const o2Data = createEmptyO2Data((ry << 8) | rx);

                // Unload existing if loaded
                const existing = this.loadedRegions.get(key);
                if (existing) {
                    if (existing.terrain) {
                        this.scene.remove(existing.terrain);
                        existing.terrain.geometry.dispose();
                        _disposeTerrainMaterial(existing.terrain.material);
                    }
                    if (existing.water) {
                        this.scene.remove(existing.water);
                        existing.water.traverse((child) => {
                            if (child.geometry) child.geometry.dispose();
                            if (child.material) child.material.dispose();
                        });
                    }
                    this.loadedRegions.delete(key);
                    this.objectLoader.unloadRegionObjects(rx, ry);
                }
                this._preservedRegions.delete(key);
                this.failedRegions.delete(key);

                // Deactivate MFO
                this.mapInfo.setRegionActive(rx, ry, false);
                this.markRegionMfoChanged(rx, ry);

                // Rebuild terrain mesh
                const { centerX: cx, centerY: cy } = this._bounds;
                let terrainMesh;
                const gpuData = await this._buildTerrainGPUData(meshData);
                if (gpuData) {
                    terrainMesh = createTerrainMeshGPU(meshData, rx - cx, ry - cy, gpuData);
                } else {
                    const textureCanvas = await this._buildCompositeTexture(meshData);
                    terrainMesh = createTerrainMesh(meshData, rx - cx, ry - cy, textureCanvas);
                }
                this.scene.add(terrainMesh);

                const waterMesh = createWaterMesh(meshData, rx - cx, ry - cy);
                if (waterMesh) this.scene.add(waterMesh);

                this.loadedRegions.set(key, { terrain: terrainMesh, water: waterMesh, meshData, nvmData: null });
                this.objectLoader.regionO2Data.set(key, o2Data);

                deleted++;
                console.log(`[Delete] Region ${key} replaced with blank terrain`);
            }
        }

        return deleted;
    }

    getMinX() {
        return this._bounds?.minX ?? 0;
    }
    getMaxX() {
        return this._bounds?.maxX ?? 255;
    }
    getMinY() {
        return this._bounds?.minY ?? 0;
    }
    getMaxY() {
        return this._bounds?.maxY ?? 127;
    }
    getCenterX() {
        return this._bounds?.centerX ?? 128;
    }
    getCenterY() {
        return this._bounds?.centerY ?? 64;
    }
    getBounds() {
        return this._bounds ?? { centerX: 128, centerY: 64 };
    }

    // ─── RefRegion helpers ───

    addRefRegionEntry(x, y) {
        if (!this.refRegionData) return;
        const id = (y << 8) | x;
        // Marked even when the row exists: it may be a row kept in memory for
        // an MFO-inactive region, i.e. one the _RefRegion snapshot left out.
        this.markRefRegionChanged(id);
        if (this.refRegionData.entries.has(id)) return;
        const entry = createDefaultEntry(x, y);
        this.refRegionData.entries.set(id, entry);
        console.log(`[RefRegion] Auto-created entry for (${x}, ${y}) id=${id}`);
    }

    removeRefRegionEntry(x, y) {
        if (!this.refRegionData) return;
        const id = (y << 8) | x;
        const entry = this.refRegionData.entries.get(id);
        if (!entry) return;
        this.refRegionData.entries.delete(id);
        this._refRegionDeleted.push(entry);
        this.markRefRegionChanged(id);
        console.log(`[RefRegion] Auto-removed entry for (${x}, ${y}) id=${id}`);
    }

    // Every in-memory edit of a refregion row must land here: refregion.txt is
    // rewritten from refRegionData on save, and the ids collected here are what
    // syncRefRegionSnapshot (map-runtime-refregion-sync.ts) pushes into the
    // local _RefRegion snapshot afterwards — otherwise the DB push never sees
    // the change and the server keeps the old row.
    markRefRegionChanged(id) {
        this._refRegionChanged.add(id);
    }
}
