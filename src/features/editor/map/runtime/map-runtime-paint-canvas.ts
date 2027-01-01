// @ts-nocheck
function isTypingTarget(target) {
    return target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
}

export function bindPaintMapCanvasInteractions({ editor, getCoordLabel, canPaintPrimary }) {
    const canvas = editor._canvas;
    if (!canvas) return () => {};

    const onMouseDown = (event) => {
        if (isTypingTarget(event.target)) return;

        if (event.button === 2 || editor._spaceHeld) {
            if (editor._spaceHeld) {
                editor._dragging = true;
                editor._dragStart = {
                    x: event.clientX,
                    y: event.clientY,
                    px: editor._panX,
                    py: editor._panY,
                };
                canvas.style.cursor = 'grabbing';
            } else {
                editor._painting = true;
                editor._paintAction = 'erase';
                const { x, z } = editor._canvasToRegion(event);
                editor._doPaint(x, z);
            }
            return;
        }

        if (event.button !== 0) return;

        if (editor._eraseMode) {
            editor._painting = true;
            editor._paintAction = 'erase';
        } else if (canPaintPrimary()) {
            editor._painting = true;
            editor._paintAction = 'paint';
        }

        if (editor._painting) {
            const { x, z } = editor._canvasToRegion(event);
            editor._doPaint(x, z);
        }
    };

    const onMouseMove = (event) => {
        const { x, z } = editor._canvasToRegion(event);
        editor._setCoordText(getCoordLabel({ x, z }));

        if (editor._dragging && editor._dragStart) {
            const rect = canvas.getBoundingClientRect();
            editor._panX = editor._dragStart.px + (event.clientX - editor._dragStart.x) * (canvas.width / rect.width);
            editor._panY = editor._dragStart.py + (event.clientY - editor._dragStart.y) * (canvas.height / rect.height);
            editor._draw();
            return;
        }

        if (editor._painting) {
            editor._doPaint(x, z);
        }
    };

    const onMouseUp = () => {
        if (editor._dragging) {
            editor._dragging = false;
            editor._dragStart = null;
            canvas.style.cursor = editor._getCursor();
        }
        editor._painting = false;
        editor._gestureLocked = null;
        editor._gestureOverwriteAnswer = null;
    };

    const onWheel = (event) => {
        event.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mouseX = (event.clientX - rect.left) * (canvas.width / rect.width);
        const mouseY = (event.clientY - rect.top) * (canvas.height / rect.height);
        const oldZoom = editor._zoom;
        const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
        editor._zoom = Math.max(editor._minZoom, Math.min(30, editor._zoom * factor));
        editor._panX = mouseX - (mouseX - editor._panX) * (editor._zoom / oldZoom);
        editor._panY = mouseY - (mouseY - editor._panY) * (editor._zoom / oldZoom);
        editor._setZoomText();
        editor._draw();
    };

    const onContextMenu = (event) => event.preventDefault();

    const onKeyDown = (event) => {
        if (isTypingTarget(event.target)) return;
        if (event.code === 'Space') {
            event.preventDefault();
            event.stopPropagation();
            if (!editor._spaceHeld) {
                editor._spaceHeld = true;
                canvas.style.cursor = 'grab';
            }
            return;
        }
        if (event.key === 'Escape') editor.close();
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
        canvas.style.cursor = editor._getCursor();
    };

    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
        canvas.removeEventListener('mousedown', onMouseDown);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        canvas.removeEventListener('wheel', onWheel);
        canvas.removeEventListener('contextmenu', onContextMenu);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
    };
}
