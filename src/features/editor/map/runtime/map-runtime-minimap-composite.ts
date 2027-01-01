import { parseDDJ } from '@/shared/game/parsers/ddj';
import { joinPath, listDir, readBinary } from '@/shared/game/engine/fs';

export const MINIMAP_COMPOSITE_TILE = 16;

const IDB_NAME = 'SilkroadMapEditor';
const IDB_STORE = 'minimapCache';
const CACHE_VERSION = 'v2';

function createCompositeCacheKey(cacheScope: string) {
    return `compositeBlob_${CACHE_VERSION}_t${MINIMAP_COMPOSITE_TILE}:${cacheScope}`;
}

function parseMinimapTileName(name: string) {
    const match = name.match(/^(\d+)x(\d+)\.ddj$/i);
    if (!match) return null;
    return { rx: parseInt(match[1], 10), ry: parseInt(match[2], 10) };
}

function getRegionCoord(region: any) {
    return {
        rx: Number.isFinite(region?.rx) ? region.rx : region?.x,
        ry: Number.isFinite(region?.ry) ? region.ry : region?.y,
    };
}

function createPriorityIndex(priorityRegions: any[] = []) {
    const index = new Map<string, number>();
    for (let i = 0; i < priorityRegions.length; i += 1) {
        const { rx, ry } = getRegionCoord(priorityRegions[i]);
        if (!Number.isFinite(rx) || !Number.isFinite(ry)) continue;
        index.set(`${rx},${ry}`, i);
    }
    return index;
}

function sortMinimapFiles(files: any[], priorityRegions: any[] = []) {
    const priorityIndex = createPriorityIndex(priorityRegions);
    files.sort((a, b) => {
        const aPriority = priorityIndex.get(`${a.rx},${a.ry}`);
        const bPriority = priorityIndex.get(`${b.rx},${b.ry}`);
        const aRank = aPriority ?? Number.MAX_SAFE_INTEGER;
        const bRank = bPriority ?? Number.MAX_SAFE_INTEGER;
        if (aRank !== bRank) return aRank - bRank;
        if (a.ry !== b.ry) return b.ry - a.ry;
        return a.rx - b.rx;
    });
}

function openIDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(IDB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(IDB_STORE);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function idbGet(key: string): Promise<Blob | null | undefined> {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const request = tx.objectStore(IDB_STORE).get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function idbPut(key: string, value: Blob): Promise<void> {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

export async function loadCompositeFromCache(cacheScope: string) {
    const blob = await idbGet(createCompositeCacheKey(cacheScope));
    if (!blob) return null;
    return createImageBitmap(blob);
}

export async function saveCompositeToCache(
    canvas: HTMLCanvasElement,
    cacheScope: string,
): Promise<Blob | null> {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return null;
    await idbPut(createCompositeCacheKey(cacheScope), blob);
    return blob;
}

export async function buildMinimapComposite({
    dirPath,
    minX,
    maxY,
    rangeX,
    rangeY,
    existingImage,
    onProgress,
    cacheScope,
    priorityRegions,
}) {
    const files = [];
    const entries = await listDir(dirPath);
    for (const entry of entries) {
        if (!entry.isFile) continue;
        const parsed = parseMinimapTileName(entry.name);
        if (!parsed) continue;
        if (parsed.rx < minX || parsed.rx >= minX + rangeX) continue;
        if (parsed.ry > maxY || parsed.ry <= maxY - rangeY) continue;
        files.push({ rx: parsed.rx, ry: parsed.ry, name: entry.name });
    }
    sortMinimapFiles(files, priorityRegions);

    const compW = rangeX * MINIMAP_COMPOSITE_TILE;
    const compH = rangeY * MINIMAP_COMPOSITE_TILE;
    const compCanvas = document.createElement('canvas');
    compCanvas.width = compW;
    compCanvas.height = compH;
    const compCtx = compCanvas.getContext('2d');
    compCtx.imageSmoothingEnabled = true;
    compCtx.imageSmoothingQuality = 'high';

    if (existingImage) {
        compCtx.drawImage(existingImage, 0, 0, compW, compH);
    }

    const batchSize = 30;
    let loaded = 0;
    let lastProgressLoaded = 0;

    for (let i = 0; i < files.length; i += batchSize) {
        const chunk = files.slice(i, i + batchSize);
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

        for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            const { rx, ry, bitmap } = result.value;
            const px = (rx - minX) * MINIMAP_COMPOSITE_TILE;
            const py = (maxY - ry) * MINIMAP_COMPOSITE_TILE;
            compCtx.drawImage(bitmap, px, py, MINIMAP_COMPOSITE_TILE, MINIMAP_COMPOSITE_TILE);
            bitmap.close();
            loaded++;
        }

        const shouldReportProgress =
            loaded > 0 &&
            (loaded <= 300 || loaded - lastProgressLoaded >= batchSize * 5 || i + batchSize >= files.length);
        if (onProgress && shouldReportProgress) {
            lastProgressLoaded = loaded;
            onProgress(await createImageBitmap(compCanvas), loaded);
        }
    }

    const image = loaded > 0 || existingImage ? await createImageBitmap(compCanvas) : null;
    const blob = cacheScope && loaded > 0 ? await saveCompositeToCache(compCanvas, cacheScope) : null;
    return { image, loaded, blob };
}

export async function refreshMinimapCompositeTiles({
    dirPath,
    tiles,
    currentImage,
    minX,
    maxY,
    rangeX,
    rangeY,
    cacheScope,
}) {
    const compW = rangeX * MINIMAP_COMPOSITE_TILE;
    const compH = rangeY * MINIMAP_COMPOSITE_TILE;
    const compCanvas = document.createElement('canvas');
    compCanvas.width = compW;
    compCanvas.height = compH;
    const compCtx = compCanvas.getContext('2d');
    compCtx.drawImage(currentImage, 0, 0, compW, compH);

    let updated = 0;
    for (const { rx, ry } of tiles) {
        try {
            const buffer = await readBinary(joinPath(dirPath, `${rx}x${ry}.ddj`));
            const { width, height, rgba } = parseDDJ(buffer);
            const imageData = new ImageData(
                new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength),
                width,
                height,
            );
            const bitmap = await createImageBitmap(imageData);
            const px = (rx - minX) * MINIMAP_COMPOSITE_TILE;
            const py = (maxY - ry) * MINIMAP_COMPOSITE_TILE;
            compCtx.drawImage(bitmap, px, py, MINIMAP_COMPOSITE_TILE, MINIMAP_COMPOSITE_TILE);
            bitmap.close();
            updated++;
        } catch {
            // Tile not generated yet.
        }
    }

    if (updated === 0) {
        return { image: null, updated: 0, blob: null };
    }

    const image = await createImageBitmap(compCanvas);
    const blob = cacheScope ? await saveCompositeToCache(compCanvas, cacheScope) : null;
    return { image, updated, blob };
}
