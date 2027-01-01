import { create } from 'zustand';

export type RefRegionEditorContinent = {
    name: string;
    count: number;
    color: string;
    assocServer: number;
};

export type RefRegionEditorMode = 'continent' | 'region';

export type RefRegionEditorRegionDetails = {
    wRegionID: number;
    X: number;
    Z: number;
    active: boolean;
    hasRow: boolean;
    ContinentName: string;
    AreaName: string;
    IsBattleField: number;
    Climate: number;
    MaxCapacity: number;
};

type RefRegionEditorActions = {
    close: (() => void) | null;
    save: (() => void | Promise<void>) | null;
    addContinent: (() => void) | null;
    selectContinent: ((name: string) => void) | null;
    cycleContinentColor: ((name: string) => void) | null;
    deleteContinent: ((name: string) => void) | null;
    renameContinent: ((currentName: string, newName: string) => void) | null;
    setContinentAssocServer: ((name: string, assocServer: number) => void) | null;
    exportContinentSQL: ((name: string) => void | Promise<void>) | null;
    setMode: ((mode: RefRegionEditorMode) => void) | null;
    selectRegion: ((wRegionID: number) => void) | null;
    updateRegionField: ((wRegionID: number, field: string, value: string | number) => void) | null;
    enableRegion: ((wRegionID: number) => void) | null;
    disableRegion: ((wRegionID: number) => void) | null;
};

export type RefRegionEditorToast = {
    id: number;
    message: string;
    tone: 'success' | 'error' | 'info';
};

type RefRegionEditorState = {
    continents: RefRegionEditorContinent[];
    selectedContinent: string | null;
    mode: RefRegionEditorMode;
    selectedRegion: RefRegionEditorRegionDetails | null;
    coordText: string;
    zoomText: string;
    statusText: string;
    toast: RefRegionEditorToast | null;
    actions: RefRegionEditorActions;
    setUiState: (
        next: Partial<
            Pick<
                RefRegionEditorState,
                | 'continents'
                | 'selectedContinent'
                | 'mode'
                | 'selectedRegion'
                | 'coordText'
                | 'zoomText'
                | 'statusText'
            >
        >,
    ) => void;
    showToast: (message: string, tone?: RefRegionEditorToast['tone']) => void;
    dismissToast: (id?: number) => void;
    setActions: (actions: Partial<RefRegionEditorActions>) => void;
    reset: () => void;
};

const defaultActions = (): RefRegionEditorActions => ({
    close: null,
    save: null,
    addContinent: null,
    selectContinent: null,
    cycleContinentColor: null,
    deleteContinent: null,
    renameContinent: null,
    setContinentAssocServer: null,
    exportContinentSQL: null,
    setMode: null,
    selectRegion: null,
    updateRegionField: null,
    enableRegion: null,
    disableRegion: null,
});

const defaultState = (): Omit<
    RefRegionEditorState,
    'setUiState' | 'showToast' | 'dismissToast' | 'setActions' | 'reset'
> => ({
    continents: [],
    selectedContinent: null,
    mode: 'continent',
    selectedRegion: null,
    coordText: '',
    zoomText: '1.0x',
    statusText: '',
    toast: null,
    actions: defaultActions(),
});

let toastSeq = 0;

export const useRefRegionEditorStore = create<RefRegionEditorState>((set) => ({
    ...defaultState(),
    setUiState: (next) => set(next),
    showToast: (message, tone = 'success') => {
        toastSeq += 1;
        set({ toast: { id: toastSeq, message, tone } });
    },
    dismissToast: (id) =>
        set((state) => {
            if (id !== undefined && state.toast?.id !== id) return state;
            return { toast: null };
        }),
    setActions: (actions) => set((state) => ({ actions: { ...state.actions, ...actions } })),
    reset: () => set(defaultState()),
}));
