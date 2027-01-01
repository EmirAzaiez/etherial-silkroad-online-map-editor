// @ts-nocheck
import { create } from 'zustand';
import { DEFAULT_REGION_LOAD_RADIUS } from '@/shared/game/engine/constants';

const DEFAULT_RUNTIME_MODES = {
    editor: false,
    debug: false,
    navmesh: false,
};

const DEFAULT_RUNTIME_ACTIONS = {
    openMap: null,
    saveMap: null,
    saveMapAs: null,
    importHeightmap: null,
    switchWorkspace: null,
    setCameraMode: null,
    setEditorMode: null,
    toggleRuntimeMode: null,
    setTimeOfDay: null,
    openWorldMap: null,
    closeWorldMap: null,
    setMinimapLayer: null,
    setSceneLayer: null,
    openWorldEditor: null,
    openRefRegionEditor: null,
    openRegionSoundEditor: null,
    openMusicEditor: null,
    openResourceEditor: null,
    undo: null,
    redo: null,
};

export const useMapRuntimeStore = create<any>((set) => ({
    navX: 167,
    navY: 97,
    loadRadius: DEFAULT_REGION_LOAD_RADIUS,
    timeOfDay: 0.5,
    loadingOverlayVisible: false,
    loadingOverlayText: 'Loading terrain...',

    runtimeModes: { ...DEFAULT_RUNTIME_MODES },
    runtimeActions: { ...DEFAULT_RUNTIME_ACTIONS },
    debugInfo: {
        regionID: '—',
        regionXY: '—',
        regionX: null,
        regionY: null,
        mapPath: '—',
        nvm: '—',
        localPos: '—',
        continent: '—',
        area: '—',
        climate: '—',
        battlefield: '—',
        zone: '—',
        music: '—',
        envProfile: '—',
        dayBGM: '—',
        nightBGM: '—',
    },

    canUndo: false,
    canRedo: false,
    undoCount: 0,
    redoCount: 0,

    setNavPosition: (x, y) => set({ navX: x, navY: y }),
    setLoadRadius: (loadRadius) => set({ loadRadius }),
    setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
    showLoadingOverlay: (text) =>
        set((state) => ({
            loadingOverlayVisible: true,
            loadingOverlayText: text ?? state.loadingOverlayText,
        })),
    setLoadingOverlayText: (loadingOverlayText) => set({ loadingOverlayText }),
    hideLoadingOverlay: () => set({ loadingOverlayVisible: false }),
    setRuntimeMode: (mode, active) =>
        set((state) => ({
            runtimeModes: { ...state.runtimeModes, [mode]: active },
        })),
    resetRuntimeModes: () => set({ runtimeModes: { ...DEFAULT_RUNTIME_MODES } }),
    registerRuntimeActions: (actions) =>
        set((state) => ({
            runtimeActions: { ...state.runtimeActions, ...actions },
        })),
    clearRuntimeActions: () => set({ runtimeActions: { ...DEFAULT_RUNTIME_ACTIONS } }),
    setDebugInfo: (debugInfo) =>
        set((state) => ({
            debugInfo: { ...state.debugInfo, ...debugInfo },
        })),
    setUndoState: (undoState) =>
        set((state) => ({
            canUndo: undoState.canUndo ?? state.canUndo,
            canRedo: undoState.canRedo ?? state.canRedo,
            undoCount: undoState.undoCount ?? state.undoCount,
            redoCount: undoState.redoCount ?? state.redoCount,
        })),
    resetSessionState: () =>
        set({
            navX: 167,
            navY: 97,
            loadRadius: DEFAULT_REGION_LOAD_RADIUS,
            timeOfDay: 0.5,
            loadingOverlayVisible: false,
            loadingOverlayText: 'Loading terrain...',
            runtimeModes: { ...DEFAULT_RUNTIME_MODES },
            debugInfo: {
                regionID: '—',
                regionXY: '—',
                regionX: null,
                regionY: null,
                mapPath: '—',
                nvm: '—',
                localPos: '—',
                continent: '—',
                area: '—',
                climate: '—',
                battlefield: '—',
                zone: '—',
                music: '—',
                envProfile: '—',
                dayBGM: '—',
                nightBGM: '—',
            },
            canUndo: false,
            canRedo: false,
            undoCount: 0,
            redoCount: 0,
        }),
}));
