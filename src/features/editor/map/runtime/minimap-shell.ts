// @ts-nocheck
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';
import { bindMinimapPanelInteractions } from '@/features/editor/map/runtime/map-runtime-minimap-panel';
import {
    closeMinimapModal,
    loadMinimapCompositeFromCache,
    loadAllMinimapTextures,
} from '@/features/editor/map/runtime/minimap-state';

export function initializeMinimapPanel(minimap, panelCanvas) {
    if (!panelCanvas) throw new Error('Minimap requires a React-owned panel canvas.');

    minimap.canvas = panelCanvas;
    minimap.scale = 4;
    minimap.canvas.width = minimap.rangeX * minimap.scale;
    minimap.canvas.height = minimap.rangeY * minimap.scale;
    minimap.ctx = minimap.canvas.getContext('2d');
    minimap._cleanupPanelInteractions = bindMinimapPanelInteractions(minimap);
}

export async function loadMinimapInitialState(minimap) {
    minimap.draw();
}

export async function setMinimapRootDirPath(minimap, rootDirPath) {
    minimap._rootDirPath = rootDirPath;
    minimap._minimapDirPath = null;
    if (minimap._compositeImage?.close) {
        minimap._compositeImage.close();
    }
    minimap._compositeImage = null;
    minimap._lastNotifiedComposite = null;
    minimap._texturesLoaded = false;
    minimap._texturesLoading = false;
    const loadedFromCache = await loadMinimapCompositeFromCache(minimap);
    if (!loadedFromCache) {
        await loadAllMinimapTextures(minimap);
    } else {
        minimap.draw();
    }
}

export function destroyMinimapRuntime(minimap) {
    closeMinimapModal(minimap);
    minimap._cleanupPanelInteractions?.();
    minimap._cleanupPanelInteractions = null;
    if (minimap._compositeImage?.close) {
        minimap._compositeImage.close();
    }
    minimap._compositeImage = null;
    useMinimapStore.getState().hideTooltip();
}
