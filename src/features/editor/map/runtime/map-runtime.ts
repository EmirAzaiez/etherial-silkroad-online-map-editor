// @ts-nocheck
// CSS imported at app level (Next.js)
import {
    closeMapRuntimeOverlays,
    getMapRuntimeLoadRadius,
    setMapRuntimeNavPosition,
    setMapRuntimeStatus,
} from '@/features/editor/map/runtime/map-runtime-shell';
import { initMapRuntimeSession } from '@/features/editor/map/runtime/map-runtime-session';
import { unloadMapRuntimeTerrain } from '@/features/editor/map/runtime/map-runtime-unload';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useProjectStore } from '@/features/project/state/project-store';

function setStatus(text) {
    setMapRuntimeStatus(text);
}

function getLoadRadius() {
    return getMapRuntimeLoadRadius();
}

function setNavPosition(x, y) {
    setMapRuntimeNavPosition(x, y);
}

/**
 * Mount a map runtime session on React-owned elements.
 */
export function mountMapRuntimeSession({ containerEl, viewportCanvasEl, compassCanvasEl }) {
    if (!containerEl || !viewportCanvasEl || !compassCanvasEl) {
        throw new Error('Map runtime mount requires container, viewport canvas, and compass canvas.');
    }

    let mounted = true;
    let cancelStartupModal = null;
    let activeMinimap = null;

    function closeEditorOverlays() {
        closeMapRuntimeOverlays({
            cancelStartupModal,
            activeMinimap,
        });
        cancelStartupModal = null;
    }

    function unloadAllTerrain() {
        const loader = useProjectStore.getState().loader || useEditorStore.getState().loader;
        unloadMapRuntimeTerrain(loader);
    }

    const session = initMapRuntimeSession({
        getContainer: () => containerEl,
        getViewportCanvas: () => viewportCanvasEl,
        getCompassCanvas: () => compassCanvasEl,
        existingLoader: useProjectStore.getState().loader || useEditorStore.getState().loader,
        closeEditorOverlays,
        unloadAllTerrain,
        setStatus,
        showMapInfo: () => {},
        getLoadRadius,
        setNavPosition,
        onMinimapChange: (nextMinimap) => {
            activeMinimap = nextMinimap;
        },
        onStartupModalCancelChange: (cancel) => {
            cancelStartupModal = cancel;
        },
    });

    return {
        ...session,
        unmount() {
            if (!mounted) return;
            mounted = false;
            closeEditorOverlays();
            useEditorStore.getState().setDebugVisible(false);
            useEditorStore.getState().setEditorActive(false);
            useMapRuntimeStore.getState().resetSessionState();
            unloadAllTerrain();
            session.resetWorkspace?.();
            session.dispose?.();
            activeMinimap = null;
            cancelStartupModal = null;
        },
    };
}
