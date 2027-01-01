// @ts-nocheck
import { subscribeWorldEditorToMinimap } from '@/features/editor/map/runtime/world-editor-shell';

export function bootWorldEditor(editor: any): void {
    editor._buildUI();
    editor._registerUiActions();
    editor._bindEvents();
    editor._fitToView();
    subscribeWorldEditorToMinimap(editor);
    editor._draw();
    editor._syncUiState();
}
