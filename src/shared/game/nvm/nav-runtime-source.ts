/**
 * The editor side of the navigation runtime (nav-runtime.ts): the region meshes are built
 * from the .nvm data the loader already parsed (loader.loadedRegions.get("rx,ry").nvmData),
 * the object meshes are read lazily from the BMS files the way the game's map loader finds
 * them (CMapLoader::LoadObjMesh: .cpd -> resource, .bsr -> collision mesh name, .bms).
 *
 * Also converts between the editor's scene coordinates (X mirrored, centred on the loaded
 * bounds) and the game's region-local coordinates.
 */

import { parseBSR } from '@/shared/game/parsers/bsr';
import { parseCPD } from '@/shared/game/parsers/cpd';
import {
    NavMeshObj,
    NavMeshTerrain,
    NavRegionManager,
    REGION_SIZE,
    type NavPlace,
    type NavWorld,
    type NvmSource,
} from './nav-runtime';

/** The parts of the editor's loader this source reads. */
export interface NavLoaderLike {
    loadedRegions: Map<string, { nvmData?: unknown } | undefined>;
    _bounds: { centerX: number; centerY: number } | null;
    objectLoader?: { objectInfoMap?: Map<number, { path: string; isCPD?: boolean }> | null } | null;
    _readDataFile(path: string): Promise<ArrayBuffer | null>;
}

interface RegionEntry {
    nvm: NvmSource;
    mesh: NavMeshTerrain;
}

export class EditorNavSource implements NavWorld {
    readonly manager: NavRegionManager;
    private readonly loader: NavLoaderLike;
    private readonly regions = new Map<number, RegionEntry>();
    private readonly objMeshes = new Map<number, NavMeshObj | null>();
    private readonly objPending = new Map<number, Promise<void>>();

    constructor(loader: NavLoaderLike) {
        this.loader = loader;
        this.manager = new NavRegionManager(this);
    }

    /** Forget the object meshes read so far (after BMS edits). */
    clearObjectMeshes(): void {
        this.objMeshes.clear();
        this.regions.clear();
    }

    private nvmOf(regionID: number): NvmSource | null {
        const rx = regionID & 0xff;
        const ry = (regionID >> 8) & 0xff;
        const data = this.loader.loadedRegions?.get(`${rx},${ry}`);
        return (data?.nvmData as NvmSource | undefined) ?? null;
    }

    /** True when the region is loaded with .nvm data. */
    hasNvm(regionID: number): boolean {
        return this.nvmOf(regionID) !== null;
    }

    /**
     * NavWorld: the terrain mesh of the region. Built once every object mesh it uses has
     * been read (null until then: the read is started), rebuilt when the loader's nvmData
     * object changes (regen / reload).
     */
    getRegionMesh(regionID: number): NavMeshTerrain | null {
        const nvm = this.nvmOf(regionID);
        if (!nvm) {
            this.regions.delete(regionID);
            return null;
        }
        const entry = this.regions.get(regionID);
        if (entry && entry.nvm === nvm) return entry.mesh;

        const ids = [...new Set((nvm.nvmObjects || []).map((o) => o.id >>> 0))];
        const missing = ids.filter((id) => !this.objMeshes.has(id));
        if (missing.length > 0) {
            for (const id of missing) this.requestObjMesh(id);
            return null;
        }
        const mesh = new NavMeshTerrain(regionID, nvm, this, (id) => this.objMeshes.get(id) ?? null);
        this.regions.set(regionID, { nvm, mesh });
        return mesh;
    }

    /** Starts building the region and its 8 neighbours (the moves look them up). */
    prefetchAround(regionID: number): void {
        const rx = regionID & 0xff;
        const rz = (regionID >> 8) & 0xff;
        for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
                const x = rx + dx;
                const z = rz + dz;
                if (x < 0 || x > 255 || z < 0 || z > 127) continue;
                this.getRegionMesh((z << 8) | x);
            }
        }
    }

    /** The place still points into the current mesh of its region. */
    isPlaceCurrent(place: NavPlace): boolean {
        const mesh = this.regions.get(place.region)?.mesh;
        if (!mesh || mesh !== this.getRegionMesh(place.region)) return false;
        const cell = place.cell;
        if (!cell) return false;
        if (cell.isTri) return place.inst !== null && place.inst.terrain === mesh;
        return cell.mesh === mesh;
    }

    private requestObjMesh(objIndex: number): void {
        if (this.objPending.has(objIndex)) return;
        const p = this.loadObjMesh(objIndex)
            .catch((err) => {
                console.warn(`[NavRuntime] object ${objIndex}: ${err?.message || err}`);
                return null;
            })
            .then((mesh) => {
                this.objMeshes.set(objIndex, mesh);
                this.objPending.delete(objIndex);
            });
        this.objPending.set(objIndex, p);
    }

    /** CMapLoader::LoadObjMesh (sub_9AA540) by the last character of the object.ifo name. */
    private async loadObjMesh(objIndex: number): Promise<NavMeshObj | null> {
        const info = this.loader.objectLoader?.objectInfoMap?.get(objIndex);
        if (!info?.path) return null;
        let path = info.path.replace(/\\/g, '/').toLowerCase();
        // 'f': a dungeon mesh (CRTNavMeshDungeon) — not ported.
        if (path.endsWith('f')) return null;
        if (path.endsWith('d')) {
            // LoadCompoundMesh: the resource name of the .cpd.
            const buf = await this.loader._readDataFile(path);
            if (!buf) return null;
            path = parseCPD(buf).collisionResourcePath || '';
            if (!path) return null;
        }
        if (path.endsWith('r')) {
            // LoadResourceMesh: the collision mesh name of the .bsr (header offset 7).
            const buf = await this.loader._readDataFile(path);
            if (!buf) return null;
            const root = parseBSR(buf)?.boundingBox?.rootMesh;
            if (!root) return null;
            path = String(root).replace(/\\/g, '/').toLowerCase();
        }
        const bms = await this.loader._readDataFile(path);
        if (!bms) return null;
        return NavMeshObj.fromBMS(bms);
    }

    // ── Coordinates ──

    /** Scene (x, z) -> game region and region-local x / z; null before the map is loaded. */
    sceneToGame(sx: number, sz: number): { region: number; x: number; z: number } | null {
        const b = this.loader._bounds;
        if (!b) return null;
        const gx = b.centerX * REGION_SIZE + REGION_SIZE / 2 - sx;
        const gz = sz + b.centerY * REGION_SIZE + REGION_SIZE / 2;
        const rx = Math.floor(gx / REGION_SIZE);
        const rz = Math.floor(gz / REGION_SIZE);
        if (rx < 0 || rx > 255 || rz < 0 || rz > 255) return null;
        return { region: ((rz << 8) | rx) & 0xffff, x: gx - rx * REGION_SIZE, z: gz - rz * REGION_SIZE };
    }

    /** Game region-local x / z -> scene (x, z). */
    gameToScene(region: number, x: number, z: number): { x: number; z: number } {
        const b = this.loader._bounds ?? { centerX: 0, centerY: 0 };
        const gx = (region & 0xff) * REGION_SIZE + x;
        const gz = ((region >> 8) & 0xff) * REGION_SIZE + z;
        return { x: b.centerX * REGION_SIZE + REGION_SIZE / 2 - gx, z: gz - b.centerY * REGION_SIZE - REGION_SIZE / 2 };
    }
}
