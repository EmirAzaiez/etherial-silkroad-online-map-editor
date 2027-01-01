import { create } from 'zustand';
import {
    DEFAULT_SPAWN_FILTERS,
    type SpawnFilters,
    type SpawnIndexEntry,
    type SpawnType,
} from '@/features/editor/map/state/spawn-filters';

const DEFAULT_STATE = {
    loaded: false,
    loadStatus: '',
    loadStatusColor: '#666',
    showFilters: false,
    /** What the map draws — see spawn-filters.ts. */
    filters: { ...DEFAULT_SPAWN_FILTERS, types: { ...DEFAULT_SPAWN_FILTERS.types } } as SpawnFilters,
    /** Per-mob breakdown of the loaded world, for the filter list. */
    spawnIndex: [] as SpawnIndexEntry[],
    /** How much the filter is actually hiding, refreshed with the visuals. */
    spawnCounts: { total: 0, inRange: 0, visible: 0 },
    placing: false,
    selectedNest: null,
    editFields: null,
    pickerOpen: false,
    pickerMode: null,
    pickerEntries: [],
    pickerPosition: null,
    dragPos: null,
    dragRegion: null,
    /** Set by external code (e.g. spawn page reading ?focus=nest:42) before spawnData
     *  is loaded. The spawn-tool consumes this once after loadSpawns() to navigate the
     *  camera and select the requested nest/hive, then clears it. */
    pendingFocus: null as { kind: 'nest' | 'hive'; id: number } | null,
};

function buildNestFields(nest: any) {
    return {
        dir: nest.wInitialDir,
        radius: nest.nRadius,
        genRadius: nest.nGenerateRadius,
        maxCount: nest.dwMaxTotalCount,
        delayMin: nest.dwDelayTimeMin,
        delayMax: nest.dwDelayTimeMax,
        respawn: nest.btRespawn,
        aggro: nest.aggressType,
    };
}

/**
 * Reselecting the same nest (region refresh after a camera pan, a drag, a
 * tactics rebind) must not wipe what the user typed in the panel: a field that
 * differs from the previous record is a pending edit and is kept; every other
 * field follows the new record. Another nest starts from its own values.
 */
function mergeNestFields(state: any, nest: any) {
    const fresh = buildNestFields(nest);
    const prev = state.selectedNest;
    if (!prev || !state.editFields || prev.dwNestID !== nest.dwNestID) return fresh;
    const base: any = buildNestFields(prev);
    const merged: any = { ...fresh };
    for (const key of Object.keys(fresh)) {
        if (state.editFields[key] !== base[key]) merged[key] = state.editFields[key];
    }
    return merged;
}

export const useSpawnStore = create<any>((set) => ({
    ...DEFAULT_STATE,
    setLoaded: (loaded: boolean) => set({ loaded }),
    setLoadStatus: (loadStatus: string, loadStatusColor = '#666') => set({ loadStatus, loadStatusColor }),
    setShowFilters: (showFilters: boolean) => set({ showFilters }),

    // ── Filters ─────────────────────────────────────────────────────────
    setFilter: <K extends keyof SpawnFilters>(key: K, value: SpawnFilters[K]) =>
        set((state: any) => ({ filters: { ...state.filters, [key]: value } })),
    toggleSpawnType: (type: SpawnType, on: boolean) =>
        set((state: any) => ({ filters: { ...state.filters, types: { ...state.filters.types, [type]: on } } })),
    /** Add/remove one mob from the isolate list; null (all) is the resting state. */
    toggleCodeName: (codeName: string, on: boolean, allCodeNames: string[]) =>
        set((state: any) => {
            const current: string[] = state.filters.codeNames ?? allCodeNames;
            const next = on ? [...new Set([...current, codeName])] : current.filter((c) => c !== codeName);
            // Back to "everything checked" means back to no restriction at all,
            // so a mob added by a later pull is visible rather than silently
            // missing from a frozen list.
            const all = next.length === allCodeNames.length && allCodeNames.every((c) => next.includes(c));
            return { filters: { ...state.filters, codeNames: all ? null : next } };
        }),
    setCodeNames: (codeNames: string[] | null) =>
        set((state: any) => ({ filters: { ...state.filters, codeNames } })),
    resetFilters: () =>
        set({ filters: { ...DEFAULT_SPAWN_FILTERS, types: { ...DEFAULT_SPAWN_FILTERS.types } } }),
    setSpawnIndex: (spawnIndex: SpawnIndexEntry[]) => set({ spawnIndex }),
    setSpawnCounts: (spawnCounts: { total: number; inRange: number; visible: number }) => set({ spawnCounts }),
    setPlacing: (placing: boolean) => set({ placing }),
    setSelectedNest: (selectedNest: any) =>
        set((state: any) => ({
            selectedNest,
            editFields: selectedNest ? mergeNestFields(state, selectedNest) : null,
        })),
    setEditField: (field: string, value: any) =>
        set((state: any) => ({
            editFields: state.editFields ? { ...state.editFields, [field]: value } : null,
        })),
    openPicker: (pickerMode: string, pickerEntries: any[], pickerPosition = null) =>
        set({
            pickerOpen: true,
            pickerMode,
            pickerEntries,
            pickerPosition,
        }),
    closePicker: () =>
        set({
            pickerOpen: false,
            pickerMode: null,
            pickerEntries: [],
            pickerPosition: null,
        }),
    setDragPos: (dragPos: any, dragRegion: any) => set({ dragPos, dragRegion }),
    setPendingFocus: (pendingFocus: { kind: 'nest' | 'hive'; id: number } | null) =>
        set({ pendingFocus }),
    reset: () => set({ ...DEFAULT_STATE }),
}));
