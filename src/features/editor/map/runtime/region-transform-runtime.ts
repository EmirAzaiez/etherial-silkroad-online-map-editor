// @ts-nocheck
/**
 * Loader-level helpers to read, unload and rewrite a region's mesh + o2 data
 * around a flip/rotate transform. Used by the world editor (multi-region
 * selection) and by the per-region tool (single region under the camera).
 *
 * The actual transform math lives in `region-transform.ts`; this module
 * handles the IO/scene side around it.
 */
import {
    transformGridIndex,
    transformMeshData,
    transformO2Data,
    type RegionTransformOp,
} from '@/shared/game/engine/region-transform';
import { parseT, createWhiteLightmap, TILE_LIGHTMAP_SIZE } from '@/shared/game/parsers/lightmap';

/**
 * The lightmap a save would write for this region: unsaved Shadow brush paint
 * first, then the .t cached this session (last save, region paste), then the
 * one loaded from disk, then the .t on disk. Null when there is none.
 */
async function readLightmapForTransform(loader: any, rx: number, ry: number) {
    const key = `${rx},${ry}`;
    const live = loader._lightmapForKey?.(key) ?? null;
    if (live?._dirty) return live;
    const cached = loader._copiedTFiles?.get(key);
    if (cached) {
        try {
            const buffer = cached instanceof ArrayBuffer
                ? cached
                : cached.buffer.slice(cached.byteOffset, cached.byteOffset + cached.byteLength);
            return parseT(buffer);
        } catch {
            // Unreadable cache entry — fall through to the loaded / disk copy
        }
    }
    if (live) return live;
    try {
        const { readBinary, joinPath } = await import('@/shared/game/engine/fs');
        return parseT(await readBinary(joinPath(loader.mapDirPath, String(ry), `${rx}.t`)));
    } catch {
        return null;
    }
}

/**
 * Flip/rotate a lightmap exactly like `transformMeshData` moves the terrain
 * under it. Both arrays are stored like the heightmap grid (row = z, col = x):
 * lightmap96 one byte per tile, hiResRGBA its 512×512 upscale. The result is
 * dirty so the transformed .t is written on save instead of the stale file.
 */
export function transformLightmap(lightmap: any | null, op: RegionTransformOp) {
    const src = lightmap ?? createWhiteLightmap();
    const lo = TILE_LIGHTMAP_SIZE;
    const lightmap96 = new Uint8Array(lo * lo);
    for (let z = 0; z < lo; z++) {
        for (let x = 0; x < lo; x++) {
            const [nx, nz] = transformGridIndex(x, z, lo, op);
            lightmap96[nz * lo + nx] = src.lightmap96[z * lo + x];
        }
    }
    const hi = src.hiResWidth;
    const hiResRGBA = new Uint8Array(src.hiResRGBA.length);
    for (let z = 0; z < hi; z++) {
        for (let x = 0; x < hi; x++) {
            const [nx, nz] = transformGridIndex(x, z, hi, op);
            const from = (z * hi + x) * 4;
            const to = (nz * hi + nx) * 4;
            for (let k = 0; k < 4; k++) hiResRGBA[to + k] = src.hiResRGBA[from + k];
        }
    }
    return { lightmap96, hiResRGBA, hiResWidth: hi, hiResHeight: hi, _dirty: true };
}

export async function readRegionDataForTransform(loader: any, rx: number, ry: number) {
    const key = `${rx},${ry}`;

    if (loader.loadedRegions.has(key)) {
        loader.syncTerrainHeights?.(key);
        const data = loader.loadedRegions.get(key);
        return {
            meshData: data.meshData,
            o2Data: loader.objectLoader.regionO2Data.get(key) ?? null,
            lightmap: await readLightmapForTransform(loader, rx, ry),
            wasLoaded: true,
        };
    }

    if (loader._preservedRegions?.has(key)) {
        const pres = loader._preservedRegions.get(key);
        return {
            meshData: pres.meshData,
            o2Data: pres.o2Data ?? null,
            lightmap: await readLightmapForTransform(loader, rx, ry),
            wasLoaded: false,
        };
    }

    const { parseMesh } = await import('@/shared/game/parsers/mesh');
    const { parseO2 } = await import('@/shared/game/parsers/o2');
    const { readBinary, joinPath } = await import('@/shared/game/engine/fs');

    try {
        const mPath = joinPath(loader.mapDirPath, String(ry), `${rx}.m`);
        const meshData = parseMesh(await readBinary(mPath));
        let o2Data = null;
        try {
            const o2Path = joinPath(loader.mapDirPath, String(ry), `${rx}.o2`);
            // The file's region ID is what separates home objects from foreign
            // refs; without it records merge by uid and real objects are lost.
            o2Data = parseO2(await readBinary(o2Path), (ry << 8) | rx);
        } catch {
            // No .o2 — fine
        }
        return { meshData, o2Data, lightmap: await readLightmapForTransform(loader, rx, ry), wasLoaded: false };
    } catch {
        return null;
    }
}

export function unloadRegionFromScene(loader: any, rx: number, ry: number) {
    const key = `${rx},${ry}`;
    const existing = loader.loadedRegions.get(key);
    if (existing) {
        if (existing.terrain) {
            loader.scene.remove(existing.terrain);
            existing.terrain.geometry.dispose();
            const mat = existing.terrain.material;
            if (mat.map) mat.map.dispose();
            if (mat.uniforms) {
                if (mat.uniforms.uTileTextures?.value) mat.uniforms.uTileTextures.value.dispose();
                if (mat.uniforms.uIndexMap?.value) mat.uniforms.uIndexMap.value.dispose();
                if (mat.uniforms.uBrightnessMap?.value) mat.uniforms.uBrightnessMap.value.dispose();
                if (mat.uniforms.uLightmap?.value) mat.uniforms.uLightmap.value.dispose();
            }
            mat.dispose();
        }
        if (existing.water) {
            loader.scene.remove(existing.water);
            existing.water.traverse((child: any) => {
                if (child.geometry) child.geometry.dispose();
                if (child.material) child.material.dispose();
            });
        }
        loader.loadedRegions.delete(key);
        loader.objectLoader.unloadRegionObjects(rx, ry);
    }
    loader._preservedRegions?.delete(key);
    loader.failedRegions?.delete(key);
}

export async function writeTransformedRegion(
    loader: any,
    rx: number,
    ry: number,
    meshData: any,
    o2Data: any | null,
    lightmap: any | null = null,
) {
    const { createTerrainMesh, createTerrainMeshGPU, createWaterMesh } = await import(
        '@/shared/game/engine/terrain'
    );

    const key = `${rx},${ry}`;
    const { centerX, centerY } = loader._bounds;

    let terrainMesh: any;
    const gpuData = await loader._buildTerrainGPUData(meshData, lightmap);
    if (gpuData) {
        terrainMesh = createTerrainMeshGPU(meshData, rx - centerX, ry - centerY, gpuData);
    } else {
        const textureCanvas = await loader._buildCompositeTexture(meshData);
        terrainMesh = createTerrainMesh(meshData, rx - centerX, ry - centerY, textureCanvas);
    }
    loader.scene.add(terrainMesh);

    const waterMesh = createWaterMesh(meshData, rx - centerX, ry - centerY);
    if (waterMesh) loader.scene.add(waterMesh);

    loader.loadedRegions.set(key, {
        terrain: terrainMesh,
        water: waterMesh,
        meshData,
        nvmData: null,
        lightmap,
    });
    // The cached .t describes this cell's pre-transform content.
    if (lightmap) loader._copiedTFiles?.delete(key);

    if (o2Data) {
        loader.objectLoader.regionO2Data.set(key, o2Data);
        const { worldX, worldZ } = loader.regionWorldOffset(rx, ry);
        await loader.objectLoader.spawnRegionObjectsFromData(rx, ry, worldX, worldZ);
    }

    loader.markRegionMfoChanged?.(rx, ry);
}

/**
 * Apply a flip/rotate transform to a single region in-place. The region keeps
 * its grid coordinates — only the interior (heightmap, textures, water, env
 * IDs, object positions/yaw, baked lightmap) is transformed. Cross-region LOD
 * copies in the o2 file are dropped (matching world-editor convention).
 */
export async function applySingleRegionTransform(loader: any, rx: number, ry: number, op: RegionTransformOp) {
    const src = await readRegionDataForTransform(loader, rx, ry);
    if (!src?.meshData) return false;

    const regionID = (ry << 8) | rx;
    const newMesh = transformMeshData(src.meshData, op);
    const newO2 = transformO2Data(src.o2Data, op, regionID, regionID);
    const newLightmap = transformLightmap(src.lightmap, op);

    unloadRegionFromScene(loader, rx, ry);
    await writeTransformedRegion(loader, rx, ry, newMesh, newO2, newLightmap);

    loader.mapInfo?.setRegionActive?.(rx, ry, true);
    loader.addRefRegionEntry?.(rx, ry);
    loader._minimapCache?.clear?.();
    return true;
}
