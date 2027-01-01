// @ts-nocheck
import { createMapRuntimeAutoLoadController } from '@/features/editor/map/runtime/map-runtime-autoload';
import { createMapRuntimeAuxEditorActions } from '@/features/editor/map/runtime/map-runtime-aux-editor-actions';
import { createMapRuntimeNavigation } from '@/features/editor/map/runtime/map-runtime-navigation';
import { createMapRuntimeOpenSaveActions } from '@/features/editor/map/runtime/map-runtime-open-save-actions';
import { createMapRuntimeRegionRefresh } from '@/features/editor/map/runtime/map-runtime-region-refresh';

export function createMapRuntimeMapActions({
    loader,
    scene,
    camera,
    renderer,
    sceneCtx,
    loadingOverlay,
    store,
    setStatus,
    setObjectsHidden,
    setWaterHidden,
    showMapInfo,
    waitForMinimapPanelCanvas,
    loadWalkCharacter,
    getLoadRadius,
    setNavPosition,
    getCameraMode,
    applyCameraMode,
    setEditorMode,
    getEditorMode,
    navmeshTool,
    envTool,
    spawnTool,
    teleportTool,
    isDebugGridEnabled,
    updateDebugGrid,
    debugGridController,
    updateDebugPanel,
    onMinimapChange,
    onStartupModalCancelChange,
}) {
    let minimap = null;

    function setMinimapInstance(nextMinimap) {
        minimap = nextMinimap;
        onMinimapChange?.(nextMinimap);
    }

    function getMinimap() {
        return minimap;
    }

    function openWorldMapAction() {
        minimap?.openModal();
    }

    function closeWorldMap() {
        minimap?.closeModal();
    }

    function setMinimapLayer(layer, checked) {
        minimap?.setLayer(layer, checked);
    }

    function setSceneLayer(layer, visible) {
        const hidden = !visible;
        if (layer === 'objects') setObjectsHidden?.(hidden);
        else if (layer === 'water') setWaterHidden?.(hidden);
    }

    const regionRefresh = createMapRuntimeRegionRefresh({
        loader,
        getMinimap,
        getEditorMode,
        envTool,
        spawnTool,
        teleportTool,
        isDebugGridEnabled,
        updateDebugGrid,
        navmeshTool,
    });

    const navigation = createMapRuntimeNavigation({
        loader,
        camera,
        sceneCtx,
        loadingOverlay,
        setStatus,
        getLoadRadius,
        setNavPosition,
        getMinimap,
        refreshLoadedRegionState: regionRefresh.refreshLoadedRegionState,
    });

    const autoLoadController = createMapRuntimeAutoLoadController({
        loader,
        setStatus,
        getLoadRadius,
        cameraToRegion: navigation.cameraToRegion,
        refreshLoadedRegionState: regionRefresh.refreshLoadedRegionState,
        syncMinimapCameraRegion: navigation.syncMinimapCameraRegion,
        updateDebugPanel,
    });

    const auxEditorActions = createMapRuntimeAuxEditorActions({
        loader,
        renderer,
        store,
        getMinimap,
    });
    const openSaveActions = createMapRuntimeOpenSaveActions({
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
        // A save regenerates the edited regions' navmesh and reloads it.
        onSaved: regionRefresh.refreshNavmeshOverlays,
        teleportToRegion: async (x, y) => {
            autoLoadController.resetTrackedRegion();
            await navigation.teleportToRegion(x, y);
            autoLoadController.enableAutoLoad();
        },
    });

    return {
        cameraToRegion: navigation.cameraToRegion,
        closeWorldMap,
        openMapAction: openSaveActions.openMapAction,
        openMusicEditorAction: auxEditorActions.openMusicEditorAction,
        openRefRegionEditorAction: auxEditorActions.openRefRegionEditorAction,
        openRegionSoundEditorAction: auxEditorActions.openRegionSoundEditorAction,
        openResourceEditorAction: auxEditorActions.openResourceEditorAction,
        openWorldEditorAction: auxEditorActions.openWorldEditorAction,
        openWorldMapAction,
        resetAutoLoad: autoLoadController.resetAutoLoad,
        saveMapAction: openSaveActions.saveMapAction,
        saveMapAsAction: openSaveActions.saveMapAsAction,
        regenerateAllNVMs: openSaveActions.regenerateAllNVMs,
        setMinimapLayer,
        setSceneLayer,
        teleportToRegion: navigation.teleportToRegion,
        tick: autoLoadController.tick,
        updateMinimapKeys: regionRefresh.updateMinimapKeys,
    };
}
