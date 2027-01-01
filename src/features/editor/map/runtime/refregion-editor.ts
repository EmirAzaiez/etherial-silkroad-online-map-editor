// @ts-nocheck
/**
 * RefRegion Editor — fullscreen 2D visual editor for refregion.txt.
 * Map canvas (left) to paint regions by continent group.
 * Sidebar (right) with continent list, color swatches, properties panel.
 * Generates all entry fields (including LinkedRegion) automatically.
 */

import { useRefRegionEditorStore } from '@/features/editor/map/state/ref-region-editor-store';
import { createRefRegionEditorState } from '@/features/editor/map/runtime/refregion-editor-defaults';
import { bindRefRegionEditorMethods } from '@/features/editor/map/runtime/refregion-editor-methods';
import { bootRefRegionEditor } from '@/features/editor/map/runtime/refregion-editor-boot';

export function createRefRegionEditor(loader, onClose, options = {}): any {
    useRefRegionEditorStore.getState().reset();
    const editor = createRefRegionEditorState(loader, onClose, options);
    bindRefRegionEditorMethods(editor);
    bootRefRegionEditor(editor);
    return editor;
}
