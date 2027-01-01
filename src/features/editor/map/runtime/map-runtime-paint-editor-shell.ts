// @ts-nocheck
import { bindPaintMapCanvasInteractions } from '@/features/editor/map/runtime/map-runtime-paint-canvas';

export function mountPaintEditorCanvas(editor, label) {
    const modal = editor._externalRoot;
    if (!modal) throw new Error(`${label} requires a React-owned mount element.`);
    const canvas = editor._externalCanvas;
    if (!canvas) throw new Error(`${label} requires a React-owned canvas element.`);

    editor._modal = modal;
    editor._canvas = canvas;

    const wrap = editor._canvas.parentElement;
    editor._canvas.width = wrap.clientWidth;
    editor._canvas.height = wrap.clientHeight;
    editor._ctx = editor._canvas.getContext('2d');
}

export function bindPaintEditorCanvas(editor, options) {
    editor._cleanupPaintCanvas = bindPaintMapCanvasInteractions({
        editor,
        canPaintPrimary: options.canPaintPrimary,
        getCoordLabel: options.getCoordLabel,
    });
}

export function closePaintEditor(editor, { beforeReset, resetStore }) {
    if (!editor._modal) return;
    const modal = editor._modal;

    beforeReset?.();

    editor._cleanupPaintCanvas?.();
    editor._cleanupPaintCanvas = null;
    editor._modal = null;
    editor._canvas = null;
    editor._ctx = null;
    resetStore?.();

    if (editor._ownsRoot) modal.remove();
    if (editor.onClose) editor.onClose();
}
