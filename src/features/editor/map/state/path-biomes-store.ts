// @ts-nocheck
import { create } from 'zustand';
import {
    isBuiltinPathBiomeId,
    newUserPathBiomeId,
} from '@/features/editor/map/tools/path/path-biomes';
import builtinBiomes from '@/features/editor/map/tools/compose/builtin-biomes/path.json';

const STORAGE_KEY = 'sro_path_biomes_v1';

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

// Normalise an array of texture IDs from user input. Accepts arrays of numbers
// or comma/space-separated strings; drops NaN/negative entries.
function normaliseBand(value) {
    if (!value) return [];
    let arr;
    if (Array.isArray(value)) arr = value;
    else arr = String(value).split(/[\s,]+/);
    const out = [];
    for (const v of arr) {
        const n = typeof v === 'number' ? v : parseInt(String(v).trim(), 10);
        if (Number.isFinite(n) && n >= 0) out.push(n);
    }
    return out;
}

// Path biomes = reusable road compositions (main/submain/border/subborder).
// Builtins live in data/biomes/path.json, bundled from tools/compose/builtin-biomes/path.json.
// User biomes are persisted in localStorage.
export const usePathBiomesStore = create<any>((set, get) => ({
    builtin: [],
    builtinLoaded: false,
    user: loadFromStorage(),

    list: () => [...get().builtin, ...get().user],

    findById: (id) => {
        if (!id) return null;
        return [...get().builtin, ...get().user].find((b) => b.id === id) || null;
    },

    // Builtins ship with the app (bundled JSON, upstream served by /api/biomes/path).
    reloadBuiltin: async () => {
        set({ builtin: Array.isArray(builtinBiomes) ? builtinBiomes : [], builtinLoaded: true });
    },

    saveAsNew: ({ name, description, main, submain, border, subborder, widthCells, borderCells }) => {
        const mainIds = normaliseBand(main);
        if (mainIds.length === 0) return null;
        const biome = {
            id: newUserPathBiomeId(),
            name: name?.trim() || 'Untitled biome',
            description: description?.trim() || '',
            main: mainIds,
            submain: normaliseBand(submain),
            border: normaliseBand(border),
            subborder: normaliseBand(subborder),
            widthCells: Math.max(1, Math.min(12, parseInt(widthCells, 10) || 4)),
            borderCells: Math.max(0, Math.min(6, parseInt(borderCells, 10) || 1)),
        };
        const next = [...get().user, biome];
        saveToStorage(next);
        set({ user: next });
        return biome.id;
    },

    update: (id, patch) => {
        if (isBuiltinPathBiomeId(id)) return false;
        const cleaned = { ...patch };
        if ('main' in cleaned) cleaned.main = normaliseBand(cleaned.main);
        if ('submain' in cleaned) cleaned.submain = normaliseBand(cleaned.submain);
        if ('border' in cleaned) cleaned.border = normaliseBand(cleaned.border);
        if ('subborder' in cleaned) cleaned.subborder = normaliseBand(cleaned.subborder);
        const next = get().user.map((b) => (b.id === id ? { ...b, ...cleaned } : b));
        saveToStorage(next);
        set({ user: next });
        return true;
    },

    delete: (id) => {
        if (isBuiltinPathBiomeId(id)) return false;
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
            const valid = parsed.filter((b) => b && typeof b.id === 'string' && Array.isArray(b.main));
            saveToStorage(valid);
            set({ user: valid });
            return true;
        } catch {
            return false;
        }
    },
}));

if (typeof window !== 'undefined') {
    usePathBiomesStore.getState().reloadBuiltin();
    try {
        const channel = new BroadcastChannel('sro-biomes');
        channel.addEventListener('message', (e) => {
            if (e.data?.family === 'path') {
                usePathBiomesStore.getState().reloadBuiltin();
            }
        });
    } catch {
        // BroadcastChannel unavailable.
    }
}
