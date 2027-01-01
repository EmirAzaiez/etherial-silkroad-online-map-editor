// @ts-nocheck
import { joinPath } from '@/shared/game/engine/fs';
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';
import {
    buildMinimapComposite,
    loadCompositeFromCache,
    refreshMinimapCompositeTiles,
    saveCompositeToCache,
} from '@/features/editor/map/runtime/map-runtime-minimap-composite';

function getMinimapCacheScope(minimap) {
    const dirPath = minimap._getMinimapDirPath();
    if (!dirPath) return null;
    return `${dirPath.toLowerCase()}|${minimap.rangeX}x${minimap.rangeY}`;
}

export function setMinimapLayer(minimap, layer, checked) {
    minimap.layers[layer] = checked;
    useMinimapStore.getState().setLayer(layer, checked);
    if (checked && layer !== 'mfo' && layer !== 'textures' && !minimap.fileData[layer] && !minimap._scanPending) {
        minimap._triggerScan();
    }
    minimap.draw();
}

export async function triggerMinimapScan(minimap) {
    if (!minimap.onRequestScan || minimap._scanPending) return;
    minimap._scanPending = true;
    try {
        const fileData = await minimap.onRequestScan();
        minimap.setFileData(fileData);
    } catch (err) {
        console.warn('[Minimap] Scan failed:', err.message);
    } finally {
        minimap._scanPending = false;
    }
}

export function setMinimapFileData(minimap, fileData) {
    minimap.fileData = fileData;
    minimap.draw();
}

export async function loadMinimapCompositeFromCache(minimap) {
    const cacheScope = getMinimapCacheScope(minimap);
    if (!cacheScope) return false;

    try {
        const bitmap = await loadCompositeFromCache(cacheScope);
        if (!bitmap) return false;
        minimap._compositeImage = bitmap;
        minimap._texturesLoaded = true;
        console.log('[Minimap] Loaded composite from cache');
        minimap.draw();
        return true;
    } catch {
        // No cache or failed — will load from files
    }

    return false;
}

export async function saveMinimapCompositeToCache(minimap, canvas) {
    const cacheScope = getMinimapCacheScope(minimap);
    if (!cacheScope) return null;

    try {
        const blob = await saveCompositeToCache(canvas, cacheScope);
        if (blob) {
            console.log(`[Minimap] Composite cached (${(blob.size / 1024).toFixed(0)} KB)`);
        }
        return blob;
    } catch (err) {
        console.warn('[Minimap] Failed to cache composite:', err.message);
    }

    return null;
}

export function getMinimapDirPath(minimap) {
    if (minimap._minimapDirPath) return minimap._minimapDirPath;
    if (!minimap._rootDirPath) return null;
    minimap._minimapDirPath = joinPath(minimap._rootDirPath, 'Media', 'minimap');
    return minimap._minimapDirPath;
}

export async function loadAllMinimapTextures(minimap) {
    if (minimap._texturesLoaded || minimap._texturesLoading) return;
    minimap._texturesLoading = true;

    try {
        if (minimap._loader?.getMinimapComposite) {
            const image = await minimap._loader.getMinimapComposite(
                minimap.minX,
                minimap.minX + minimap.rangeX - 1,
                minimap.maxY - minimap.rangeY + 1,
                minimap.maxY,
            );
            if (image) {
                if (minimap._compositeImage && minimap._compositeImage !== image && minimap._compositeImage.close) {
                    minimap._compositeImage.close();
                }
                minimap._compositeImage = image;
                minimap._texturesLoaded = true;
                console.log('[Minimap] Using shared loader composite');
                minimap.draw();
                return;
            }
        }

        const dirPath = minimap._getMinimapDirPath();
        const cacheScope = getMinimapCacheScope(minimap);
        if (!dirPath) return;

        const { image, loaded } = await buildMinimapComposite({
            dirPath,
            minX: minimap.minX,
            maxY: minimap.maxY,
            rangeX: minimap.rangeX,
            rangeY: minimap.rangeY,
            cacheScope,
            existingImage: minimap._compositeImage,
            priorityRegions: minimap.mapInfo?.regions || [],
            onProgress: async (bitmap) => {
                if (minimap._compositeImage && minimap._compositeImage !== bitmap && minimap._compositeImage.close) {
                    minimap._compositeImage.close();
                }
                minimap._compositeImage = bitmap;
                minimap.draw();
            },
        });
        if (image) {
            if (minimap._compositeImage && minimap._compositeImage !== image && minimap._compositeImage.close) {
                minimap._compositeImage.close();
            }
            minimap._compositeImage = image;
            minimap._texturesLoaded = loaded > 0;
            console.log(`[Minimap] Loaded ${loaded} minimap textures`);
            minimap.draw();
        } else {
            minimap._texturesLoaded = false;
            console.warn('[Minimap] No minimap textures were loaded from Media/minimap');
        }
    } catch (err) {
        console.warn('[Minimap] Failed to load textures:', err?.message ?? err);
    } finally {
        minimap._texturesLoading = false;
    }
}

export async function refreshMinimapTiles(minimap, tiles) {
    const dirPath = minimap._getMinimapDirPath();
    if (!dirPath || !minimap._compositeImage) return;
    const cacheScope = getMinimapCacheScope(minimap);

    const { image, updated } = await refreshMinimapCompositeTiles({
        dirPath,
        tiles,
        currentImage: minimap._compositeImage,
        minX: minimap.minX,
        maxY: minimap.maxY,
        rangeX: minimap.rangeX,
        rangeY: minimap.rangeY,
        cacheScope,
    });

    if (image && updated > 0) {
        minimap._compositeImage = image;
        minimap.draw();
        console.log(`[Minimap] Refreshed ${updated} tiles`);
    }
}
