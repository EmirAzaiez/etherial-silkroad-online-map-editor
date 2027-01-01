// @ts-nocheck
import { useWorldEditorStore } from '@/features/editor/map/state/world-editor-store';

export function mountWorldEditorCanvas(editor) {
    const modal = editor._externalRoot;
    if (!modal) throw new Error('WorldEditor requires a React-owned mount element.');
    const canvas = editor._externalCanvas;
    if (!canvas) throw new Error('WorldEditor requires a React-owned canvas element.');

    editor._modal = modal;
    editor._canvas = canvas;

    const rect = editor._canvas.parentElement.getBoundingClientRect();
    editor._canvas.width = rect.width;
    editor._canvas.height = rect.height;
    editor._ctx = editor._canvas.getContext('2d');
    editor._updateCursor();
}

export function subscribeWorldEditorToMinimap(editor) {
    const minimap = editor._minimap;
    if (!minimap?._compositeListeners) return;

    const listener = (image) => {
        editor.compositeImage = image;
        if (image) editor._hideLoader();
        editor._draw?.();
    };
    minimap._compositeListeners.add(listener);
    editor._compositeListener = listener;

    if (!minimap._compositeImage && (minimap._texturesLoading || !minimap._texturesLoaded)) {
        editor._showLoader('Loading minimap textures...');
    }
}

export function unsubscribeWorldEditorFromMinimap(editor) {
    const minimap = editor._minimap;
    if (minimap?._compositeListeners && editor._compositeListener) {
        minimap._compositeListeners.delete(editor._compositeListener);
    }
    editor._compositeListener = null;
}

export function registerWorldEditorUiActions(editor) {
    useWorldEditorStore.getState().setActions({
        close: () => editor.close(),
        setLayer: (key, checked) => editor.setLayer(key, checked),
        dismissPopup: () => editor._dismissPopup(),
        runPopupAction: (action) => editor.runPopupAction(action),
        closeCreateDialog: () => editor.closeCreateDialog(),
        updateCreateField: (field, value) => editor.updateCreateField(field, value),
        setCreateWaterType: (value) => editor.setCreateWaterType(value),
        loadCreateHeightmapFile: (file) => editor.loadCreateHeightmapFile(file),
        submitCreateDialog: () => editor.submitCreateDialog(),
        closeExportDialog: () => editor.closeExportDialog(),
        setExportName: (value) => editor.setExportName(value),
        setExportIncludeContinentInfo: (checked) => editor.setExportIncludeContinentInfo(checked),
        submitExportDialog: () => editor.submitExportDialog(),
        openImportChunk: () => editor.openImportChunk(),
        closeImportDialog: () => editor.closeImportDialog(),
        confirmImportDialog: () => editor.confirmImportDialog(),
        closeFlipDialog: () => editor.closeFlipDialog(),
        setFlipMode: (mode) => editor.setFlipMode(mode),
        submitFlipDialog: () => editor.submitFlipDialog(),
        closeRotateDialog: () => editor.closeRotateDialog(),
        setRotateMode: (mode) => editor.setRotateMode(mode),
        submitRotateDialog: () => editor.submitRotateDialog(),
    });
}

export function closeWorldEditor(editor) {
    if (!editor._modal) return;
    const modal = editor._modal;

    editor._dismissPopup();
    editor.closeCreateDialog();
    editor._cleanupCanvasInteractions?.();
    editor._cleanupCanvasInteractions = null;
    unsubscribeWorldEditorFromMinimap(editor);
    editor._modal = null;
    editor._canvas = null;
    editor._ctx = null;
    useWorldEditorStore.getState().reset();

    if (editor._ownsRoot) modal.remove();
    if (editor.onClose) editor.onClose();
}
