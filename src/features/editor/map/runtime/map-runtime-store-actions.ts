// @ts-nocheck
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';

export function registerMapRuntimeStoreActions({
    mapRuntimeActions,
    switchWorkspace,
    applyCameraMode,
    setEditorMode,
    debugGridController,
    envLighting,
    undoAction,
    redoAction,
}) {
    useMapRuntimeStore.getState().registerRuntimeActions({
        openMap: () => mapRuntimeActions.openMapAction(),
        saveMap: () => mapRuntimeActions.saveMapAction(),
        saveMapAs: () => mapRuntimeActions.saveMapAsAction?.(),
        regenerateAllNVMs: () => mapRuntimeActions.regenerateAllNVMs(),
        switchWorkspace,
        setCameraMode: applyCameraMode,
        setEditorMode,
        toggleRuntimeMode: (mode) => debugGridController?.setActiveMode(mode),
        setTimeOfDay: (time) => envLighting.setEnvTime(time),
        openWorldMap: () => mapRuntimeActions.openWorldMapAction(),
        closeWorldMap: () => mapRuntimeActions.closeWorldMap(),
        setMinimapLayer: (layer, checked) => mapRuntimeActions.setMinimapLayer(layer, checked),
        setSceneLayer: (layer, visible) => mapRuntimeActions.setSceneLayer(layer, visible),
        openWorldEditor: () => mapRuntimeActions.openWorldEditorAction(),
        openRefRegionEditor: () => mapRuntimeActions.openRefRegionEditorAction(),
        openRegionSoundEditor: () => mapRuntimeActions.openRegionSoundEditorAction(),
        openMusicEditor: () => mapRuntimeActions.openMusicEditorAction(),
        openResourceEditor: () => mapRuntimeActions.openResourceEditorAction(),
        undo: undoAction,
        redo: redoAction,
    });
}
