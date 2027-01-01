// @ts-nocheck
import { useWorldEditorStore } from '@/features/editor/map/state/world-editor-store';

export function worldEditorRegionToPixelX(editor, rx) {
    return (rx - editor.minX) * editor._scale;
}

export function worldEditorRegionToPixelY(editor, ry) {
    return (editor.maxY - ry) * editor._scale;
}

export function worldEditorCanvasToRegion(editor, event) {
    const rect = editor._canvas.getBoundingClientRect();
    let px = (event.clientX - rect.left) * (editor._canvas.width / rect.width);
    let py = (event.clientY - rect.top) * (editor._canvas.height / rect.height);
    px = (px - editor._panX) / editor._zoom;
    py = (py - editor._panY) / editor._zoom;
    return {
        rx: Math.floor(px / editor._scale) + editor.minX,
        ry: editor.maxY - Math.floor(py / editor._scale),
    };
}

export function fitWorldEditorToView(editor) {
    const scale = editor._scale;
    const fitX = editor._canvas.width / (editor.rangeX * scale);
    const fitY = editor._canvas.height / (editor.rangeY * scale);
    editor._minZoom = Math.min(fitX, fitY);
    editor._zoom = editor._minZoom;
    centerWorldEditorMap(editor);
    updateWorldEditorZoom(editor);
}

export function centerWorldEditorMap(editor) {
    const scale = editor._scale;
    editor._panX = (editor._canvas.width - editor.rangeX * scale * editor._zoom) / 2;
    editor._panY = (editor._canvas.height - editor.rangeY * scale * editor._zoom) / 2;
}

export function clampWorldEditorZoom(editor, zoom) {
    return Math.max(editor._minZoom, Math.min(30, zoom));
}

export function updateWorldEditorZoom(editor) {
    useWorldEditorStore.getState().setUiState({ zoomText: `${editor._zoom.toFixed(1)}x` });
}

export function updateWorldEditorCursor(editor) {
    if (!editor._canvas) return;
    if (editor._spaceHeld) editor._canvas.style.cursor = editor._dragging ? 'grabbing' : 'grab';
    else if (editor._dragging) editor._canvas.style.cursor = 'grabbing';
    else if (editor._pasteMode) editor._canvas.style.cursor = 'copy';
    else editor._canvas.style.cursor = 'crosshair';
}
