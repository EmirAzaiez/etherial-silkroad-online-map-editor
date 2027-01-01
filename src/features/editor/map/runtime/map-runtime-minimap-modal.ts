import { useMinimapStore } from '@/features/editor/map/state/minimap-store';

export function bindMinimapModalInteractions(minimap, modalCanvas) {
    const container = modalCanvas.parentElement;
    if (!container) return () => {};

    minimap._modalCanvas = modalCanvas;
    minimap._modal = modalCanvas.parentElement?.parentElement || null;

    const rect = container.getBoundingClientRect();
    modalCanvas.width = rect.width;
    modalCanvas.height = rect.height;
    minimap._modalCtx = modalCanvas.getContext('2d');

    const scale = minimap._modalScale;
    const fitZoomX = rect.width / (minimap.rangeX * scale);
    const fitZoomY = rect.height / (minimap.rangeY * scale);
    minimap._modalZoom = Math.min(fitZoomX, fitZoomY);
    minimap._modalPanX = (rect.width - minimap.rangeX * scale * minimap._modalZoom) / 2;
    minimap._modalPanY = (rect.height - minimap.rangeY * scale * minimap._modalZoom) / 2;
    modalCanvas.style.cursor = 'grab';
    minimap._updateZoomLabel();

    const onModalWheel = (event) => {
        event.preventDefault();
        const canvasRect = modalCanvas.getBoundingClientRect();
        const zoomFactor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
        const newZoom = Math.max(0.2, Math.min(20, minimap._modalZoom * zoomFactor));
        const mx = (event.clientX - canvasRect.left) * (modalCanvas.width / canvasRect.width);
        const my = (event.clientY - canvasRect.top) * (modalCanvas.height / canvasRect.height);

        minimap._modalPanX = mx - (mx - minimap._modalPanX) * (newZoom / minimap._modalZoom);
        minimap._modalPanY = my - (my - minimap._modalPanY) * (newZoom / minimap._modalZoom);
        minimap._modalZoom = newZoom;
        minimap._updateZoomLabel();
        minimap.draw();
    };

    const onModalMouseDown = (event) => {
        minimap._modalDragging = true;
        minimap._modalDragDist = 0;
        minimap._modalDragStart = {
            x: event.clientX,
            y: event.clientY,
            panX: minimap._modalPanX,
            panY: minimap._modalPanY,
        };
        modalCanvas.style.cursor = 'grabbing';
    };

    const onModalDrag = (event) => {
        if (!minimap._modalDragging || !minimap._modalDragStart) return;
        const canvasRect = modalCanvas.getBoundingClientRect();
        const scaleX = modalCanvas.width / canvasRect.width;
        const scaleY = modalCanvas.height / canvasRect.height;
        minimap._modalPanX = minimap._modalDragStart.panX + (event.clientX - minimap._modalDragStart.x) * scaleX;
        minimap._modalPanY = minimap._modalDragStart.panY + (event.clientY - minimap._modalDragStart.y) * scaleY;
        minimap._modalDragDist += Math.abs(event.movementX) + Math.abs(event.movementY);
        minimap.draw();
    };

    const onModalDragEnd = () => {
        if (!minimap._modalDragging) return;
        minimap._modalDragging = false;
        minimap._modalDragStart = null;
        modalCanvas.style.cursor = 'grab';
    };

    const onModalClick = (event) => {
        if (minimap._modalDragDist > 4) return;
        const { rx, ry } = minimap._canvasToRegion(modalCanvas, event);
        minimap.onRegionClick(rx, ry);
    };

    const onModalTooltipMove = (event) => {
        if (!minimap._modalDragging) minimap._showTooltip(modalCanvas, event);
    };

    const onModalTooltipLeave = () => {
        useMinimapStore.getState().hideTooltip();
    };

    modalCanvas.addEventListener('wheel', onModalWheel, { passive: false });
    modalCanvas.addEventListener('mousedown', onModalMouseDown);
    window.addEventListener('mousemove', onModalDrag);
    window.addEventListener('mouseup', onModalDragEnd);
    modalCanvas.addEventListener('click', onModalClick);
    modalCanvas.addEventListener('mousemove', onModalTooltipMove);
    modalCanvas.addEventListener('mouseleave', onModalTooltipLeave);

    minimap.draw();

    return () => {
        window.removeEventListener('mousemove', onModalDrag);
        window.removeEventListener('mouseup', onModalDragEnd);
        modalCanvas.removeEventListener('wheel', onModalWheel);
        modalCanvas.removeEventListener('mousedown', onModalMouseDown);
        modalCanvas.removeEventListener('click', onModalClick);
        modalCanvas.removeEventListener('mousemove', onModalTooltipMove);
        modalCanvas.removeEventListener('mouseleave', onModalTooltipLeave);
        modalCanvas.style.cursor = 'grab';
    };
}
