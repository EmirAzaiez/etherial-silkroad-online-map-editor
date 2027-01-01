// @ts-nocheck
import { initializeMinimapPanel, loadMinimapInitialState } from '@/features/editor/map/runtime/minimap-shell';

export function bootMinimap(minimap: any, panelCanvas: any): void {
    initializeMinimapPanel(minimap, panelCanvas);
    loadMinimapInitialState(minimap);
}
