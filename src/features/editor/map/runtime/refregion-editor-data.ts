// @ts-nocheck
import { extractContinents } from '@/shared/game/parsers/refregion';

export const REFREGION_EDITOR_PALETTE = [
    '#4fc3f7',
    '#81c784',
    '#ffb74d',
    '#e57373',
    '#ba68c8',
    '#4dd0e1',
    '#aed581',
    '#ffd54f',
    '#ff8a65',
    '#9575cd',
    '#26c6da',
    '#dce775',
    '#fff176',
    '#f06292',
    '#7986cb',
    '#26a69a',
    '#c5e1a5',
    '#ffe082',
    '#ef9a9a',
    '#b39ddb',
];

export function initRefRegionEditorMfo(editor) {
    const mapInfo = editor.loader.mapInfo;
    if (!mapInfo) return;

    let hasAny = false;
    for (let y = 0; y < 128; y += 1) {
        for (let x = 0; x < 256; x += 1) {
            if (!mapInfo.hasRegion(x, y)) continue;
            const id = (y << 8) | x;
            editor._mfoSet.add(id);
            if (!hasAny) {
                editor._minX = x;
                editor._maxX = x;
                editor._minZ = y;
                editor._maxZ = y;
                hasAny = true;
                continue;
            }
            if (x < editor._minX) editor._minX = x;
            if (x > editor._maxX) editor._maxX = x;
            if (y < editor._minZ) editor._minZ = y;
            if (y > editor._maxZ) editor._maxZ = y;
        }
    }
}

export async function loadRefRegionEditorMinimapTextures(editor) {
    console.log('[RefRegion] requesting minimap', editor._minX, editor._maxX, editor._minZ, editor._maxZ);
    try {
        const image = await editor.loader.getMinimapComposite(editor._minX, editor._maxX, editor._minZ, editor._maxZ);
        console.log('[RefRegion] minimap response:', image ? `bitmap ${image.width}x${image.height}` : 'null');
        if (!image) return;
        editor._compositeImage = image;
        editor._draw();
        console.log('[RefRegion] draw fired with composite');
    } catch (err) {
        console.warn('[RefRegion] minimap load failed:', err);
    }
}

export function loadExistingRefRegionEditorData(editor) {
    const data = editor.loader.refRegionData;

    if (data?.entries?.size > 0) {
        for (const [id, entry] of data.entries) {
            editor._originalEntries.set(id, { ...entry });
            editor._regionRows.set(id, { ...entry });
        }

        const continents = extractContinents(data.entries);
        for (const name of continents.keys()) {
            editor._continents.set(name, {
                color: editor._nextColor(),
                assocServer: 1,
            });
        }
        for (const entry of data.entries.values()) {
            if (entry.ContinentName) {
                editor._assignments.set(entry.wRegionID, entry.ContinentName);
            }
        }
        return;
    }

    console.warn('[RefRegion] No entries loaded from refregion.txt — editor starts empty');
}

export async function loadRefRegionEditorBindAssocServerSeed(editor) {
    try {
        const res = await fetch('/api/database/refregionbindassocserver', { cache: 'no-store' });
        if (!res.ok) return;
        const body = await res.json();
        if (!body?.present || !Array.isArray(body.rows)) return;
        const byName = new Map();
        for (const row of body.rows) {
            const name = typeof row?.AreaName === 'string' ? row.AreaName : null;
            const assoc = Number(row?.AssocServer);
            if (!name || !Number.isFinite(assoc)) continue;
            byName.set(name, assoc);
        }
        for (const [name, definition] of editor._continents) {
            const assoc = byName.get(name);
            // No row in the dump = continent never bound; treat as disabled (0).
            definition.assocServer = assoc === undefined ? 0 : assoc;
        }
        editor._syncUiState();
    } catch (err) {
        console.warn('[RefRegion] Failed to seed bind assoc server data:', err);
    }
}

export function nextRefRegionEditorColor(editor) {
    const color = REFREGION_EDITOR_PALETTE[editor._colorIdx % REFREGION_EDITOR_PALETTE.length];
    editor._colorIdx += 1;
    return color;
}
