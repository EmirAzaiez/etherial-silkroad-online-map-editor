// @ts-nocheck
import { bindWorldEditorCanvasInteractions } from '@/features/editor/map/runtime/map-runtime-world-canvas';
import {
    loadWorldEditorHeightmapFile,
    submitWorldEditorCreateDialog,
} from '@/features/editor/map/runtime/world-editor-create-actions';
import { generateWorldEditorMinimap } from '@/features/editor/map/runtime/world-editor-minimap-generation';
import {
    closeWorldEditorExportDialog,
    commitWorldEditorPaste,
    copyWorldEditorSelection,
    deleteWorldEditorSelection,
    enterWorldEditorPaste,
    openWorldEditorExportDialog,
    runWorldEditorPopupAction,
    setWorldEditorExportIncludeContinentInfo,
    setWorldEditorExportName,
    setWorldEditorMfo,
    submitWorldEditorExportDialog,
} from '@/features/editor/map/runtime/world-editor-region-actions';
import {
    closeWorldEditorImportDialog,
    confirmWorldEditorImportDialog,
    openWorldEditorImportChunk,
} from '@/features/editor/map/runtime/world-editor-import-actions';
import {
    closeWorldEditorFlipDialog,
    closeWorldEditorRotateDialog,
    openWorldEditorFlipDialog,
    openWorldEditorRotateDialog,
    setWorldEditorFlipMode,
    setWorldEditorRotateMode,
    submitWorldEditorFlipDialog,
    submitWorldEditorRotateDialog,
} from '@/features/editor/map/runtime/world-editor-transform-actions';
import { drawWorldEditor } from '@/features/editor/map/runtime/world-editor-draw';
import {
    closeWorldEditorCreateDialog,
    dismissWorldEditorPopup,
    getWorldEditorExportDialogState,
    getWorldEditorFlipDialogState,
    getWorldEditorRotateDialogState,
    hideWorldEditorLoader,
    patchWorldEditorExportDialogState,
    patchWorldEditorFlipDialogState,
    patchWorldEditorRotateDialogState,
    setWorldEditorCoordText,
    setWorldEditorCreateWaterType,
    setWorldEditorExportDialogState,
    setWorldEditorFlipDialogState,
    setWorldEditorLayer,
    setWorldEditorRotateDialogState,
    setWorldEditorStatus,
    showWorldEditorCreateDialog,
    showWorldEditorLoader,
    showWorldEditorPopup,
    syncWorldEditorUiState,
    updateWorldEditorCreateField,
    updateWorldEditorLoader,
} from '@/features/editor/map/runtime/world-editor-state';
import {
    centerWorldEditorMap,
    clampWorldEditorZoom,
    fitWorldEditorToView,
    updateWorldEditorCursor,
    updateWorldEditorZoom,
    worldEditorCanvasToRegion,
    worldEditorRegionToPixelX,
    worldEditorRegionToPixelY,
} from '@/features/editor/map/runtime/world-editor-view';
import {
    closeWorldEditor,
    mountWorldEditorCanvas,
    registerWorldEditorUiActions,
} from '@/features/editor/map/runtime/world-editor-shell';

export function bindWorldEditorMethods(editor: any): void {
    Object.assign(editor, {
        _regionToPixelX(rx) {
            return worldEditorRegionToPixelX(editor, rx);
        },

        _regionToPixelY(ry) {
            return worldEditorRegionToPixelY(editor, ry);
        },

        _canvasToRegion(event) {
            return worldEditorCanvasToRegion(editor, event);
        },

        _buildUI() {
            mountWorldEditorCanvas(editor);
        },

        _showLoader(text) {
            showWorldEditorLoader(editor, text);
        },

        _updateLoader(text) {
            updateWorldEditorLoader(editor, text);
        },

        _hideLoader() {
            hideWorldEditorLoader();
        },

        _registerUiActions() {
            registerWorldEditorUiActions(editor);
        },

        _setCoordText(text) {
            setWorldEditorCoordText(editor, text);
        },

        _syncUiState(extra = {}) {
            syncWorldEditorUiState(editor, extra);
        },

        _fitToView() {
            fitWorldEditorToView(editor);
        },

        _centerMap() {
            centerWorldEditorMap(editor);
        },

        _clampZoom(zoom) {
            return clampWorldEditorZoom(editor, zoom);
        },

        _updateZoom() {
            updateWorldEditorZoom(editor);
        },

        _setStatus(text) {
            setWorldEditorStatus(editor, text);
        },

        _updateCursor() {
            updateWorldEditorCursor(editor);
        },

        setLayer(key, checked) {
            setWorldEditorLayer(editor, key, checked);
        },

        _showPopup(mouseEvent) {
            editor._dismissPopup();
            showWorldEditorPopup(mouseEvent);
        },

        _dismissPopup() {
            dismissWorldEditorPopup();
        },

        runPopupAction(action) {
            return runWorldEditorPopupAction(editor, action);
        },

        _showCreateDialog() {
            showWorldEditorCreateDialog(editor);
        },

        closeCreateDialog() {
            closeWorldEditorCreateDialog(editor);
        },

        updateCreateField(field, value) {
            updateWorldEditorCreateField(field, value);
        },

        setCreateWaterType(value) {
            setWorldEditorCreateWaterType(value);
        },

        async loadCreateHeightmapFile(file) {
            return loadWorldEditorHeightmapFile(editor, file);
        },

        async submitCreateDialog() {
            return submitWorldEditorCreateDialog(editor);
        },

        _setExportDialogState(next) {
            setWorldEditorExportDialogState(next);
        },

        _patchExportDialogState(patch) {
            patchWorldEditorExportDialogState(patch);
        },

        _getExportDialogState() {
            return getWorldEditorExportDialogState();
        },

        _openExportDialog() {
            openWorldEditorExportDialog(editor);
        },

        closeExportDialog() {
            closeWorldEditorExportDialog(editor);
        },

        setExportName(value) {
            setWorldEditorExportName(editor, value);
        },

        setExportIncludeContinentInfo(checked) {
            setWorldEditorExportIncludeContinentInfo(editor, checked);
        },

        async submitExportDialog() {
            return submitWorldEditorExportDialog(editor);
        },

        async openImportChunk() {
            return openWorldEditorImportChunk(editor);
        },

        closeImportDialog() {
            closeWorldEditorImportDialog(editor);
        },

        confirmImportDialog() {
            return confirmWorldEditorImportDialog(editor);
        },

        _setFlipDialogState(next) {
            setWorldEditorFlipDialogState(next);
        },

        _patchFlipDialogState(patch) {
            patchWorldEditorFlipDialogState(patch);
        },

        _getFlipDialogState() {
            return getWorldEditorFlipDialogState();
        },

        _openFlipDialog() {
            return openWorldEditorFlipDialog(editor);
        },

        closeFlipDialog() {
            closeWorldEditorFlipDialog(editor);
        },

        setFlipMode(mode) {
            setWorldEditorFlipMode(editor, mode);
        },

        async submitFlipDialog() {
            return submitWorldEditorFlipDialog(editor);
        },

        _setRotateDialogState(next) {
            setWorldEditorRotateDialogState(next);
        },

        _patchRotateDialogState(patch) {
            patchWorldEditorRotateDialogState(patch);
        },

        _getRotateDialogState() {
            return getWorldEditorRotateDialogState();
        },

        _openRotateDialog() {
            return openWorldEditorRotateDialog(editor);
        },

        closeRotateDialog() {
            closeWorldEditorRotateDialog(editor);
        },

        setRotateMode(mode) {
            setWorldEditorRotateMode(editor, mode);
        },

        async submitRotateDialog() {
            return submitWorldEditorRotateDialog(editor);
        },

        _bindEvents() {
            editor._cleanupCanvasInteractions = bindWorldEditorCanvasInteractions(editor);
        },

        _setMFO(active) {
            return setWorldEditorMfo(editor, active);
        },

        _copy() {
            return copyWorldEditorSelection(editor);
        },

        _enterPaste() {
            return enterWorldEditorPaste(editor);
        },

        async _commitPaste(event) {
            return commitWorldEditorPaste(editor, event);
        },

        async _delete() {
            return deleteWorldEditorSelection(editor);
        },

        async _generateMinimap() {
            return generateWorldEditorMinimap(editor);
        },

        _draw() {
            return drawWorldEditor(editor);
        },

        close() {
            closeWorldEditor(editor);
        },
    });
}
