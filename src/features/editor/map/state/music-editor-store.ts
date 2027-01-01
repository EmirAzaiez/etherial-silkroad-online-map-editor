import { create } from 'zustand';

export type MusicEditorAmbient = {
    wav: string;
    range: string | number;
};

export type MusicEditorPeriod = {
    name: string;
    ambients: MusicEditorAmbient[];
};

export type MusicEditorZone = {
    index: number;
    type: string;
    name: string;
    folder: string;
    music: string;
    count: number;
    color: string;
    periods: MusicEditorPeriod[];
};

export type MusicEditorModalState =
    | { kind: null }
    | { kind: 'new-zone' }
    | { kind: 'change-music'; zoneIndex: number }
    | { kind: 'upload-music' };

type MusicEditorActions = {
    close: (() => void) | null;
    save: (() => void | Promise<void>) | null;
    toggleEraser: (() => void) | null;
    selectZone: ((zoneIndex: number) => void) | null;
    cycleZoneColor: ((zoneIndex: number) => void) | null;
    openNewZoneModal: (() => void) | null;
    openChangeMusicModal: ((zoneIndex: number) => void) | null;
    openUploadMusicModal: (() => void) | null;
    closeModal: (() => void) | null;
    createZone: ((payload: { type: string; name: string; folder: string; music: string }) => void) | null;
    changeZoneMusic: ((zoneIndex: number, music: string) => void) | null;
    uploadMusicFile: ((fileName: string, data: ArrayBuffer) => void | Promise<void>) | null;
    deleteZone: ((zoneIndex: number) => void) | null;
};

type MusicEditorState = {
    zones: MusicEditorZone[];
    selectedZoneIndex: number | null;
    eraseMode: boolean;
    coordText: string;
    zoomText: string;
    statusText: string;
    musicFiles: string[];
    modal: MusicEditorModalState;
    actions: MusicEditorActions;
    setUiState: (
        next: Partial<
            Pick<
                MusicEditorState,
                | 'zones'
                | 'selectedZoneIndex'
                | 'eraseMode'
                | 'coordText'
                | 'zoomText'
                | 'statusText'
                | 'musicFiles'
                | 'modal'
            >
        >,
    ) => void;
    setActions: (actions: Partial<MusicEditorActions>) => void;
    reset: () => void;
};

const defaultActions = (): MusicEditorActions => ({
    close: null,
    save: null,
    toggleEraser: null,
    selectZone: null,
    cycleZoneColor: null,
    openNewZoneModal: null,
    openChangeMusicModal: null,
    openUploadMusicModal: null,
    closeModal: null,
    createZone: null,
    changeZoneMusic: null,
    uploadMusicFile: null,
    deleteZone: null,
});

const defaultState = () => ({
    zones: [],
    selectedZoneIndex: null,
    eraseMode: false,
    coordText: '',
    zoomText: '1.0x',
    statusText: '',
    musicFiles: [],
    modal: { kind: null } as MusicEditorModalState,
    actions: defaultActions(),
});

export const useMusicEditorStore = create<MusicEditorState>((set) => ({
    ...defaultState(),
    setUiState: (next) => set(next),
    setActions: (actions) => set((state) => ({ actions: { ...state.actions, ...actions } })),
    reset: () => set(defaultState()),
}));
