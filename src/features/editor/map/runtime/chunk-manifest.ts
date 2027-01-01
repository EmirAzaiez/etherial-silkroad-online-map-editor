/**
 * Map chunk export/import manifest — V1 schema.
 *
 * A chunk = a rectangular selection of regions exported as a portable .zip.
 * The manifest carries enough metadata to reconstruct the selection at any
 * (rx, ry) offset on import, plus references to the BSR/CPD assets the chunk
 * depends on (so the target client can be validated before pasting).
 */

export const CHUNK_MANIFEST_KIND = 'sro-map-chunk' as const;
export const CHUNK_MANIFEST_VERSION = 1 as const;

export interface ChunkRegionEntry {
    x: number;
    y: number;
    wRegionID: number;
    hasO2: boolean;
    hasT: boolean;
    hasMinimap: boolean;
}

export interface ChunkRefRegionEntry {
    wRegionID: number;
    X: number;
    Z: number;
    ContinentName: string;
    AreaName: string;
    IsBattleField: number;
    Climate: number;
    MaxCapacity: number;
    AssocObjID: number;
    AssocServer: number;
    AssocFile256: string;
}

export interface ChunkBsrAsset {
    objID: number;
    /** Normalised path (forward slashes, lowercase) as written in object.ifo. */
    path: string;
    /** Flags as hex string, e.g. "0x00000001". */
    flags: string;
}

export interface ChunkManifest {
    kind: typeof CHUNK_MANIFEST_KIND;
    version: typeof CHUNK_MANIFEST_VERSION;
    exportedAt: string;
    exportedBy: string;
    sourceClient: string;
    /** Origin rectangle in source-region coords. */
    origin: { x1: number; y1: number; x2: number; y2: number };
    size: { width: number; height: number };
    regions: ChunkRegionEntry[];
    /** Per-region MFO active bit, keyed by wRegionID as string. */
    mfo: Record<string, boolean>;
    /** Whether refRegion entries are included in this export. */
    includeContinentInfo: boolean;
    /** Present only when includeContinentInfo === true. */
    refRegion?: ChunkRefRegionEntry[];
    /** RegionInfo zone names that contain any region in the chunk. */
    regionInfoZones: string[];
    /** Unique BSR/CPD assets referenced by the chunk's .o2 entries. */
    bsrAssets: ChunkBsrAsset[];
}

export type ChunkManifestValidationResult =
    | { ok: true; manifest: ChunkManifest }
    | { ok: false; error: string };

export function validateChunkManifest(raw: unknown): ChunkManifestValidationResult {
    if (!raw || typeof raw !== 'object') {
        return { ok: false, error: 'Manifest is not a JSON object.' };
    }
    const m = raw as Record<string, unknown>;
    if (m.kind !== CHUNK_MANIFEST_KIND) {
        return { ok: false, error: `Unexpected kind "${String(m.kind)}" — expected "${CHUNK_MANIFEST_KIND}".` };
    }
    if (m.version !== CHUNK_MANIFEST_VERSION) {
        return { ok: false, error: `Unsupported version ${String(m.version)} — this build accepts v${CHUNK_MANIFEST_VERSION}.` };
    }
    if (!Array.isArray(m.regions) || m.regions.length === 0) {
        return { ok: false, error: 'Manifest has no regions.' };
    }
    if (!m.origin || typeof m.origin !== 'object') {
        return { ok: false, error: 'Manifest origin is missing.' };
    }
    if (!Array.isArray(m.bsrAssets)) {
        return { ok: false, error: 'Manifest bsrAssets is missing.' };
    }
    return { ok: true, manifest: m as unknown as ChunkManifest };
}
