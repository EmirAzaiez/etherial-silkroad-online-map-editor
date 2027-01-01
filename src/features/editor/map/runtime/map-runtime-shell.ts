// @ts-nocheck
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useMapAuxEditorStore } from '@/features/editor/map/state/map-aux-editor-store';
import { useKeyTooltipStore } from '@/features/editor/map/state/key-tooltip-store';
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';
import { DEFAULT_REGION_LOAD_RADIUS } from '@/shared/game/engine/constants';

export function setMapRuntimeStatus(text) {
    useEditorStore.getState().setStatus(text);
}

export function getMapRuntimeLoadRadius() {
    return useMapRuntimeStore.getState().loadRadius ?? DEFAULT_REGION_LOAD_RADIUS;
}

export function setMapRuntimeNavPosition(x, y) {
    useMapRuntimeStore.getState().setNavPosition(x, y);
}

export function closeMapRuntimeOverlays({ cancelStartupModal, activeMinimap }) {
    if (cancelStartupModal) {
        cancelStartupModal();
    }
    if (activeMinimap) activeMinimap.closeModal();
    useKeyTooltipStore.getState().reset();
    useMinimapStore.getState().reset();
    useMapAuxEditorStore.getState().reset();
}
