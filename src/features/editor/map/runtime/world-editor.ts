// @ts-nocheck
/**
 * World Editor — fullscreen 2D modal for large-scale region operations.
 * Region Editor: select, copy/paste, delete regions, enable/disable MFO.
 * Layer overlays: MFO, .m files, .o2 files.
 * Shows map boundary outline (MapWidth x MapHeight from MFO header).
 * Space+drag to pan, scroll to zoom (clamped to map boundary).
 */

import { useWorldEditorStore } from '@/features/editor/map/state/world-editor-store';
import { createWorldEditorState } from '@/features/editor/map/runtime/world-editor-defaults';
import { bindWorldEditorMethods } from '@/features/editor/map/runtime/world-editor-methods';
import { bootWorldEditor } from '@/features/editor/map/runtime/world-editor-boot';

export function createWorldEditor(
    loader,
    mapInfo,
    compositeImage,
    fileData,
    onClose,
    memoryData,
    renderer,
    onMinimapRefresh,
    options = {},
): any {
    useWorldEditorStore.getState().reset();
    const editor = createWorldEditorState(
        loader,
        mapInfo,
        compositeImage,
        fileData,
        onClose,
        memoryData,
        renderer,
        onMinimapRefresh,
        options,
    );
    bindWorldEditorMethods(editor);
    bootWorldEditor(editor);
    return editor;
}
