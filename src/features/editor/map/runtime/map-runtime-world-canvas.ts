// @ts-nocheck
import { useWorldEditorStore } from '@/features/editor/map/state/world-editor-store';

function isTypingTarget(target) {
    return target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
}

export function bindWorldEditorCanvasInteractions(editor) {
    const canvas = editor._canvas;
    if (!canvas) return () => {};

    const onWheel = (event) => {
        event.preventDefault();
        const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
        const nextZoom = editor._clampZoom(editor._zoom * factor);
        if (nextZoom === editor._zoom) return;

        const rect = canvas.getBoundingClientRect();
        const mouseX = (event.clientX - rect.left) * (canvas.width / rect.width);
        const mouseY = (event.clientY - rect.top) * (canvas.height / rect.height);
        editor._panX = mouseX - (mouseX - editor._panX) * (nextZoom / editor._zoom);
        editor._panY = mouseY - (mouseY - editor._panY) * (nextZoom / editor._zoom);
        editor._zoom = nextZoom;
        editor._updateZoom();
        editor._draw();
    };

    const onMouseDown = (event) => {
        if (event.button === 2 || event.button === 1 || (event.button === 0 && editor._spaceHeld)) {
            editor._dragging = true;
            editor._dragStart = {
                x: event.clientX,
                y: event.clientY,
                px: editor._panX,
                py: editor._panY,
            };
            editor._updateCursor();
            event.preventDefault();
            return;
        }

        if (event.button !== 0) return;

        editor._dismissPopup();

        if (editor._pasteMode) {
            editor._commitPaste(event);
            return;
        }

        const { rx, ry } = editor._canvasToRegion(event);
        editor._selecting = true;
        editor._selectStart = { rx, ry };
        editor._selection = { x1: rx, y1: ry, x2: rx, y2: ry };
        editor._draw();
    };

    const onMouseMove = (event) => {
        const region = editor._canvasToRegion(event);
        const inBounds = region.rx >= 0 && region.rx <= 255 && region.ry >= 0 && region.ry <= 127;
        editor._setCoordText(inBounds ? `(${region.rx}, ${region.ry})` : '');

        if (editor._dragging && editor._dragStart) {
            const rect = canvas.getBoundingClientRect();
            editor._panX = editor._dragStart.px + (event.clientX - editor._dragStart.x) * (canvas.width / rect.width);
            editor._panY = editor._dragStart.py + (event.clientY - editor._dragStart.y) * (canvas.height / rect.height);
            editor._draw();
            return;
        }

        if (editor._selecting && editor._selectStart) {
            const { rx, ry } = region;
            editor._selection = {
                x1: Math.min(editor._selectStart.rx, rx),
                y1: Math.min(editor._selectStart.ry, ry),
                x2: Math.max(editor._selectStart.rx, rx),
                y2: Math.max(editor._selectStart.ry, ry),
            };
            editor._draw();
            return;
        }

        if (editor._pasteMode && editor._clipboard) {
            editor._pasteGhost = region;
            editor._draw();
        }
    };

    const onMouseUp = (event) => {
        if (editor._dragging) {
            editor._dragging = false;
            editor._dragStart = null;
            editor._updateCursor();
            return;
        }

        if (editor._selecting) {
            editor._selecting = false;
            editor._selectStart = null;
            if (editor._selection) {
                const { x1, y1, x2, y2 } = editor._selection;
                const width = x2 - x1 + 1;
                const height = y2 - y1 + 1;
                editor._setStatus(`Selected ${width}x${height} (${width * height})`);
                editor._showPopup(event);
            }
        }
    };

    const onContextMenu = (event) => event.preventDefault();

    const onKeyDown = (event) => {
        if (isTypingTarget(event.target)) return;

        if (event.code === 'Space') {
            event.preventDefault();
            event.stopPropagation();
            if (!editor._spaceHeld) {
                editor._spaceHeld = true;
                editor._updateCursor();
            }
            return;
        }

        if (event.key !== 'Escape') return;

        const { popup, createDialog } = useWorldEditorStore.getState();
        if (popup.open) {
            editor._dismissPopup();
        } else if (createDialog.open) {
            editor.closeCreateDialog();
        } else if (editor._pasteMode) {
            editor._pasteMode = false;
            editor._pasteGhost = null;
            editor._pendingChunk = null;
            editor._updateCursor();
            editor._setStatus('');
            editor._draw();
        } else {
            editor.close();
        }
    };

    const onKeyUp = (event) => {
        if (event.code !== 'Space') return;
        event.preventDefault();
        event.stopPropagation();
        editor._spaceHeld = false;
        if (editor._dragging) {
            editor._dragging = false;
            editor._dragStart = null;
        }
        editor._updateCursor();
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
        canvas.removeEventListener('wheel', onWheel);
        canvas.removeEventListener('mousedown', onMouseDown);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        canvas.removeEventListener('contextmenu', onContextMenu);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
    };
}
