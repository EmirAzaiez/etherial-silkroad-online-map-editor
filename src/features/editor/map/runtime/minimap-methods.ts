// @ts-nocheck
import {
    destroyMinimapRuntime,
    loadMinimapInitialState,
    setMinimapRootDirPath,
} from '@/features/editor/map/runtime/minimap-shell';
import {
    attachMinimapModalCanvas,
    closeMinimapModal,
    detachMinimapModalCanvas,
    getMinimapDirPath,
    openMinimapModal,
    refreshMinimapTiles,
    setMinimapFileData,
    setMinimapLayer,
    triggerMinimapScan,
    updateMinimapZoomLabel,
    waitForMinimapModalCanvas,
} from '@/features/editor/map/runtime/minimap-state';
import {
    clampMinimapPanelPan,
    drawMinimap,
    drawMinimapToContext,
    minimapCanvasToRegion,
    minimapRegionToPixelX,
    minimapRegionToPixelY,
    setMinimapCameraRegion,
    setMinimapLoadedRegions,
    showMinimapTooltip,
} from '@/features/editor/map/runtime/minimap-view';

export function bindMinimapMethods(minimap: any): void {
    Object.assign(minimap, {
        setRootDirPath(rootDirPath) {
            return setMinimapRootDirPath(minimap, rootDirPath);
        },

        _clampPanelPan() {
            clampMinimapPanelPan(minimap);
        },

        _canvasToRegion(canvas, event) {
            return minimapCanvasToRegion(minimap, canvas, event);
        },

        _regionToPixelX(regionX, scale) {
            return minimapRegionToPixelX(minimap, regionX, scale);
        },

        _regionToPixelY(regionY, scale) {
            return minimapRegionToPixelY(minimap, regionY, scale);
        },

        _showTooltip(canvas, event) {
            showMinimapTooltip(minimap, canvas, event);
        },

        setLayer(layer, checked) {
            setMinimapLayer(minimap, layer, checked);
        },

        async _triggerScan() {
            await triggerMinimapScan(minimap);
        },

        setFileData(fileData) {
            setMinimapFileData(minimap, fileData);
        },

        async _loadCompositeFromCache() {
            await loadMinimapInitialState(minimap);
        },

        async _saveCompositeToCache(canvas) {
            const { saveMinimapCompositeToCache } = await import('@/features/editor/map/runtime/minimap-state');
            await saveMinimapCompositeToCache(minimap, canvas);
        },

        _getMinimapDirPath() {
            return getMinimapDirPath(minimap);
        },

        async _loadAllMinimapTextures() {
            const { loadAllMinimapTextures } = await import('@/features/editor/map/runtime/minimap-state');
            await loadAllMinimapTextures(minimap);
        },

        async refreshTiles(tiles) {
            await refreshMinimapTiles(minimap, tiles);
        },

        _drawToContext(ctx, scale, panX = 0, panY = 0, zoom = 1) {
            drawMinimapToContext(minimap, ctx, scale, panX, panY, zoom);
        },

        draw() {
            drawMinimap(minimap);
            if (minimap._compositeImage !== minimap._lastNotifiedComposite) {
                minimap._lastNotifiedComposite = minimap._compositeImage;
                if (minimap._compositeListeners?.size) {
                    for (const listener of minimap._compositeListeners) {
                        try {
                            listener(minimap._compositeImage);
                        } catch (err) {
                            console.warn('[Minimap] composite listener failed:', err);
                        }
                    }
                }
            }
        },

        setCameraRegion(x, y) {
            setMinimapCameraRegion(minimap, x, y);
        },

        setLoadedRegions(keys) {
            setMinimapLoadedRegions(minimap, keys);
        },

        async openModal() {
            await openMinimapModal(minimap);
        },

        _updateZoomLabel() {
            updateMinimapZoomLabel(minimap);
        },

        closeModal() {
            closeMinimapModal(minimap);
        },

        _detachModalCanvas() {
            detachMinimapModalCanvas(minimap);
        },

        async _waitForModalCanvas(token) {
            return waitForMinimapModalCanvas(minimap, token);
        },

        _attachModalCanvas(modalCanvas) {
            attachMinimapModalCanvas(minimap, modalCanvas);
        },

        destroy() {
            destroyMinimapRuntime(minimap);
        },
    });
}
