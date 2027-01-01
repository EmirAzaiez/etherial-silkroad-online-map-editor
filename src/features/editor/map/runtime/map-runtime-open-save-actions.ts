// @ts-nocheck
import { createMapRuntimeOpenMapAction } from '@/features/editor/map/runtime/map-runtime-open-map-action';
import { createMapRuntimeSaveMapAction } from '@/features/editor/map/runtime/map-runtime-save-map-action';

export function createMapRuntimeOpenSaveActions({
    loader,
    scene,
    loadingOverlay,
    store,
    setStatus,
    showMapInfo,
    waitForMinimapPanelCanvas,
    loadWalkCharacter,
    getCameraMode,
    applyCameraMode,
    setEditorMode,
    debugGridController,
    onStartupModalCancelChange,
    getMinimap,
    setMinimapInstance,
    teleportToRegion,
    onSaved,
}) {
    const openMapAction = createMapRuntimeOpenMapAction({
        loader,
        scene,
        loadingOverlay,
        store,
        setStatus,
        showMapInfo,
        waitForMinimapPanelCanvas,
        loadWalkCharacter,
        getCameraMode,
        applyCameraMode,
        setEditorMode,
        debugGridController,
        onStartupModalCancelChange,
        getMinimap,
        setMinimapInstance,
        teleportToRegion,
    });

    const saveActions = createMapRuntimeSaveMapAction({
        loader,
        loadingOverlay,
        setStatus,
        onSaved,
    });

    return {
        openMapAction,
        saveMapAction: saveActions.saveMapAction,
        saveMapAsAction: saveActions.saveMapAsAction,
        regenerateAllNVMs: saveActions.regenerateAllNVMs,
    };
}
