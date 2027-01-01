// @ts-nocheck
import { computeLinkedRegions, dropRegionsInactiveInMfo } from '@/shared/game/parsers/refregion';
import { rowToRefRegionRow } from '@/features/editor/map/runtime/refregion-editor-persistence';
import { useRefSyncStatusStore } from '@/features/database-refs/use-ref-sync-status';
import { hasApiBackend } from '@/standalone/api-bridge';

// Map-side region edits (Set climate, World editor create / paste / delete /
// MFO toggles, region copy, chunk import) used to reach refregion.txt only:
// the local _RefRegion snapshot — what the DB push ships — kept the old rows,
// so the server never saw them. After a map save has rewritten refregion.txt,
// the rows the loader flagged (loader.markRefRegionChanged) are posted to
// /api/database/refregion as a delta, together with the LinkedRegion_* of
// their neighbours (which change when a region appears or disappears).

const NEIGHBOUR_OFFSETS = [
    [-1, -1],
    [0, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
];

/**
 * Rows to upsert / IDs to remove / neighbour links, computed from the same row
 * set saveAll just wrote (MFO-inactive regions dropped, links recomputed).
 * Null when nothing was flagged.
 */
export function buildRefRegionDelta(loader) {
    const changed = loader._refRegionChanged;
    if (!changed?.size || !loader.refRegionData) return null;

    const entries = new Map();
    for (const [id, row] of loader.refRegionData.entries) entries.set(id, { ...row, wRegionID: id });
    dropRegionsInactiveInMfo(entries, loader.mapInfo);
    computeLinkedRegions(entries);

    const upsert = [];
    const remove = [];
    const neighbours = new Set();
    for (const id of changed) {
        if (entries.has(id)) upsert.push(rowToRefRegionRow({ ...entries.get(id), wRegionID: id & 0xffff }));
        else remove.push(id & 0xffff);
        if (id & 0x8000) continue;
        const x = id & 0xff;
        const z = (id >> 8) & 0x7f;
        for (const [dx, dz] of NEIGHBOUR_OFFSETS) {
            const nx = x + dx;
            const nz = z + dz;
            if (nx < 0 || nx > 255 || nz < 0 || nz > 127) continue;
            const nid = (nz << 8) | nx;
            if (entries.has(nid) && !changed.has(nid)) neighbours.add(nid);
        }
    }
    const links = [...neighbours].map((id) => {
        const row = entries.get(id);
        const link = { wRegionID: id };
        for (let i = 1; i <= 10; i++) link[`LinkedRegion_${i}`] = row[`LinkedRegion_${i}`] ?? 0;
        return link;
    });
    return { upsert, remove, links, changedIds: [...changed] };
}

/**
 * Push the flagged rows into the local _RefRegion snapshot. Call after a save
 * that wrote refregion.txt. Returns null (nothing to do), { message } or
 * { warning } for the save report.
 */
export async function syncRefRegionSnapshot(loader) {
    let delta;
    try {
        delta = buildRefRegionDelta(loader);
    } catch (err) {
        // The files are written by now: report it, don't fail the save.
        return { warning: `_RefRegion snapshot not updated (${err?.message ?? err}) — retried on the next save` };
    }
    if (!delta) return null;
    // Standalone: refregion.txt is the only copy, there is no snapshot to update.
    if (!hasApiBackend) {
        for (const id of delta.changedIds) loader._refRegionChanged.delete(id);
        loader._refRegionDeleted = [];
        return null;
    }
    const { upsert, remove, links, changedIds } = delta;
    // Only what this call sent: IDs flagged while the request is in flight
    // stay for the next save.
    const clearSent = () => {
        for (const id of changedIds) loader._refRegionChanged.delete(id);
        loader._refRegionDeleted = [];
    };

    try {
        const res = await fetch('/api/database/refregion', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ upsert, remove, links }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.status === 409 && body.code === 'no-snapshot') {
            // Nothing to merge into until the table is pulled. Warn once rather
            // than on every save; the RefRegion editor's Save stores the full set.
            clearSent();
            return {
                warning: `_RefRegion not updated: ${changedIds.length} edited region(s) are in refregion.txt only — ${body.error}`,
            };
        }
        if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
        clearSent();
        const status = useRefSyncStatusStore.getState();
        status.markLocalPending('refregion');
        status.load();
        return { message: `_RefRegion: ${upsert.length} row(s) updated, ${remove.length} removed (pending DB push)` };
    } catch (err) {
        return { warning: `_RefRegion snapshot not updated (${err?.message ?? err}) — retried on the next save` };
    }
}
