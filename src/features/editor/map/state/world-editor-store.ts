import { create } from 'zustand';

export type WorldEditorLayers = {
    mfo: boolean;
    m: boolean;
    o2: boolean;
    memory: boolean;
    boundary: boolean;
};

export type WorldEditorPopupAction =
    | 'create'
    | 'enable-mfo'
    | 'disable-mfo'
    | 'copy'
    | 'generate-minimap'
    | 'export'
    | 'rotate'
    | 'flip'
    | 'delete'
    | 'cancel';

export type WorldEditorFlipMode = 'h' | 'v' | 'both';
export type WorldEditorRotateMode = 'cw' | 'ccw' | '180';

export type WorldEditorFlipDialogState = {
    open: boolean;
    selection: { x1: number; y1: number; x2: number; y2: number } | null;
    mode: WorldEditorFlipMode;
    busy: boolean;
    status: string;
};

export type WorldEditorRotateDialogState = {
    open: boolean;
    selection: { x1: number; y1: number; x2: number; y2: number } | null;
    mode: WorldEditorRotateMode;
    busy: boolean;
    status: string;
};

export type WorldEditorExportDialogState = {
    open: boolean;
    selection: { x1: number; y1: number; x2: number; y2: number } | null;
    name: string;
    includeContinentInfo: boolean;
    busy: boolean;
    status: string;
};

export type WorldEditorPopupState = {
    open: boolean;
    x: number;
    y: number;
};

export type WorldEditorImportConflictAsset = {
    objID: number;
    sourcePath: string;
    targetPath?: string;
    status: 'ok' | 'conflict' | 'missing';
};

export type WorldEditorImportDialogState = {
    open: boolean;
    chunkName: string;
    chunkWidth: number;
    chunkHeight: number;
    okCount: number;
    conflictCount: number;
    missingCount: number;
    assets: WorldEditorImportConflictAsset[];
    busy: boolean;
};

export type WorldEditorLoaderState = {
    visible: boolean;
    text: string;
};

export type WorldEditorCreateDialogState = {
    open: boolean;
    width: number;
    height: number;
    textureId: string;
    waterType: 'none' | 'water' | 'ice';
    waterLevel: string;
    heightValue: string;
    hmMin: string;
    hmMax: string;
    expectedWidth: number;
    expectedHeight: number;
    hmInfo: string;
    hmInfoTone: 'muted' | 'ok' | 'error';
    hasHeightmap: boolean;
};

type WorldEditorActions = {
    close: (() => void) | null;
    setLayer: ((key: keyof WorldEditorLayers, checked: boolean) => void) | null;
    dismissPopup: (() => void) | null;
    runPopupAction: ((action: WorldEditorPopupAction) => void) | null;
    closeCreateDialog: (() => void) | null;
    updateCreateField: ((field: string, value: string) => void) | null;
    setCreateWaterType: ((value: WorldEditorCreateDialogState['waterType']) => void) | null;
    loadCreateHeightmapFile: ((file: File | null) => void | Promise<void>) | null;
    submitCreateDialog: (() => void | Promise<void>) | null;
    closeExportDialog: (() => void) | null;
    setExportName: ((value: string) => void) | null;
    setExportIncludeContinentInfo: ((checked: boolean) => void) | null;
    submitExportDialog: (() => void | Promise<void>) | null;
    openImportChunk: (() => void | Promise<void>) | null;
    closeImportDialog: (() => void) | null;
    confirmImportDialog: (() => void | Promise<void>) | null;
    closeFlipDialog: (() => void) | null;
    setFlipMode: ((mode: WorldEditorFlipMode) => void) | null;
    submitFlipDialog: (() => void | Promise<void>) | null;
    closeRotateDialog: (() => void) | null;
    setRotateMode: ((mode: WorldEditorRotateMode) => void) | null;
    submitRotateDialog: (() => void | Promise<void>) | null;
};

type WorldEditorState = {
    coordText: string;
    zoomText: string;
    statusText: string;
    layers: WorldEditorLayers;
    popup: WorldEditorPopupState;
    loader: WorldEditorLoaderState;
    createDialog: WorldEditorCreateDialogState;
    exportDialog: WorldEditorExportDialogState;
    importDialog: WorldEditorImportDialogState;
    flipDialog: WorldEditorFlipDialogState;
    rotateDialog: WorldEditorRotateDialogState;
    actions: WorldEditorActions;
    setUiState: (
        next: Partial<
            Pick<
                WorldEditorState,
                | 'coordText'
                | 'zoomText'
                | 'statusText'
                | 'layers'
                | 'popup'
                | 'loader'
                | 'createDialog'
                | 'exportDialog'
                | 'importDialog'
                | 'flipDialog'
                | 'rotateDialog'
            >
        >,
    ) => void;
    setActions: (actions: Partial<WorldEditorActions>) => void;
    reset: () => void;
};

const defaultLayers = (): WorldEditorLayers => ({
    mfo: true,
    m: false,
    o2: false,
    memory: false,
    boundary: true,
});

const defaultPopup = (): WorldEditorPopupState => ({
    open: false,
    x: 0,
    y: 0,
});

const defaultLoader = (): WorldEditorLoaderState => ({
    visible: false,
    text: 'Working...',
});

const defaultExportDialog = (): WorldEditorExportDialogState => ({
    open: false,
    selection: null,
    name: '',
    includeContinentInfo: true,
    busy: false,
    status: '',
});

const defaultCreateDialog = (): WorldEditorCreateDialogState => ({
    open: false,
    width: 0,
    height: 0,
    textureId: '1',
    waterType: 'none',
    waterLevel: '0',
    heightValue: '0',
    hmMin: '0',
    hmMax: '500',
    expectedWidth: 0,
    expectedHeight: 0,
    hmInfo: '',
    hmInfoTone: 'muted',
    hasHeightmap: false,
});

const defaultActions = (): WorldEditorActions => ({
    close: null,
    setLayer: null,
    dismissPopup: null,
    runPopupAction: null,
    closeCreateDialog: null,
    updateCreateField: null,
    setCreateWaterType: null,
    loadCreateHeightmapFile: null,
    submitCreateDialog: null,
    closeExportDialog: null,
    setExportName: null,
    setExportIncludeContinentInfo: null,
    submitExportDialog: null,
    openImportChunk: null,
    closeImportDialog: null,
    confirmImportDialog: null,
    closeFlipDialog: null,
    setFlipMode: null,
    submitFlipDialog: null,
    closeRotateDialog: null,
    setRotateMode: null,
    submitRotateDialog: null,
});

const defaultImportDialog = (): WorldEditorImportDialogState => ({
    open: false,
    chunkName: '',
    chunkWidth: 0,
    chunkHeight: 0,
    okCount: 0,
    conflictCount: 0,
    missingCount: 0,
    assets: [],
    busy: false,
});

const defaultFlipDialog = (): WorldEditorFlipDialogState => ({
    open: false,
    selection: null,
    mode: 'h',
    busy: false,
    status: '',
});

const defaultRotateDialog = (): WorldEditorRotateDialogState => ({
    open: false,
    selection: null,
    mode: 'cw',
    busy: false,
    status: '',
});

const defaultState = () => ({
    coordText: '',
    zoomText: '1.0x',
    statusText: '',
    layers: defaultLayers(),
    popup: defaultPopup(),
    loader: defaultLoader(),
    createDialog: defaultCreateDialog(),
    exportDialog: defaultExportDialog(),
    importDialog: defaultImportDialog(),
    flipDialog: defaultFlipDialog(),
    rotateDialog: defaultRotateDialog(),
    actions: defaultActions(),
});

export const useWorldEditorStore = create<WorldEditorState>((set) => ({
    ...defaultState(),
    setUiState: (next) => set(next),
    setActions: (actions) => set((state) => ({ actions: { ...state.actions, ...actions } })),
    reset: () => set(defaultState()),
}));
