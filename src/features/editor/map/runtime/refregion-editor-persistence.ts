// @ts-nocheck
import {
    computeLinkedRegions,
    describeRegionIDs,
    dropRegionsInactiveInMfo,
    generateFullSQL,
    serializeRefRegion,
} from '@/shared/game/parsers/refregion';
import { serializeRegionCode } from '@/shared/game/parsers/regioncode';
import { encodeTextFile } from '@/shared/game/parsers/text-codec';
import { ensureDir, joinPath, writeBinary } from '@/shared/game/engine/fs';
import { useRefRegionEditorStore } from '@/features/editor/map/state/ref-region-editor-store';
import { useRefSyncStatusStore } from '@/features/database-refs/use-ref-sync-status';
import { hasApiBackend } from '@/standalone/api-bridge';

export function rowToRefRegionRow(row) {
    return {
        wRegionID: row.wRegionID,
        X: row.X,
        Z: row.Z,
        ContinentName: row.ContinentName ?? '',
        AreaName: row.AreaName ?? '',
        IsBattleField: row.IsBattleField ?? 0,
        Climate: row.Climate ?? 0,
        MaxCapacity: row.MaxCapacity ?? 0,
        AssocObjID: row.AssocObjID ?? 0,
        AssocServer: row.AssocServer ?? 0,
        AssocFile256: row.AssocFile256 ?? '',
        LinkedRegion_1: row.LinkedRegion_1 ?? 0,
        LinkedRegion_2: row.LinkedRegion_2 ?? 0,
        LinkedRegion_3: row.LinkedRegion_3 ?? 0,
        LinkedRegion_4: row.LinkedRegion_4 ?? 0,
        LinkedRegion_5: row.LinkedRegion_5 ?? 0,
        LinkedRegion_6: row.LinkedRegion_6 ?? 0,
        LinkedRegion_7: row.LinkedRegion_7 ?? 0,
        LinkedRegion_8: row.LinkedRegion_8 ?? 0,
        LinkedRegion_9: row.LinkedRegion_9 ?? 0,
        LinkedRegion_10: row.LinkedRegion_10 ?? 0,
    };
}

// The saved regions ARE the table: the editor rewrites refregion.txt wholesale,
// so the snapshot it posts is the complete row set, not a delta.
function buildRefRegionRows(entries) {
    const rows = [];
    for (const [id, row] of entries) rows.push(rowToRefRegionRow({ ...row, wRegionID: id }));
    return rows;
}

// regioncode.txt is not a copy of _RefRegion: it also holds dungeon/service
// rows, rows of regions disabled in mapinfo.mfo and the sound refs the
// RegionSound editor manages. Every existing line is kept; regions that have
// none get an 'xxx' line. (It used to be rebuilt from the saved region IDs
// alone, which deleted every other line of the file.)
function mergeRegionCodeWithRegions(loader, regionIDs) {
    const headerLines = loader.regionCodeData?.headerLines || [];
    const merged = new Map(loader.regionCodeData?.entries || []);
    for (const regionID of regionIDs) {
        if (merged.has(regionID)) continue;
        merged.set(regionID, { service: 1, regionID, codeName: 'xxx', soundRef: 'xxx' });
    }
    return { headerLines, entries: merged };
}

function sameRegionRow(a, b) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        // Links are recomputed from the row set on every write.
        if (key.startsWith('LinkedRegion_')) continue;
        if (a[key] !== b[key]) return false;
    }
    return true;
}

/**
 * Hand the editor's rows back to the map loader, which rewrites refregion.txt
 * on every map save. Rows of regions disabled in mapinfo.mfo come along: they
 * are never written (saveAll drops them like the export does) but stay in
 * memory, so re-enabling the region brings its row back this session.
 *
 * `synced`: the rows were just stored as the full _RefRegion snapshot, nothing
 * is left to sync. Otherwise (closing without saving) every row that differs
 * from the loader's is flagged for the snapshot sync after the next map save.
 */
export function commitRefRegionEditorEntries(editor, entries, { synced = false } = {}) {
    const loader = editor.loader;
    const next = new Map(entries);
    for (const id of editor._mfoDroppedRegionIDs || []) {
        const row = editor._regionRows.get(id);
        if (row && !next.has(id)) next.set(id, { ...row });
    }
    const prev = loader.refRegionData?.entries || new Map();
    if (synced) {
        loader._refRegionChanged = new Set();
        loader._refRegionDeleted = [];
    } else {
        for (const [id, row] of next) {
            const old = prev.get(id);
            if (!old || !sameRegionRow(old, row)) loader.markRefRegionChanged(id);
        }
        for (const id of prev.keys()) {
            if (!next.has(id)) loader.markRefRegionChanged(id);
        }
    }
    if (loader.refRegionData) loader.refRegionData.entries = next;
    else loader.refRegionData = { headerLines: [], entries: next };
    return next;
}

export function buildRefRegionEditorCurrentEntries(editor) {
    // _regionRows is the per-region source of truth. Clone so we don't mutate
    // editor state when computeLinkedRegions writes the LinkedRegion_* fields.
    const entries = new Map();
    for (const [id, row] of editor._regionRows) {
        entries.set(id, { ...row });
    }
    // Every export (refregion.txt, local DB snapshot, SQL clipboard) starts
    // here: a row for a region inactive in mapinfo.mfo has no .nvm and crashes
    // the game server at boot, and neighbors must not link to it either.
    editor._mfoDroppedRegionIDs = dropRegionsInactiveInMfo(entries, editor.loader?.mapInfo);
    computeLinkedRegions(entries);
    return entries;
}

function warnDroppedRegions(editor) {
    const dropped = editor._mfoDroppedRegionIDs || [];
    if (dropped.length === 0) return '';
    const msg =
        `${dropped.length} région(s) inactive(s) dans mapinfo.mfo retirée(s) de _RefRegion ` +
        `(sinon le GameServer crash "FAIL TO LOAD") : ${describeRegionIDs(dropped)}`;
    console.warn(`[RefRegion] ${msg}`);
    return msg;
}

// Writes the local _RefRegion snapshot (and reconciles the world bindings).
// From there the regular DB sync pushes it like any other ref table.
async function saveRefRegionToLocalDatabase(rows) {
    const res = await fetch('/api/database/refregion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Failed to save _RefRegion locally (HTTP ${res.status})`);
    }
}

function buildBindAssocServerRows(editor, entries) {
    // Source of truth for AreaName values = ContinentName actually used in
    // _RefRegion. We derive the unique set from the saved entries, then look
    // up assocServer metadata from the editor's continent map.
    // Continents with no assigned regions (count=0) are excluded.
    // AssocServer === 0 means disabled — we still emit the row explicitly.
    const namesInUse = new Set();
    for (const entry of entries.values()) {
        if (entry.ContinentName) namesInUse.add(entry.ContinentName);
    }
    const rows = [];
    for (const name of namesInUse) {
        const definition = editor._continents.get(name);
        const assocServer = Number.isFinite(definition?.assocServer)
            ? Math.max(0, Math.trunc(definition.assocServer))
            : 1;
        rows.push({ AreaName: name, AssocServer: assocServer });
    }
    rows.sort((a, b) => {
        if (a.AreaName !== b.AreaName) return a.AreaName < b.AreaName ? -1 : 1;
        return a.AssocServer - b.AssocServer;
    });
    return rows;
}

async function saveBindAssocServerToServer(rows) {
    const res = await fetch('/api/database/refregionbindassocserver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Failed to save _RefRegionBindAssocServer (HTTP ${res.status})`);
    }
}

export async function exportRefRegionEditorContinentSQL(editor, continentName) {
    if (!continentName) return;
    const store = useRefRegionEditorStore.getState();
    const allEntries = buildRefRegionEditorCurrentEntries(editor);
    const filtered = new Map();
    for (const [id, entry] of allEntries) {
        if (entry.ContinentName === continentName) filtered.set(id, entry);
    }
    if (filtered.size === 0) {
        store.showToast(`No regions assigned to "${continentName}"`, 'error');
        return;
    }
    const definition = editor._continents.get(continentName);
    const continents = new Map([[continentName, definition || {}]]);
    const sql = generateFullSQL(filtered, continents);
    const dropped = warnDroppedRegions(editor);
    try {
        await navigator.clipboard.writeText(sql);
        store.showToast(
            `SQL for "${continentName}" copied to clipboard (${filtered.size} entries)` +
                (dropped ? ` — ⚠ ${dropped}` : ''),
            dropped ? 'info' : undefined,
        );
    } catch {
        window.prompt('Copy SQL:', sql);
        store.showToast('Clipboard blocked — copy from prompt', 'info');
    }
}

export async function saveRefRegionEditorToFile(editor) {
    const store = useRefRegionEditorStore.getState();
    const entries = editor._buildCurrentEntries();
    const data = {
        headerLines: editor.loader.refRegionData?.headerLines || [],
        entries,
    };

    // _RefRegion.AreaName is NOT NULL and the snapshot refuses the whole set
    // over one empty row — say which regions, before anything is written.
    // Standalone (no backend): there is no snapshot to refuse it, files only.
    const noArea = hasApiBackend ? [...entries].filter(([, row]) => !row.AreaName).map(([id]) => id) : [];
    if (noArea.length > 0) {
        store.showToast(
            `Save cancelled: ${noArea.length} region(s) have no AreaName (assign a continent or fill it in): ` +
                describeRegionIDs(noArea),
            'error',
        );
        return;
    }

    try {
        // Database snapshot first, files second: the snapshot write validates
        // the rows and is the step that can refuse them. In the other order a
        // refused save had already rewritten refregion.txt / regioncode.txt.
        const bindRows = buildBindAssocServerRows(editor, entries);
        if (hasApiBackend) {
            await saveRefRegionToLocalDatabase(buildRefRegionRows(entries));
            useRefSyncStatusStore.getState().markLocalPending('refregion');

            await saveBindAssocServerToServer(bindRows);
            useRefSyncStatusStore.getState().markLocalPending('refregionbindassocserver');
        }

        const loader = editor.loader;
        const dir = joinPath(loader.rootDirPath, 'Media', 'server_dep', 'silkroad', 'textdata');
        await ensureDir(dir);
        const text = serializeRefRegion(data);
        await writeBinary(joinPath(dir, 'refregion.txt'), encodeTextFile(text, loader.textFileFormats?.refRegion));

        const regionCodeMerged = mergeRegionCodeWithRegions(loader, entries.keys());
        const regionCodeText = serializeRegionCode(regionCodeMerged);
        await writeBinary(
            joinPath(dir, 'regioncode.txt'),
            encodeTextFile(regionCodeText, loader.textFileFormats?.regionCode),
        );
        loader.regionCodeData = regionCodeMerged;

        const kept = commitRefRegionEditorEntries(editor, entries, { synced: true });

        editor._originalEntries = new Map();
        editor._regionRows = new Map();
        for (const [id, entry] of kept) {
            if (entries.has(id)) editor._originalEntries.set(id, { ...entry });
            editor._regionRows.set(id, { ...entry });
        }
        const savedText = hasApiBackend
            ? `Saved ${entries.size} regions + ${bindRows.length} server bindings`
            : `Saved ${entries.size} regions to refregion.txt / regioncode.txt`;
        store.setUiState({ statusText: hasApiBackend ? `${savedText} (pending DB push)` : savedText });
        const dropped = warnDroppedRegions(editor);
        store.showToast(savedText + (dropped ? ` — ⚠ ${dropped}` : ''), dropped ? 'info' : undefined);

        // Refresh sidebar status from authoritative server state
        if (hasApiBackend) useRefSyncStatusStore.getState().load();
    } catch (err) {
        useRefRegionEditorStore.getState().showToast(`Save failed: ${err.message}`, 'error');
    }
}
