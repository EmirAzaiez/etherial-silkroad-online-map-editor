// @ts-nocheck
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';

export function createMapRuntimeLoadingOverlayBridge() {
    return {
        classList: {
            add: (name) => {
                if (name === 'hidden') {
                    useMapRuntimeStore.getState().hideLoadingOverlay();
                }
            },
            remove: (name) => {
                if (name === 'hidden') {
                    useMapRuntimeStore.getState().showLoadingOverlay();
                }
            },
        },
        get textContent() {
            return useMapRuntimeStore.getState().loadingOverlayText;
        },
        set textContent(value) {
            useMapRuntimeStore.getState().setLoadingOverlayText(String(value ?? ''));
        },
    };
}

export async function waitForMapRuntimeMinimapPanelCanvas() {
    for (let i = 0; i < 40; i++) {
        const panelCanvas = useMinimapStore.getState().panelCanvas;
        if (panelCanvas) return panelCanvas;
        await new Promise((resolve) => setTimeout(resolve, 16));
    }
    return null;
}
