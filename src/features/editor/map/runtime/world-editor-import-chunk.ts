// @ts-nocheck
import { unzipSync, strFromU8 } from 'fflate';
import {
    type ChunkBsrAsset,
    type ChunkManifest,
    validateChunkManifest,
} from '@/features/editor/map/runtime/chunk-manifest';

export type ChunkAssetStatus = 'ok' | 'conflict' | 'missing';

export interface ChunkAssetReport {
    asset: ChunkBsrAsset;
    status: ChunkAssetStatus;
    /** Path currently registered for this objID in the target client (only set when status==='conflict'). */
    targetPath?: string;
}

export interface ChunkValidationReport {
    okCount: number;
    conflictCount: number;
    missingCount: number;
    assets: ChunkAssetReport[];
}

export interface LoadedChunk {
    manifest: ChunkManifest;
    files: Record<string, Uint8Array>;
    report: ChunkValidationReport;
}

function normalizeAssetPath(path: string): string {
    return path.replace(/\\/g, '/').toLowerCase();
}

export async function readChunkFile(file: File): Promise<{ manifest: ChunkManifest; files: Record<string, Uint8Array> }> {
    const buf = new Uint8Array(await file.arrayBuffer());
    const files = unzipSync(buf);
    const manifestRaw = files['manifest.json'];
    if (!manifestRaw) {
        throw new Error('Zip is missing manifest.json — not a valid chunk file.');
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(strFromU8(manifestRaw));
    } catch (err) {
        throw new Error(`manifest.json is not valid JSON: ${(err as Error).message}`);
    }
    const result = validateChunkManifest(parsed);
    if (!result.ok) {
        throw new Error(result.error);
    }
    return { manifest: result.manifest, files };
}

export function buildChunkAssetReport(manifest: ChunkManifest, objectInfoMap: Map<number, any> | null | undefined): ChunkValidationReport {
    const assets: ChunkAssetReport[] = [];
    let okCount = 0;
    let conflictCount = 0;
    let missingCount = 0;

    for (const asset of manifest.bsrAssets) {
        const targetInfo = objectInfoMap?.get(asset.objID);
        if (!targetInfo) {
            assets.push({ asset, status: 'missing' });
            missingCount++;
            continue;
        }
        const sourcePath = normalizeAssetPath(asset.path);
        const targetPath = normalizeAssetPath(targetInfo.path ?? '');
        if (sourcePath === targetPath) {
            assets.push({ asset, status: 'ok' });
            okCount++;
        } else {
            assets.push({ asset, status: 'conflict', targetPath });
            conflictCount++;
        }
    }

    return { okCount, conflictCount, missingCount, assets };
}

export async function loadAndValidateChunkFile(
    file: File,
    objectInfoMap: Map<number, any> | null | undefined,
): Promise<LoadedChunk> {
    const { manifest, files } = await readChunkFile(file);
    const report = buildChunkAssetReport(manifest, objectInfoMap);
    return { manifest, files, report };
}

export function pickChunkFile(): Promise<File | null> {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.zip,application/zip';
        input.style.display = 'none';
        input.onchange = () => {
            const file = input.files?.[0] ?? null;
            input.remove();
            resolve(file);
        };
        input.oncancel = () => {
            input.remove();
            resolve(null);
        };
        document.body.appendChild(input);
        input.click();
    });
}
