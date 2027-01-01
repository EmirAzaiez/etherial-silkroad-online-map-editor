// @ts-nocheck
import {
    bindPaintEditorCanvas,
    mountPaintEditorCanvas,
} from '@/features/editor/map/runtime/map-runtime-paint-editor-shell';
import { applyRefRegionEditorPaint } from '@/features/editor/map/runtime/refregion-editor-paint';
import {
    closeRefRegionEditor,
    registerRefRegionEditorUiActions,
} from '@/features/editor/map/runtime/refregion-editor-shell';
import {
    addRefRegionEditorContinent,
    buildRefRegionEditorContinentsView,
    buildRefRegionEditorCurrentEntries,
    cycleRefRegionEditorContinentColor,
    deleteRefRegionEditorContinent,
    disableRefRegionEditorRegion,
    enableRefRegionEditorRegion,
    exportRefRegionEditorContinentSQL,
    getRefRegionEditorStatusLabel,
    initRefRegionEditorMfo,
    loadExistingRefRegionEditorData,
    loadRefRegionEditorBindAssocServerSeed,
    loadRefRegionEditorMinimapTextures,
    nextRefRegionEditorColor,
    renameRefRegionEditorContinent,
    saveRefRegionEditorToFile,
    selectRefRegionEditorContinent,
    selectRefRegionEditorRegion,
    setRefRegionEditorContinentAssocServer,
    setRefRegionEditorCoordText,
    setRefRegionEditorMode,
    setRefRegionEditorZoomText,
    syncRefRegionEditorUiState,
    updateRefRegionEditorRegionField,
    updateRefRegionEditorStatus,
} from '@/features/editor/map/runtime/refregion-editor-state';
import {
    computeRefRegionEditorCentroids,
    drawRefRegionEditor,
    fitRefRegionEditorToView,
    getRefRegionEditorCursor,
    refRegionEditorCanvasToRegion,
    refRegionEditorRegionToPixelX,
    refRegionEditorRegionToPixelY,
} from '@/features/editor/map/runtime/refregion-editor-view';

export function bindRefRegionEditorMethods(editor: any): void {
    Object.assign(editor, {
        _initMFO() {
            initRefRegionEditorMfo(editor);
        },

        async _loadMinimapTextures() {
            await loadRefRegionEditorMinimapTextures(editor);
        },

        _loadExistingData() {
            loadExistingRefRegionEditorData(editor);
        },

        _nextColor() {
            return nextRefRegionEditorColor(editor);
        },

        _regionToPixelX(rx) {
            return refRegionEditorRegionToPixelX(editor, rx);
        },

        _regionToPixelY(rz) {
            return refRegionEditorRegionToPixelY(editor, rz);
        },

        _canvasToRegion(event) {
            return refRegionEditorCanvasToRegion(editor, event);
        },

        _buildUI() {
            mountPaintEditorCanvas(editor, 'RefRegionEditor');
        },

        _registerUiActions() {
            registerRefRegionEditorUiActions(editor);
        },

        _setCoordText(text) {
            setRefRegionEditorCoordText(editor, text);
        },

        _setZoomText() {
            setRefRegionEditorZoomText(editor);
        },

        _buildContinentsView() {
            return buildRefRegionEditorContinentsView(editor);
        },

        _statusLabel() {
            return getRefRegionEditorStatusLabel(editor);
        },

        _syncUiState() {
            syncRefRegionEditorUiState(editor);
        },

        selectContinent(name) {
            selectRefRegionEditorContinent(editor, name);
        },

        cycleContinentColor(name) {
            cycleRefRegionEditorContinentColor(editor, name);
        },

        deleteContinent(name) {
            deleteRefRegionEditorContinent(editor, name);
        },

        renameContinent(currentName, newName) {
            renameRefRegionEditorContinent(editor, currentName, newName);
        },

        setContinentAssocServer(name, assocServer) {
            setRefRegionEditorContinentAssocServer(editor, name, assocServer);
        },

        async _seedBindAssocServer() {
            await loadRefRegionEditorBindAssocServerSeed(editor);
        },

        setMode(mode) {
            setRefRegionEditorMode(editor, mode);
        },

        selectRegion(wRegionID) {
            selectRefRegionEditorRegion(editor, wRegionID);
        },

        updateRegionField(wRegionID, field, value) {
            updateRefRegionEditorRegionField(editor, wRegionID, field, value);
        },

        disableRegion(wRegionID) {
            disableRefRegionEditorRegion(editor, wRegionID);
        },

        enableRegion(wRegionID) {
            enableRefRegionEditorRegion(editor, wRegionID);
        },

        _bindEvents() {
            bindPaintEditorCanvas(editor, {
                canPaintPrimary: () => editor._mode === 'region' || Boolean(editor._selected),
                getCoordLabel: ({ x, z }) => {
                    const id = (z << 8) | x;
                    const continent = editor._assignments.get(id);
                    return `(${x}, ${z})${continent ? ' — ' + continent : ''}`;
                },
            });
        },

        _getCursor() {
            return getRefRegionEditorCursor(editor);
        },

        _doPaint(x, z) {
            applyRefRegionEditorPaint(editor, x, z);
        },

        _fitToView() {
            fitRefRegionEditorToView(editor);
        },

        _draw() {
            drawRefRegionEditor(editor);
        },

        _computeCentroids() {
            return computeRefRegionEditorCentroids(editor);
        },

        _updateStatus() {
            updateRefRegionEditorStatus(editor);
        },

        _addContinent() {
            addRefRegionEditorContinent(editor);
        },

        _buildCurrentEntries() {
            return buildRefRegionEditorCurrentEntries(editor);
        },

        async _saveToFile() {
            await saveRefRegionEditorToFile(editor);
        },

        async _exportContinentSQL(name: string) {
            await exportRefRegionEditorContinentSQL(editor, name);
        },

        close() {
            closeRefRegionEditor(editor);
        },
    });
}
