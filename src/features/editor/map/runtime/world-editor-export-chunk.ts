// @ts-nocheck
import { zipSync, strToU8 } from 'fflate';
import { joinPath, readBinary } from '@/shared/game/engine/fs';
import { parseO2 } from '@/shared/game/parsers/o2';
import {
    CHUNK_MANIFEST_KIND,
    CHUNK_MANIFEST_VERSION,
    type ChunkBsrAsset,
    type ChunkManifest,
    type ChunkRefRegionEntry,
    type ChunkRegionEntry,
} from '@/features/editor/map/runtime/chunk-manifest';

export interface ChunkExportOptions {
    name: string;
    selection: { x1: number; y1: number; x2: number; y2: number };
    includeContinentInfo: boolean;
    exportedBy: string;
    sourceClient?: string;
}

export interface ChunkExportResult {
    blob: Blob;
    filename: string;
    regionCount: number;
    bsrAssetCount: number;
    sizeBytes: number;
}

async function tryReadRegionFile(loader, rx, ry, ext) {
    try {
        const path = joinPath(loader.mapDirPath, String(ry), `${rx}.${ext}`);
        return await readBinary(path);
    } catch {
        return null;
    }
}

async function tryReadMinimapTile(loader, rx, ry) {
    try {
        const path = joinPath(loader.rootDirPath, 'Media', 'minimap', `${rx}x${ry}.ddj`);
        return await readBinary(path);
    } catch {
        return null;
    }
}

function collectObjIDsFromO2Buffer(buffer, rx: number, ry: number) {
    const ids = new Set<number>();
    if (!buffer) return ids;
    try {
        // Without the file's region ID every record counts as a home object and
        // records are merged by uid alone, so a foreign ref sharing a uid with
        // a home object swallowed it (and its objID went missing from the chunk).
        const o2 = parseO2(buffer, (ry << 8) | rx);
        for (const e of o2.entries) ids.add(e.objID);
    } catch {
        // If the .o2 fails to parse, return an empty set rather than crash export.
    }
    return ids;
}

function buildBsrAssetList(objIDs: Set<number>, objectInfoMap: Map<number, any>): ChunkBsrAsset[] {
    const out: ChunkBsrAsset[] = [];
    for (const objID of objIDs) {
        const info = objectInfoMap?.get(objID);
        if (!info) continue;
        out.push({
            objID,
            path: info.path,
            flags: `0x${(info.flags >>> 0).toString(16).padStart(8, '0')}`,
        });
    }
    out.sort((a, b) => a.objID - b.objID);
    return out;
}

function buildRefRegionEntry(entry): ChunkRefRegionEntry {
    return {
        wRegionID: entry.wRegionID,
        X: entry.X,
        Z: entry.Z,
        ContinentName: entry.ContinentName ?? '',
        AreaName: entry.AreaName ?? '',
        IsBattleField: entry.IsBattleField ?? 0,
        Climate: entry.Climate ?? 0,
        MaxCapacity: entry.MaxCapacity ?? 200,
        AssocObjID: entry.AssocObjID ?? 0,
        AssocServer: entry.AssocServer ?? 0,
        AssocFile256: entry.AssocFile256 ?? '',
    };
}

function collectRegionInfoZones(loader, selection): string[] {
    if (!loader.regionInfoData) return [];
    const inSelection = (rx: number, ry: number) =>
        rx >= selection.x1 && rx <= selection.x2 && ry >= selection.y1 && ry <= selection.y2;
    const names = new Set<string>();
    for (const zone of loader.regionInfoData.zones) {
        if (zone.regions.some((r) => inSelection(r.rx, r.ry))) {
            if (zone.name) names.add(zone.name);
        }
    }
    return [...names].sort();
}

function timestampSlug(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export async function exportWorldEditorChunk(
    loader,
    options: ChunkExportOptions,
    onProgress?: (stage: string, current: number, total: number) => void,
): Promise<ChunkExportResult> {
    const { x1, y1, x2, y2 } = options.selection;
    const regionList: ChunkRegionEntry[] = [];
    const objIDs = new Set<number>();
    const zipFiles: Record<string, Uint8Array> = {};
    const mfo: Record<string, boolean> = {};
    const refRegion: ChunkRefRegionEntry[] = [];

    const total = (x2 - x1 + 1) * (y2 - y1 + 1);
    let processed = 0;

    for (let ry = y1; ry <= y2; ry++) {
        for (let rx = x1; rx <= x2; rx++) {
            if (rx < 0 || ry < 0 || rx > 255 || ry > 127) {
                processed++;
                continue;
            }
            const wRegionID = (ry << 8) | rx;

            const mBuf = await tryReadRegionFile(loader, rx, ry, 'm');
            if (!mBuf) {
                // Skip regions that have no terrain — nothing to export
                processed++;
                onProgress?.('gather', processed, total);
                continue;
            }

            const o2Buf = await tryReadRegionFile(loader, rx, ry, 'o2');
            const tBuf = await tryReadRegionFile(loader, rx, ry, 't');
            const minimapBuf = await tryReadMinimapTile(loader, rx, ry);

            zipFiles[`regions/${ry}/${rx}.m`] = new Uint8Array(mBuf);
            if (o2Buf) {
                zipFiles[`regions/${ry}/${rx}.o2`] = new Uint8Array(o2Buf);
                for (const id of collectObjIDsFromO2Buffer(o2Buf, rx, ry)) objIDs.add(id);
            }
            if (tBuf) {
                zipFiles[`regions/${ry}/${rx}.t`] = new Uint8Array(tBuf);
            }
            if (minimapBuf) {
                zipFiles[`minimap/${rx}x${ry}.ddj`] = new Uint8Array(minimapBuf);
            }

            regionList.push({
                x: rx,
                y: ry,
                wRegionID,
                hasO2: o2Buf !== null,
                hasT: tBuf !== null,
                hasMinimap: minimapBuf !== null,
            });

            if (loader.mapInfo?.hasRegion(rx, ry)) {
                mfo[String(wRegionID)] = true;
            }

            if (options.includeContinentInfo && loader.refRegionData) {
                const entry = loader.refRegionData.entries.get(wRegionID);
                if (entry) refRegion.push(buildRefRegionEntry(entry));
            }

            processed++;
            onProgress?.('gather', processed, total);
        }
    }

    if (regionList.length === 0) {
        throw new Error('Selection contains no exportable regions.');
    }

    onProgress?.('manifest', 0, 1);
    const manifest: ChunkManifest = {
        kind: CHUNK_MANIFEST_KIND,
        version: CHUNK_MANIFEST_VERSION,
        exportedAt: new Date().toISOString(),
        exportedBy: options.exportedBy,
        sourceClient: options.sourceClient ?? '',
        origin: { x1, y1, x2, y2 },
        size: { width: x2 - x1 + 1, height: y2 - y1 + 1 },
        regions: regionList,
        mfo,
        includeContinentInfo: options.includeContinentInfo,
        regionInfoZones: collectRegionInfoZones(loader, options.selection),
        bsrAssets: buildBsrAssetList(objIDs, loader.objectLoader?.objectInfoMap),
    };
    if (options.includeContinentInfo) {
        manifest.refRegion = refRegion;
    }
    zipFiles['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
    onProgress?.('manifest', 1, 1);

    onProgress?.('zip', 0, 1);
    const zipped = zipSync(zipFiles, { level: 6 });
    onProgress?.('zip', 1, 1);

    const safeName = (options.name || 'chunk').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    const filename = `chunk-${safeName}-${timestampSlug()}.zip`;
    const blob = new Blob([zipped], { type: 'application/zip' });

    return {
        blob,
        filename,
        regionCount: regionList.length,
        bsrAssetCount: manifest.bsrAssets.length,
        sizeBytes: blob.size,
    };
}

export function downloadChunkBlob(result: ChunkExportResult): void {
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
