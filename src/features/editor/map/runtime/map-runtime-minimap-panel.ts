import { useMinimapStore } from '@/features/editor/map/state/minimap-store';

export function bindMinimapPanelInteractions(minimap) {
    const canvas = minimap.canvas;
    if (!canvas) return () => {};

    canvas.style.cursor = 'grab';

    const onPanelClick = (event) => {
        if (minimap._panelDragMoved) return;
        const { rx, ry } = minimap._canvasToRegion(canvas, event);
        minimap.onRegionClick(rx, ry);
    };

    const onPanelMouseDown = (event) => {
        if (event.button !== 0 && event.button !== 1 && event.button !== 2) return;
        event.preventDefault();
        minimap._panelDragging = true;
        minimap._panelDragMoved = false;
        minimap._panelDragStart = {
            x: event.clientX,
            y: event.clientY,
            panX: minimap._panelPanX,
            panY: minimap._panelPanY,
        };
        canvas.style.cursor = 'grabbing';
    };

    const onPanelMouseMove = (event) => {
        if (!minimap._panelDragging || !minimap._panelDragStart) return;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const dx = (event.clientX - minimap._panelDragStart.x) * scaleX;
        const dy = (event.clientY - minimap._panelDragStart.y) * scaleY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) minimap._panelDragMoved = true;
        minimap._panelPanX = minimap._panelDragStart.panX + dx;
        minimap._panelPanY = minimap._panelDragStart.panY + dy;
        minimap.draw();
    };

    const onPanelMouseUp = () => {
        if (!minimap._panelDragging) return;
        minimap._panelDragging = false;
        minimap._panelDragStart = null;
        canvas.style.cursor = 'grab';
    };

    const onPanelContextMenu = (event) => {
        event.preventDefault();
    };

    const onPanelWheel = (event) => {
        event.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const mx = (event.clientX - rect.left) * scaleX;
        const my = (event.clientY - rect.top) * scaleY;
        const zoomFactor = event.deltaY < 0 ? 1.2 : 1 / 1.2;
        const newZoom = Math.max(1, Math.min(15, minimap._panelZoom * zoomFactor));

        minimap._panelPanX = mx - (mx - minimap._panelPanX) * (newZoom / minimap._panelZoom);
        minimap._panelPanY = my - (my - minimap._panelPanY) * (newZoom / minimap._panelZoom);
        minimap._panelZoom = newZoom;
        minimap._clampPanelPan();
        minimap.draw();
    };

    const onPanelDoubleClick = () => {
        minimap._panelZoom = 1;
        minimap._panelPanX = 0;
        minimap._panelPanY = 0;
        minimap.draw();
    };

    const onPanelTooltipMove = (event) => {
        minimap._showTooltip(canvas, event);
    };

    const onPanelTooltipLeave = () => {
        useMinimapStore.getState().hideTooltip();
    };

    canvas.addEventListener('click', onPanelClick);
    canvas.addEventListener('mousedown', onPanelMouseDown);
    window.addEventListener('mousemove', onPanelMouseMove);
    window.addEventListener('mouseup', onPanelMouseUp);
    canvas.addEventListener('contextmenu', onPanelContextMenu);
    canvas.addEventListener('wheel', onPanelWheel, { passive: false });
    canvas.addEventListener('dblclick', onPanelDoubleClick);
    canvas.addEventListener('mousemove', onPanelTooltipMove);
    canvas.addEventListener('mouseleave', onPanelTooltipLeave);

    return () => {
        canvas.removeEventListener('click', onPanelClick);
        canvas.removeEventListener('mousedown', onPanelMouseDown);
        window.removeEventListener('mousemove', onPanelMouseMove);
        window.removeEventListener('mouseup', onPanelMouseUp);
        canvas.removeEventListener('contextmenu', onPanelContextMenu);
        canvas.removeEventListener('wheel', onPanelWheel);
        canvas.removeEventListener('dblclick', onPanelDoubleClick);
        canvas.removeEventListener('mousemove', onPanelTooltipMove);
        canvas.removeEventListener('mouseleave', onPanelTooltipLeave);
        canvas.style.cursor = 'grab';
    };
}
