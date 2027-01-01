// @ts-nocheck
/**
 * 2D minimap canvas showing the region layout from mapinfo.mfo.
 * Click on the minimap to navigate to a region.
 * Shows camera position and loaded regions in real-time.
 *
 * Supports overlay layers: MFO, .m, .o2 — toggled by checkboxes.
 * Loads actual minimap textures from Media/minimap/ (DDJ files).
 * Caches composite minimap image in IndexedDB for instant reload.
 * Modal supports zoom (scroll) and pan (drag).
 */
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';
import { createMinimapState } from '@/features/editor/map/runtime/minimap-defaults';
import { bindMinimapMethods } from '@/features/editor/map/runtime/minimap-methods';
import { bootMinimap } from '@/features/editor/map/runtime/minimap-boot';

export function createMinimap(panelCanvas, mapInfo, onRegionClick, onRequestScan): any {
    useMinimapStore.getState().reset();
    const minimap = createMinimapState(panelCanvas, mapInfo, onRegionClick, onRequestScan);
    bindMinimapMethods(minimap);
    bootMinimap(minimap, panelCanvas);
    return minimap;
}
