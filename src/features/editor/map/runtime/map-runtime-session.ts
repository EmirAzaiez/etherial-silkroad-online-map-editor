// @ts-nocheck
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { createMapRuntimeSessionCore } from '@/features/editor/map/runtime/map-runtime-session-core';
import { createMapRuntimeSessionEnvironment } from '@/features/editor/map/runtime/map-runtime-session-environment';

export function initMapRuntimeSession({
    getContainer,
    getViewportCanvas,
    getCompassCanvas,
    existingLoader,
    closeEditorOverlays,
    unloadAllTerrain,
    setStatus,
    showMapInfo,
    getLoadRadius,
    setNavPosition,
    onMinimapChange,
    onStartupModalCancelChange,
}) {
    const store = useEditorStore.getState();
    const mapRuntimeStore = useMapRuntimeStore.getState();

    mapRuntimeStore.resetSessionState();
    mapRuntimeStore.clearRuntimeActions();

    const environment = createMapRuntimeSessionEnvironment({
        getContainer,
        getViewportCanvas,
        getCompassCanvas,
        existingLoader,
        store,
    });

    return createMapRuntimeSessionCore({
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
}
