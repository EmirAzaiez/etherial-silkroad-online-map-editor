'use client';

import { useEffect } from 'react';
import { create } from 'zustand';
import { useRefClimateStore } from '@/features/database-refs/use-ref-climate';

export type PendingEntry = {
    modifiedAt: string;
    changeCount: number;
};

export type ClientSource =
    | { kind: 'txt'; relativePath: string; description?: string }
    | { kind: 'db-only'; reason?: string };

export type TableStatus = {
    name: string;
    label: string;
    clientSource: ClientSource;
    present: boolean;
    dumpedAt?: string | null;
    rowCount?: number | null;
    stale?: boolean;
    pending: PendingEntry | null;
    /** Snapshot size on disk, for the storage summary. */
    bytes?: number | null;
    readOnly?: boolean;
};

export type PushPreviewRow = {
    table: string;
    rowCount: number;
    inserted: number;
    updated: number;
    deleted: number;
    unchanged: number;
    reason?: string;
    sql?: string;
};

type State = {
    tables: TableStatus[];
    /** Bytes the whole local mirror occupies — the sum the server reports. */
    totalBytes: number;
    status: 'idle' | 'loading' | 'ready' | 'dumping' | 'pushing' | 'previewing' | 'error';
    error: string | null;
    preview: PushPreviewRow[] | null;
    load: () => Promise<void>;
    /** Dump missing DB-only tables. Pass a tool id to scope to that tool. */
    dumpMissing: (tool?: string) => Promise<void>;
    /** Push pending edits. Pass a tool id to scope the push to one tool. */
    push: (tool?: string) => Promise<void>;
    /** Dry-run the push diff. Pass a tool id to scope the preview to one tool. */
    previewPush: (tool?: string) => Promise<void>;
    clearPreview: () => void;
    markLocalPending: (table: string) => void;
};

async function postSync(body: Record<string, unknown>): Promise<Response> {
    return fetch('/api/database/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}

export const useRefSyncStatusStore = create<State>((set, get) => ({
    tables: [],
    totalBytes: 0,
    status: 'idle',
    error: null,
    preview: null,

    async load() {
        if (get().status === 'loading' || get().status === 'pushing' || get().status === 'dumping') return;
        set({ status: 'loading', error: null });
        try {
            const res = await fetch('/api/database/sync', { cache: 'no-store' });
            if (!res.ok) {
                const text = await res.text();
                set({ tables: [], totalBytes: 0, status: 'error', error: text || `HTTP ${res.status}` });
                return;
            }
            const body = await res.json();
            set({
                tables: body.tables || [],
                totalBytes: Number(body.totalBytes) || 0,
                status: 'ready',
                error: null,
            });
        } catch (err: any) {
            set({ status: 'error', error: err.message || 'fetch failed' });
        }
    },

    async dumpMissing(tool) {
        set({ status: 'dumping', error: null });
        try {
            const res = await postSync({ action: 'dump', ...(tool ? { tool } : {}) });
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                set({ status: 'error', error: body.error || `HTTP ${res.status}` });
                return;
            }
            await get().load();
            await useRefClimateStore.getState().load();
        } catch (err: any) {
            set({ status: 'error', error: err.message || 'dump failed' });
        }
    },

    async push(tool) {
        set({ status: 'pushing', error: null });
        try {
            const res = await postSync({ action: 'push', ...(tool ? { tool } : {}) });
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                set({ status: 'error', error: body.error || `HTTP ${res.status}` });
                return;
            }
            set({ preview: null });
            await get().load();
            await useRefClimateStore.getState().load();
        } catch (err: any) {
            set({ status: 'error', error: err.message || 'push failed' });
        }
    },

    async previewPush(tool) {
        set({ status: 'previewing', error: null });
        try {
            const res = await postSync({ action: 'push', dryRun: true, ...(tool ? { tool } : {}) });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
                set({ status: 'error', error: body.error || `HTTP ${res.status}` });
                return;
            }
            set({ status: 'ready', preview: (body.results as PushPreviewRow[]) || [] });
        } catch (err: any) {
            set({ status: 'error', error: err.message || 'preview failed' });
        }
    },

    clearPreview() {
        set({ preview: null });
    },

    markLocalPending(table) {
        set({
            tables: get().tables.map((t) => {
                if (t.name !== table) return t;
                const prev = t.pending;
                return {
                    ...t,
                    pending: {
                        modifiedAt: new Date().toISOString(),
                        changeCount: (prev?.changeCount ?? 0) + 1,
                    },
                };
            }),
        });
    },
}));

export function useRefSyncStatusAutoLoad() {
    const status = useRefSyncStatusStore((s) => s.status);
    const load = useRefSyncStatusStore((s) => s.load);
    useEffect(() => {
        if (status === 'idle') load();
    }, [status, load]);
}

export function selectMissingTables(s: State): TableStatus[] {
    return s.tables.filter((t) => !t.present);
}

export function selectPendingTables(s: State): TableStatus[] {
    return s.tables.filter((t) => t.pending !== null);
}
