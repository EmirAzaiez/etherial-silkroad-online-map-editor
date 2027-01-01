// @ts-nocheck
import { create } from 'zustand';
import { BUILTIN_PRESETS, newUserPresetId, isBuiltinPresetId } from '@/features/editor/map/tools/compose/compose-presets';

const STORAGE_KEY = 'sro_compose_presets_v1';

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

function saveToStorage(userPresets) {
    try {
        if (typeof window === 'undefined') return;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(userPresets));
    } catch {
        // localStorage might be unavailable (private mode, quota); ignore — non-fatal.
    }
}

// Presets store. Builtin presets are read-only and live in code.
// User presets are persisted to localStorage and editable/deletable.
export const useComposePresetsStore = create<any>((set, get) => ({
    builtin: BUILTIN_PRESETS,
    user: loadFromStorage(),

    // All presets, builtin first.
    list: () => [...BUILTIN_PRESETS, ...get().user],

    findById: (id) => {
        if (!id) return null;
        return [...BUILTIN_PRESETS, ...get().user].find((p) => p.id === id) || null;
    },

    // Save current snapshot under a name. Adds to user presets and returns the new id.
    saveAsNew: ({ name, description, params, picks }) => {
        const preset = {
            id: newUserPresetId(),
            name: name || 'Untitled preset',
            description: description || '',
            params: { ...params },
            picks: picks ?? [],
        };
        const next = [...get().user, preset];
        saveToStorage(next);
        set({ user: next });
        return preset.id;
    },

    // Overwrite a user preset in place. Builtins are protected.
    update: (id, patch) => {
        if (isBuiltinPresetId(id)) return false;
        const next = get().user.map((p) => (p.id === id ? { ...p, ...patch } : p));
        saveToStorage(next);
        set({ user: next });
        return true;
    },

    delete: (id) => {
        if (isBuiltinPresetId(id)) return false;
        const next = get().user.filter((p) => p.id !== id);
        saveToStorage(next);
        set({ user: next });
        return true;
    },

    // Export user presets as a JSON blob (for sharing). Returns the string.
    exportUser: () => JSON.stringify(get().user, null, 2),

    // Replace user presets with the parsed JSON (validating roughly).
    importUser: (json) => {
        try {
            const parsed = JSON.parse(json);
            if (!Array.isArray(parsed)) return false;
            const valid = parsed.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string');
            saveToStorage(valid);
            set({ user: valid });
            return true;
        } catch {
            return false;
        }
    },
}));
