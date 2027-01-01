// @ts-nocheck
import { createMapRuntimeKeyHandlers } from '@/features/editor/map/runtime/map-runtime-key-handlers';
import { installMapRuntimeRenderLoop } from '@/features/editor/map/runtime/map-runtime-render-loop';
import { registerMapRuntimeStoreActions } from '@/features/editor/map/runtime/map-runtime-store-actions';
import { createMapRuntimeUndoBindings } from '@/features/editor/map/runtime/map-runtime-undo-bindings';

export function installMapRuntimeBindings({
    undoManager,
    setStatus,
    envLighting,
    debugGridController,
    mapRuntimeActions,
    switchWorkspace,
    applyCameraMode,
    setEditorMode,
    toolManager,
    sceneCtx,
    getTerrainMeshes,
    loader,
    isDebugGridEnabled,
    updateDebugGrid,
    raycast,
    applyEnvironment,
    compass,
    camera,
    scene,
    renderer,
    updateSkybox,
    animateSkybox,
    updateParticles,
    updateUVAnimations,
}) {
    const undoBindings = createMapRuntimeUndoBindings({
        undoManager,
        setStatus,
    });
    undoBindings.installUndoStateSync();

    registerMapRuntimeStoreActions({
        mapRuntimeActions,
        switchWorkspace,
        applyCameraMode,
        setEditorMode,
        debugGridController,
        envLighting,
        undoAction: undoBindings.undoAction,
        redoAction: undoBindings.redoAction,
    });

    const keyHandlers = createMapRuntimeKeyHandlers({
        toolManager,
    });

    installMapRuntimeRenderLoop({
        toolManager,
        sceneCtx,
        getTerrainMeshes,
        loader,
        isDebugGridEnabled,
        setStatus,
        updateDebugGrid,
        raycast,
        applyEnvironment,
        compass,
        camera,
        scene,
        renderer,
        updateSkybox,
        animateSkybox,
        updateParticles,
        updateUVAnimations,
        mapRuntimeActions,
    });

    return {
        handleGlobalKeyDown: keyHandlers.handleGlobalKeyDown,
        handleGlobalKeyUp: keyHandlers.handleGlobalKeyUp,
    };
}
