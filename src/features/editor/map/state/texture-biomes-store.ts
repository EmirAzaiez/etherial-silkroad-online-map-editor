// @ts-nocheck
import { create } from 'zustand';
import {
    isBuiltinTextureBiomeId,
    newUserTextureBiomeId,
} from '@/features/editor/map/tools/biome/texture-biomes';
import builtinBiomes from '@/features/editor/map/tools/compose/builtin-biomes/texture.json';

const STORAGE_KEY = 'sro_texture_biomes_v1';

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

// Accept either [{id, weight}, ...] or a comma/space-separated string of IDs
// (defaults each weight to 1). Drops NaN/negative entries and collapses
// duplicate IDs by summing their weights.
function normaliseTextures(value) {
    if (!value) return [];
    let raw;
    if (Array.isArray(value)) raw = value;
    else raw = String(value).split(/[\s,]+/).filter(Boolean).map((s) => ({ id: s, weight: 1 }));

    const merged = new Map();
    for (const entry of raw) {
        const id =
            typeof entry === 'number' ? entry : parseInt(String(entry.id ?? entry).trim(), 10);
        if (!Number.isFinite(id) || id < 0) continue;
        const weight = Math.max(0, Number.isFinite(+entry.weight) ? +entry.weight : 1);
        merged.set(id, (merged.get(id) || 0) + weight);
    }
    return Array.from(merged, ([id, weight]) => ({ id, weight }));
}

// Texture biomes = reusable palettes of weighted texture IDs.
// Builtins live in data/biomes/texture.json, bundled from tools/compose/builtin-biomes/texture.json.
// User biomes are persisted in localStorage.
export const useTextureBiomesStore = create<any>((set, get) => ({
    builtin: [],
    builtinLoaded: false,
    user: loadFromStorage(),

    list: () => [...get().builtin, ...get().user],

    findById: (id) => {
        if (!id) return null;
        return [...get().builtin, ...get().user].find((b) => b.id === id) || null;
    },

    // Builtins ship with the app (bundled JSON, upstream served by /api/biomes/texture).
    reloadBuiltin: async () => {
        set({ builtin: Array.isArray(builtinBiomes) ? builtinBiomes : [], builtinLoaded: true });
    },

    saveAsNew: ({ name, description, textures }) => {
        const tex = normaliseTextures(textures);
        if (tex.length === 0) return null;
        const biome = {
            id: newUserTextureBiomeId(),
            name: name?.trim() || 'Untitled texture biome',
            description: description?.trim() || '',
            textures: tex,
        };
        const next = [...get().user, biome];
        saveToStorage(next);
        set({ user: next });
        return biome.id;
    },

    update: (id, patch) => {
        if (isBuiltinTextureBiomeId(id)) return false;
        const cleaned = { ...patch };
        if ('textures' in cleaned) cleaned.textures = normaliseTextures(cleaned.textures);
        const next = get().user.map((b) => (b.id === id ? { ...b, ...cleaned } : b));
        saveToStorage(next);
        set({ user: next });
        return true;
    },

    delete: (id) => {
        if (isBuiltinTextureBiomeId(id)) return false;
        const next = get().user.filter((b) => b.id !== id);
        saveToStorage(next);
        set({ user: next });
        return true;
    },

    exportUser: () => JSON.stringify(get().user, null, 2),

    importUser: (json, { replace = false } = {}) => {
        try {
            const parsed = JSON.parse(json);
            const incoming = Array.isArray(parsed) ? parsed : [parsed];
            const valid = incoming
                .map((b) => {
                    if (!b || typeof b.name !== 'string') return null;
                    let layers = null;
                    let textures = null;
                    if (b.layers && typeof b.layers === 'object') {
                        layers = {
                            flat: normaliseTextures(b.layers.flat),
                            slope: normaliseTextures(b.layers.slope),
                            cliff: normaliseTextures(b.layers.cliff),
                        };
                        if (layers.flat.length + layers.slope.length + layers.cliff.length === 0) {
                            return null;
                        }
                    } else if (Array.isArray(b.textures) && b.textures.length > 0) {
                        textures = normaliseTextures(b.textures);
                        if (textures.length === 0) return null;
                    } else {
                        return null;
                    }
                    return {
                        id: typeof b.id === 'string' && b.id ? b.id : newUserTextureBiomeId(),
                        name: b.name,
                        description: typeof b.description === 'string' ? b.description : '',
                        ...(layers ? { layers } : { textures }),
                    };
                })
                .filter(Boolean);
            if (valid.length === 0) return 0;

            let next;
            if (replace) {
                next = valid;
            } else {
                const byId = new Map(get().user.map((b) => [b.id, b]));
                for (const b of valid) byId.set(b.id, b);
                next = Array.from(byId.values());
            }
            saveToStorage(next);
            set({ user: next });
            return valid.length;
        } catch {
            return 0;
        }
    },
}));

if (typeof window !== 'undefined') {
    useTextureBiomesStore.getState().reloadBuiltin();
    try {
        const channel = new BroadcastChannel('sro-biomes');
        channel.addEventListener('message', (e) => {
            if (e.data?.family === 'texture') {
                useTextureBiomesStore.getState().reloadBuiltin();
            }
        });
    } catch {
        // BroadcastChannel unavailable.
    }
}
