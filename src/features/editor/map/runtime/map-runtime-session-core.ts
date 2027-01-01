// @ts-nocheck
import { createMapRuntimeSessionControllerBundle } from '@/features/editor/map/runtime/map-runtime-session-controller-bundle';
import { createMapRuntimeSessionPublicApi } from '@/features/editor/map/runtime/map-runtime-session-public-api';

export function createMapRuntimeSessionCore({
    environment,
    closeEditorOverlays,
    unloadAllTerrain,
    setStatus,
    showMapInfo,
    getLoadRadius,
    setNavPosition,
    onMinimapChange,
    onStartupModalCancelChange,
}) {
    const { debugGridController, runtimeBindings, switchWorkspace, toolManager, workspaceController } =
        createMapRuntimeSessionControllerBundle({
            environment,
            closeEditorOverlays,
            unloadAllTerrain,
            setStatus,
            showMapInfo,
            getLoadRadius,
            setNavPosition,
            onMinimapChange,
            onStartupModalCancelChange,
        });

    environment.setDebugGridController(debugGridController);

    return createMapRuntimeSessionPublicApi({
        environment,
        debugGridController,
        toolManager,
        switchWorkspace,
        workspaceController,
        runtimeBindings,
    });
}
