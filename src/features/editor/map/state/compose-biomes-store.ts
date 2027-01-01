// @ts-nocheck
import { create } from 'zustand';
import { newUserBiomeId, isBuiltinBiomeId } from '@/features/editor/map/tools/compose/compose-biomes';
import builtinBiomes from '@/features/editor/map/tools/compose/builtin-biomes/object.json';

const STORAGE_KEY = 'sro_compose_biomes_v1';

function loadFromStorage() {
    try {
        const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveToStorage(userBiomes) {
    try {
        if (typeof window === 'undefined') return;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(userBiomes));
    } catch {
        // localStorage might be unavailable (private mode, quota); non-fatal.
    }
}

// Biomes = reusable object bundles (object IDs + weights), independent of scatter params.
// Builtins live in data/biomes/object.json and are fetched at runtime (no bundle staleness).
// User biomes are persisted in localStorage and editable.
export const useComposeBiomesStore = create<any>((set, get) => ({
    builtin: [],
    builtinLoaded: false,
    user: loadFromStorage(),

    list: () => [...get().builtin, ...get().user],

    findById: (id) => {
        if (!id) return null;
        return [...get().builtin, ...get().user].find((b) => b.id === id) || null;
    },

    // Builtins ship with the app (bundled JSON, upstream served by /api/biomes/object).
    reloadBuiltin: async () => {
        set({ builtin: Array.isArray(builtinBiomes) ? builtinBiomes : [], builtinLoaded: true });
    },

    saveAsNew: ({ name, description, picks }) => {
        const biome = {
            id: newUserBiomeId(),
            name: name || 'Untitled biome',
            description: description || '',
            picks: (picks || []).map((p) => ({ objID: p.objID, weight: p.weight ?? 1 })),
        };
        const next = [...get().user, biome];
        saveToStorage(next);
        set({ user: next });
        return biome.id;
    },

    update: (id, patch) => {
        if (isBuiltinBiomeId(id)) return false;
        const next = get().user.map((b) => (b.id === id ? { ...b, ...patch } : b));
        saveToStorage(next);
        set({ user: next });
        return true;
    },

    delete: (id) => {
        if (isBuiltinBiomeId(id)) return false;
        const next = get().user.filter((b) => b.id !== id);
        saveToStorage(next);
        set({ user: next });
        return true;
    },

    exportUser: () => JSON.stringify(get().user, null, 2),

    importUser: (json) => {
        try {
            const parsed = JSON.parse(json);
            if (!Array.isArray(parsed)) return false;
            const valid = parsed.filter((b) => b && typeof b.id === 'string' && typeof b.name === 'string');
            saveToStorage(valid);
            set({ user: valid });
            return true;
        } catch {
            return false;
        }
    },
}));

// Kick off the initial builtin fetch in the browser.
if (typeof window !== 'undefined') {
    useComposeBiomesStore.getState().reloadBuiltin();
    // Cross-tab sync: admin save broadcasts so open editor tabs refetch.
    try {
        const channel = new BroadcastChannel('sro-biomes');
        channel.addEventListener('message', (e) => {
            if (e.data?.family === 'object') {
                useComposeBiomesStore.getState().reloadBuiltin();
            }
        });
    } catch {
        // BroadcastChannel unavailable; admin edits will require a manual reload.
    }
}
