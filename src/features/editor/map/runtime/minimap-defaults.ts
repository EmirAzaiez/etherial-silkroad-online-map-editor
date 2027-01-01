// @ts-nocheck
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';

export function createMinimapState(panelCanvas: any, mapInfo: any, onRegionClick: any, onRequestScan: any): any {
    return {
        mapInfo,
        onRegionClick,
        onRequestScan,
        cameraRegion: null,
        loadedRegions: null,

        fileData: { m: null, o2: null, nvm: null },
        _scanPending: false,
        layers: { ...useMinimapStore.getState().layers },

        _minimapDirPath: null,
        _rootDirPath: null,
        _loader: null,
        _compositeImage: null,
        _texturesLoaded: false,
        _texturesLoading: false,
        _compositeListeners: new Set(),
        _lastNotifiedComposite: null,

        minX: 0,
        maxX: 255,
        minY: 0,
        maxY: 127,
        rangeX: 256,
        rangeY: 128,

        canvas: null,
        scale: 3,
        ctx: null,

        _panelZoom: 1,
        _panelPanX: 0,
        _panelPanY: 0,
        _panelDragging: false,
        _panelDragStart: null,
        _panelDragMoved: false,
        _cleanupPanelInteractions: null,

        _modal: null,
        _modalCanvas: null,
        _modalScale: 8,
        _modalZoom: 1,
        _modalPanX: 0,
        _modalPanY: 0,
        _modalDragging: false,
        _modalDragStart: null,
        _modalCtx: null,
        _modalDragDist: 0,
        _modalOpenToken: 0,
        _cleanupModalInteractions: null,
    };
}
