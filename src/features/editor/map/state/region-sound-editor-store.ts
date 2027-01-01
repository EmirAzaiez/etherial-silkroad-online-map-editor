import { create } from 'zustand';

export type RegionSoundEditorAmbient = {
    wav: string;
    range: string;
};

export type RegionSoundEditorPeriod = {
    name: string;
    ambients: RegionSoundEditorAmbient[];
};

export type RegionSoundEditorProfile = {
    name: string;
    music: string;
    color: string;
    count: number;
    periods: RegionSoundEditorPeriod[];
};

type RegionSoundEditorActions = {
    close: (() => void) | null;
    save: (() => void | Promise<void>) | null;
    toggleEraser: (() => void) | null;
    selectProfile: ((name: string) => void) | null;
    cycleProfileColor: ((name: string) => void) | null;
};

type RegionSoundEditorState = {
    profiles: RegionSoundEditorProfile[];
    selectedProfile: string | null;
    eraseMode: boolean;
    coordText: string;
    zoomText: string;
    statusText: string;
    actions: RegionSoundEditorActions;
    setUiState: (
        next: Partial<
            Pick<
                RegionSoundEditorState,
                'profiles' | 'selectedProfile' | 'eraseMode' | 'coordText' | 'zoomText' | 'statusText'
            >
        >,
    ) => void;
    setActions: (actions: Partial<RegionSoundEditorActions>) => void;
    reset: () => void;
};

const defaultActions = (): RegionSoundEditorActions => ({
    close: null,
    save: null,
    toggleEraser: null,
    selectProfile: null,
    cycleProfileColor: null,
});

const defaultState = () => ({
    profiles: [],
    selectedProfile: null,
    eraseMode: false,
    coordText: '',
    zoomText: '1.0x',
    statusText: '',
    actions: defaultActions(),
});

export const useRegionSoundEditorStore = create<RegionSoundEditorState>((set) => ({
    ...defaultState(),
    setUiState: (next) => set(next),
    setActions: (actions) => set((state) => ({ actions: { ...state.actions, ...actions } })),
    reset: () => set(defaultState()),
}));
