import { create } from 'zustand';
import type { AISkillRow, TacticsRow } from '@/shared/game/engine/tactics-decode';

export interface TacticsSibling {
    dwTacticsID: number;
    codeName: string;
    objName: string;
}

export interface TacticsUsage {
    nestCount: number;
    hiveCount: number;
}

export interface TacticsDetail {
    tactic: TacticsRow;
    aiSkills: AISkillRow[];
    champion: TacticsRow | null;
    usage: TacticsUsage;
    siblings: TacticsSibling[];
}

export interface TacticsListItem {
    dwTacticsID: number;
    dwObjID: number;
    btAggressType: number;
    nSightRange: number;
    btBattleStyle: number;
    dwChampionTacticsID: number;
    tacticsDesc: string;
    codeName: string;
    objName: string;
    nameStr: string;
    assocFile: string;
    level: number;
    maxHP: number;
    spawnType: string;
    nestCount: number;
}

export interface TacticsListState {
    rows: TacticsListItem[];
    total: number;
    page: number;
    pageSize: number;
    filter: string;
    loading: boolean;
    error: string | null;
}

export interface AISkillCatalogItem {
    id: number;
    basicCode: string;
    skillName: string;
    iconFile: string;
    basicLevel: number;
    basicGroup: string;
    actionRange: number;
    aiAttackChance: number;
    aiSkillType: number;
}

interface TacticsStoreState {
    cache: Map<number, TacticsDetail>;
    loading: Set<number>;
    errorByTactic: Map<number, string>;
    currentTacticsId: number | null;
    setCurrent: (tacticsId: number | null) => void;
    fetchTactics: (tacticsId: number, force?: boolean) => Promise<TacticsDetail | null>;
    invalidate: (tacticsId: number) => void;


    list: TacticsListState;
    setListFilter: (filter: string) => void;
    setListPage: (page: number) => void;
    fetchList: (overrides?: { filter?: string; page?: number; pageSize?: number }) => Promise<void>;

    drafts: Map<number, Partial<TacticsRow>>;
    aiSkillDrafts: Map<number, AISkillRow[]>;
    saving: Set<number>;
    saveError: Map<number, string>;
    setDraftField: (tacticsId: number, field: keyof TacticsRow, value: number | string) => void;
    setAISkillsDraft: (tacticsId: number, skills: AISkillRow[]) => void;
    resetDraft: (tacticsId: number) => void;
    saveDraft: (tacticsId: number) => Promise<boolean>;
    saveAISkills: (tacticsId: number) => Promise<boolean>;
    bindNestTactics: (nestId: number, tacticsId: number) => Promise<boolean>;

    catalog: AISkillCatalogItem[];
    catalogFilter: string;
    catalogLoading: boolean;
    catalogError: string | null;
    fetchCatalog: (filter?: string) => Promise<void>;
}

/**
 * What a successful write changed in the DB, for the map tools that keep
 * their own copy of those columns (the spawn tool's nests carry the tactic's
 * aggro/description and their bound dwTacticsID). Without it a nest save
 * resent a stale btAggressType and a Bind was reverted by the next nest save.
 */
export type TacticsChange =
    | { kind: 'saved'; tacticsId: number; fields: Partial<TacticsRow> }
    | { kind: 'bound'; nestId: number; tacticsId: number };

const changeListeners = new Set<(change: TacticsChange) => void>();

export function subscribeTacticsChanges(listener: (change: TacticsChange) => void) {
    changeListeners.add(listener);
    return () => {
        changeListeners.delete(listener);
    };
}

function emitTacticsChange(change: TacticsChange) {
    for (const listener of changeListeners) {
        try {
            listener(change);
        } catch (error) {
            console.error('[tactics] change listener failed', error);
        }
    }
}

const inflight = new Map<number, Promise<TacticsDetail | null>>();
let listInflight: Promise<void> | null = null;
let catalogInflight: Promise<void> | null = null;

async function requestTactics(tacticsId: number): Promise<TacticsDetail> {
    const response = await fetch(`/api/spawns/tactics?tacticsId=${tacticsId}`, {
        credentials: 'same-origin',
        cache: 'no-store',
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(payload?.error || `Failed to load tactics ${tacticsId} (${response.status}).`);
    }
    return payload as TacticsDetail;
}

async function requestList(filter: string, page: number, pageSize: number) {
    const params = new URLSearchParams();
    if (filter) params.set('filter', filter);
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));
    const response = await fetch(`/api/spawns/tactics-list?${params.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(payload?.error || `Failed to load tactics list (${response.status}).`);
    }
    return payload as { rows: TacticsListItem[]; total: number; page: number; pageSize: number };
}

async function requestCatalog(filter: string) {
    const params = new URLSearchParams();
    if (filter) params.set('filter', filter);
    params.set('limit', '100');
    const response = await fetch(`/api/spawns/tactics-skill-catalog?${params.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(payload?.error || `Failed to load skill catalog (${response.status}).`);
    }
    return (payload?.rows || []) as AISkillCatalogItem[];
}

const DEFAULT_LIST_STATE: TacticsListState = {
    rows: [],
    total: 0,
    page: 0,
    pageSize: 50,
    filter: '',
    loading: false,
    error: null,
};

export const useTacticsStore = create<TacticsStoreState>((set, get) => ({
    cache: new Map(),
    loading: new Set(),
    errorByTactic: new Map(),
    currentTacticsId: null,

    setCurrent: (tacticsId) => set({ currentTacticsId: tacticsId }),

    invalidate: (tacticsId) => {
        const cache = new Map(get().cache);
        cache.delete(tacticsId);
        const errors = new Map(get().errorByTactic);
        errors.delete(tacticsId);
        set({ cache, errorByTactic: errors });
    },

    fetchTactics: async (tacticsId, force = false) => {
        if (!Number.isInteger(tacticsId) || tacticsId <= 0) return null;
        const state = get();
        if (!force && state.cache.has(tacticsId)) return state.cache.get(tacticsId) || null;
        if (inflight.has(tacticsId)) return inflight.get(tacticsId)!;

        const loading = new Set(state.loading);
        loading.add(tacticsId);
        set({ loading });

        const promise = (async () => {
            try {
                const detail = await requestTactics(tacticsId);
                const cache = new Map(get().cache);
                cache.set(tacticsId, detail);
                const errors = new Map(get().errorByTactic);
                errors.delete(tacticsId);
                const nextLoading = new Set(get().loading);
                nextLoading.delete(tacticsId);
                set({ cache, errorByTactic: errors, loading: nextLoading });

                const aiSkillDrafts = new Map(get().aiSkillDrafts);
                if (!aiSkillDrafts.has(tacticsId)) {
                    aiSkillDrafts.set(tacticsId, detail.aiSkills.map((s) => ({ ...s })));
                    set({ aiSkillDrafts });
                }
                return detail;
            } catch (error: any) {
                const errors = new Map(get().errorByTactic);
                errors.set(tacticsId, error?.message || 'Failed to load tactics.');
                const nextLoading = new Set(get().loading);
                nextLoading.delete(tacticsId);
                set({ errorByTactic: errors, loading: nextLoading });
                return null;
            } finally {
                inflight.delete(tacticsId);
            }
        })();

        inflight.set(tacticsId, promise);
        return promise;
    },

    list: { ...DEFAULT_LIST_STATE },

    setListFilter: (filter) => set({ list: { ...get().list, filter, page: 0 } }),
    setListPage: (page) => set({ list: { ...get().list, page: Math.max(0, page) } }),

    fetchList: async (overrides) => {
        if (listInflight) return listInflight;
        const current = get().list;
        const filter = overrides?.filter ?? current.filter;
        const page = overrides?.page ?? current.page;
        const pageSize = overrides?.pageSize ?? current.pageSize;
        set({ list: { ...current, loading: true, error: null, filter, page, pageSize } });

        listInflight = (async () => {
            try {
                const data = await requestList(filter, page, pageSize);
                set({
                    list: {
                        rows: data.rows,
                        total: data.total,
                        page: data.page,
                        pageSize: data.pageSize,
                        filter,
                        loading: false,
                        error: null,
                    },
                });
            } catch (error: any) {
                set({ list: { ...get().list, loading: false, error: error?.message || 'Failed to load tactics list.' } });
            } finally {
                listInflight = null;
            }
        })();
        return listInflight;
    },

    drafts: new Map(),
    aiSkillDrafts: new Map(),
    saving: new Set(),
    saveError: new Map(),

    setDraftField: (tacticsId, field, value) => {
        const drafts = new Map(get().drafts);
        const current = drafts.get(tacticsId) || {};
        drafts.set(tacticsId, { ...current, [field]: value as any });
        set({ drafts });
    },

    setAISkillsDraft: (tacticsId, skills) => {
        const aiSkillDrafts = new Map(get().aiSkillDrafts);
        aiSkillDrafts.set(tacticsId, skills.map((s) => ({ ...s })));
        set({ aiSkillDrafts });
    },

    resetDraft: (tacticsId) => {
        const drafts = new Map(get().drafts);
        drafts.delete(tacticsId);
        const aiSkillDrafts = new Map(get().aiSkillDrafts);
        const detail = get().cache.get(tacticsId);
        if (detail) aiSkillDrafts.set(tacticsId, detail.aiSkills.map((s) => ({ ...s })));
        else aiSkillDrafts.delete(tacticsId);
        const saveError = new Map(get().saveError);
        saveError.delete(tacticsId);
        set({ drafts, aiSkillDrafts, saveError });
    },

    saveDraft: async (tacticsId) => {
        const draft = get().drafts.get(tacticsId);
        if (!draft || !Object.keys(draft).length) return true;

        const saving = new Set(get().saving);
        saving.add(tacticsId);
        set({ saving });

        try {
            const response = await fetch('/api/spawns/tactics-save', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ dwTacticsID: tacticsId, ...draft }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(payload?.error || `Save failed (${response.status}).`);
            }
            const drafts = new Map(get().drafts);
            drafts.delete(tacticsId);
            const saveError = new Map(get().saveError);
            saveError.delete(tacticsId);
            set({ drafts, saveError });
            emitTacticsChange({ kind: 'saved', tacticsId, fields: draft });
            await get().fetchTactics(tacticsId, true);
            return true;
        } catch (error: any) {
            const saveError = new Map(get().saveError);
            saveError.set(tacticsId, error?.message || 'Save failed.');
            set({ saveError });
            return false;
        } finally {
            const nextSaving = new Set(get().saving);
            nextSaving.delete(tacticsId);
            set({ saving: nextSaving });
        }
    },

    saveAISkills: async (tacticsId) => {
        const skills = get().aiSkillDrafts.get(tacticsId) || [];
        const saving = new Set(get().saving);
        saving.add(tacticsId);
        set({ saving });

        try {
            const response = await fetch('/api/spawns/tactics-skills-save', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tacticsId,
                    skills: skills.map((s) => ({
                        SkillCodeName: s.SkillCodeName,
                        ExcuteConditionType: Number(s.ExcuteConditionType || 0),
                        ExcuteConditionData: Number(s.ExcuteConditionData || 0),
                        Option: Number(s.Option || 0),
                    })),
                }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(payload?.error || `AI skills save failed (${response.status}).`);
            }
            const saveError = new Map(get().saveError);
            saveError.delete(tacticsId);
            set({ saveError });
            await get().fetchTactics(tacticsId, true);
            return true;
        } catch (error: any) {
            const saveError = new Map(get().saveError);
            saveError.set(tacticsId, error?.message || 'AI skills save failed.');
            set({ saveError });
            return false;
        } finally {
            const nextSaving = new Set(get().saving);
            nextSaving.delete(tacticsId);
            set({ saving: nextSaving });
        }
    },

    bindNestTactics: async (nestId, tacticsId) => {
        try {
            const response = await fetch('/api/spawns/tactics-bind', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ nestId, tacticsId }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(payload?.error || `Bind failed (${response.status}).`);
            }
            emitTacticsChange({ kind: 'bound', nestId, tacticsId });
            return true;
        } catch (error: any) {
            const saveError = new Map(get().saveError);
            saveError.set(tacticsId, error?.message || 'Bind failed.');
            set({ saveError });
            return false;
        }
    },

    catalog: [],
    catalogFilter: '',
    catalogLoading: false,
    catalogError: null,

    fetchCatalog: async (filter) => {
        if (catalogInflight) return catalogInflight;
        const nextFilter = filter ?? get().catalogFilter;
        set({ catalogLoading: true, catalogError: null, catalogFilter: nextFilter });
        catalogInflight = (async () => {
            try {
                const rows = await requestCatalog(nextFilter);
                set({ catalog: rows, catalogLoading: false, catalogError: null });
            } catch (error: any) {
                set({ catalogLoading: false, catalogError: error?.message || 'Failed to load skill catalog.' });
            } finally {
                catalogInflight = null;
            }
        })();
        return catalogInflight;
    },
}));

export function getEffectiveTactic(detail: TacticsDetail | null, draft: Partial<TacticsRow> | undefined) {
    if (!detail) return null;
    if (!draft || !Object.keys(draft).length) return detail.tactic;
    return { ...detail.tactic, ...draft };
}
