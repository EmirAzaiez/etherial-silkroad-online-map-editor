// @ts-nocheck
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';
import { bindMinimapModalInteractions } from '@/features/editor/map/runtime/map-runtime-minimap-modal';

export async function openMinimapModal(minimap) {
    if (minimap._modalCanvas) return;

    minimap._modalOpenToken += 1;
    const token = minimap._modalOpenToken;
    minimap._modalZoom = 1;
    minimap._modalPanX = 0;
    minimap._modalPanY = 0;
    minimap._modalDragDist = 0;
    useMinimapStore.getState().setModalOpen(true);
    useMinimapStore.getState().setModalZoomLabel('1.0x');

    const modalCanvas = await waitForMinimapModalCanvas(minimap, token);
    if (!modalCanvas || token !== minimap._modalOpenToken) return;
    attachMinimapModalCanvas(minimap, modalCanvas);
}

export function updateMinimapZoomLabel(minimap) {
    useMinimapStore.getState().setModalZoomLabel(`${minimap._modalZoom.toFixed(1)}x`);
}

export function closeMinimapModal(minimap) {
    minimap._modalOpenToken += 1;
    detachMinimapModalCanvas(minimap);
    useMinimapStore.getState().setModalCanvas(null);
    useMinimapStore.getState().setModalOpen(false);
    useMinimapStore.getState().setModalZoomLabel('1.0x');
    useMinimapStore.getState().hideTooltip();
}

export function detachMinimapModalCanvas(minimap) {
    minimap._cleanupModalInteractions?.();
    minimap._cleanupModalInteractions = null;
    minimap._modalDragging = false;
    minimap._modalDragStart = null;
    minimap._modal = null;
    minimap._modalCanvas = null;
    minimap._modalCtx = null;
}

export async function waitForMinimapModalCanvas(minimap, token) {
    for (let i = 0; i < 40; i += 1) {
        if (token !== minimap._modalOpenToken) return null;
        const modalCanvas = useMinimapStore.getState().modalCanvas;
        if (modalCanvas) return modalCanvas;
        await new Promise((resolve) => setTimeout(resolve, 16));
    }
    return null;
}

export function attachMinimapModalCanvas(minimap, modalCanvas) {
    detachMinimapModalCanvas(minimap);
    minimap._cleanupModalInteractions = bindMinimapModalInteractions(minimap, modalCanvas);
}
