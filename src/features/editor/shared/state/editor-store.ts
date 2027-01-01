// @ts-nocheck
import { create } from 'zustand';

/**
 * Global editor state store.
 * Bridges imperative editor runtime code with React components.
 */
export const useEditorStore = create<any>((set, get) => ({
    sceneCtx: null,
    loader: null,
    canvas: null,

    activeWorkspace: 'map',
    editorMode: 'object',
    mapLoaded: false,
    rootDirName: null,

    cameraMode: 'fly',
    debugVisible: false,
    composerVisible: true,
    crosshairVisible: false,
    fpsCount: 0,

    userTier: 'free',
    isAuthenticated: false,

    editorActive: false,
    objectsHidden: false,
    waterHidden: false,
    statusText: '',
    dirtyRegionCount: 0,
    leaveGuardCheckers: {},

    navigate: null,
    toolAPIs: {},

    setNavigate: (fn) => set({ navigate: fn }),
    setSceneCtx: (ctx) => set({ sceneCtx: ctx }),
    setLoader: (loader) => set({ loader }),
    setCanvas: (canvas) => set({ canvas }),
    setActiveWorkspace: (ws) => set({ activeWorkspace: ws }),
    setEditorMode: (mode) => set({ editorMode: mode }),
    setMapLoaded: (loaded) => set({ mapLoaded: loaded }),
    setRootDirName: (name) => set({ rootDirName: name }),
    setCameraMode: (mode) => set({ cameraMode: mode }),
    setDebugVisible: (v) => set({ debugVisible: v }),
    setComposerVisible: (v) => set({ composerVisible: v }),
    setCrosshairVisible: (v) => set({ crosshairVisible: v }),
    setFps: (fps) => set({ fpsCount: fps }),
    setUserTier: (tier) => set({ userTier: tier }),
    setAuthenticated: (auth) => set({ isAuthenticated: auth }),
    setEditorActive: (v) => set({ editorActive: v }),
    setObjectsHidden: (v) => set({ objectsHidden: v }),
    setWaterHidden: (v) => set({ waterHidden: v }),
    setStatus: (text) => set({ statusText: text }),
    setDirtyRegionCount: (count) => set({ dirtyRegionCount: count }),
    registerLeaveGuard: (id, checker) =>
        set((state) => ({
            leaveGuardCheckers: { ...state.leaveGuardCheckers, [id]: checker },
        })),
    unregisterLeaveGuard: (id) =>
        set((state) => {
            if (!state.leaveGuardCheckers?.[id]) return state;
            const next = { ...state.leaveGuardCheckers };
            delete next[id];
            return { leaveGuardCheckers: next };
        }),
    registerToolAPI: (name, api) =>
        set((state) => ({
            toolAPIs: { ...state.toolAPIs, [name]: api },
        })),
    clearToolAPIs: () => set({ toolAPIs: {} }),
    getUnsavedChangeSummary: () => {
        const state = get();
        const messages = [];

        if (state.dirtyRegionCount > 0) {
            messages.push(
                state.dirtyRegionCount === 1
                    ? 'You have 1 unsaved map region.'
                    : `You have ${state.dirtyRegionCount} unsaved map regions.`,
            );
        }

        const spawnGuard = state.toolAPIs?.spawn?.getUnsavedState?.();
        if (spawnGuard?.dirty) {
            messages.push(spawnGuard.message || 'Spawn Editor has unsaved changes.');
        }

        const teleportGuard = state.toolAPIs?.teleport?.getUnsavedState?.();
        if (teleportGuard?.dirty) {
            messages.push(teleportGuard.message || 'Teleport Editor has unsaved changes.');
        }

        for (const checker of Object.values(state.leaveGuardCheckers || {})) {
            try {
                const result = checker?.();
                if (result?.dirty) {
                    messages.push(result.message || 'You have unsaved changes.');
                }
            } catch {
                // Ignore stale guard callbacks from disposed editors.
            }
        }

        return messages;
    },
    getUnsavedNavigationPrompt: () => {
        const messages = get().getUnsavedChangeSummary();
        if (!messages.length) return null;

        const summary =
            messages.length === 1
                ? messages[0]
                : `${messages[0]} (+${messages.length - 1} more unsaved change${messages.length > 2 ? 's' : ''})`;

        return `${summary}\n\nIf you leave without saving, you may lose your progress.\nTip: Save first.`;
    },
    resetSessionState: () =>
        set((state) => ({
            sceneCtx: null,
            canvas: null,
            activeWorkspace: state.activeWorkspace,
            editorMode: 'object',
            cameraMode: 'fly',
            debugVisible: false,
            composerVisible: true,
            crosshairVisible: false,
            fpsCount: 0,
            editorActive: false,
            objectsHidden: false,
            waterHidden: false,
            statusText: '',
            dirtyRegionCount: 0,
            leaveGuardCheckers: {},
            toolAPIs: {},
        })),

    canSave: () => get().userTier === 'pro',
    canRebuildNVM: () => get().userTier === 'pro',
    canEdit: () => get().userTier === 'pro',
}));
