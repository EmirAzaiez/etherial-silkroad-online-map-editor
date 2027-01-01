'use client';

// Generic local-first client store for a ref-data table: read/save go to
// /api/ref/<table> (disk only, no DB), and a
// BroadcastChannel keeps every open editor tab in sync. Build a per-table store
// once at module scope:
//
//   export const useRefTeleportStore = createRefTableStore<RefTeleportRow>('refteleport');
//
// Pushing edits to the live DB stays a separate, explicit action (Database Sync).
import { useEffect } from 'react';
import { create } from 'zustand';
import { useRefSyncStatusStore } from '@/features/database-refs/use-ref-sync-status';

export type RefTableState<T> = {
    rows: T[] | null;
    dumpedAt: string | null;
    status: 'idle' | 'loading' | 'ready' | 'missing' | 'error' | 'saving';
    error: string | null;
    load: () => Promise<void>;
    /**
     * Replace the whole table. Pass an updater to build the new rows from the
     * latest ones (including edits whose save is still in flight) rather than
     * from a render-time snapshot.
     */
    save: (update: T[] | ((rows: T[]) => T[])) => Promise<boolean>;
};

export function createRefTableStore<T = Record<string, unknown>>(table: string) {
    const channel =
        typeof window !== 'undefined' && 'BroadcastChannel' in window
            ? new BroadcastChannel(`sro-ref-${table}`)
            : null;

    // Every save rewrites the whole table, so saves must apply in order, each
    // on top of the previous one. They used to be built from whatever rows the
    // caller rendered with and were only applied once the server answered: two
    // quick edits (two drags, a keystroke per digit) both started from the same
    // snapshot and whichever POST landed last erased the other on disk. Rows
    // now update at once, the POSTs run one after another, and `confirmed`
    // (what disk holds) is restored if the last one fails.
    let queue: Promise<unknown> = Promise.resolve();
    let pending = 0;
    let revision = 0;
    let confirmed: T[] | null = null;

    const store = create<RefTableState<T>>((set, get) => ({
        rows: null,
        dumpedAt: null,
        status: 'idle',
        error: null,

        async load() {
            if (get().status === 'loading') return;
            // A queued save is about to rewrite the table; reloading now would
            // briefly drop the edits it carries.
            if (pending > 0) return;
            const startRevision = revision;
            set({ status: 'loading', error: null });
            try {
                const res = await fetch(`/api/ref/${table}`, { cache: 'no-store' });
                // A save started meanwhile owns rows/status now.
                if (revision !== startRevision) return;
                if (!res.ok) {
                    const text = await res.text();
                    set({ rows: null, status: 'error', error: text || `HTTP ${res.status}` });
                    return;
                }
                const body = await res.json();
                if (revision !== startRevision) return;
                if (!body.present) {
                    confirmed = [];
                    set({ rows: [], dumpedAt: null, status: 'missing', error: null });
                    return;
                }
                confirmed = body.rows as T[];
                set({ rows: body.rows as T[], dumpedAt: body.dumpedAt ?? null, status: 'ready', error: null });
            } catch (err: any) {
                if (revision !== startRevision) return;
                set({ rows: null, status: 'error', error: err?.message || 'fetch failed' });
            }
        },

        save(update) {
            const current = get().rows;
            if (typeof update === 'function' && current == null) {
                set({ error: 'The table is not loaded yet.' });
                return Promise.resolve(false);
            }
            const rows = typeof update === 'function' ? update(current as T[]) : update;
            revision += 1;
            pending += 1;
            set({ rows, status: 'saving', error: null });

            const run = async () => {
                let ok = false;
                let error: string | null = null;
                let dumpedAt: string | null = null;
                try {
                    const res = await fetch(`/api/ref/${table}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ rows }),
                    });
                    const body = await res.json().catch(() => ({}));
                    if (res.ok) {
                        ok = true;
                        confirmed = rows;
                        dumpedAt = body.dumpedAt ?? null;
                    } else {
                        error = body.error || `HTTP ${res.status}`;
                    }
                } catch (err: any) {
                    error = err?.message || 'save failed';
                }
                pending -= 1;
                if (ok) {
                    // Reflect the new pending marker in the Database Sync surface and
                    // nudge other tabs to reload from disk.
                    useRefSyncStatusStore.getState().markLocalPending(table);
                    channel?.postMessage({ type: 'saved' });
                }
                // Only the last save in the queue settles rows/status: it carries
                // every earlier edit, so its outcome is what disk holds.
                if (pending === 0) {
                    if (ok) set({ rows, dumpedAt, status: 'ready', error: null });
                    else set({ rows: confirmed ?? get().rows, status: 'error', error });
                } else if (ok) {
                    set({ dumpedAt });
                }
                return ok;
            };
            const result = queue.then(run);
            queue = result.catch(() => false);
            return result;
        },
    }));

    if (channel) {
        channel.onmessage = (e) => {
            if (e.data?.type === 'saved') store.getState().load();
        };
    }

    return store;
}

/** Auto-load a ref-table store on first mount (idle → load). */
export function useRefTableAutoLoad<T>(useStore: ReturnType<typeof createRefTableStore<T>>) {
    const status = useStore((s) => s.status);
    const load = useStore((s) => s.load);
    useEffect(() => {
        if (status === 'idle') load();
    }, [status, load]);
}
