// @ts-nocheck
import {
    bindPaintEditorCanvas,
    mountPaintEditorCanvas,
} from '@/features/editor/map/runtime/map-runtime-paint-editor-shell';
import { applyRegionSoundEditorPaint } from '@/features/editor/map/runtime/regionsound-editor-paint';
import {
    closeRegionSoundEditor,
    registerRegionSoundEditorUiActions,
} from '@/features/editor/map/runtime/regionsound-editor-shell';
import {
    buildRegionSoundEditorProfilesView,
    cycleRegionSoundEditorProfileColor,
    getRegionSoundEditorStatusLabel,
    initRegionSoundEditorMfo,
    loadExistingRegionSoundEditorData,
    loadRegionSoundEditorMinimapTextures,
    loadRegionSoundEditorProfiles,
    nextRegionSoundEditorColor,
    saveRegionSoundEditorToFile,
    scanRegionSoundEditorMusicFiles,
    selectRegionSoundEditorProfile,
    setRegionSoundEditorCoordText,
    setRegionSoundEditorZoomText,
    syncRegionSoundEditorUiState,
    toggleRegionSoundEditorEraser,
    updateRegionSoundEditorStatus,
} from '@/features/editor/map/runtime/regionsound-editor-state';
import {
    computeRegionSoundEditorCentroids,
    drawRegionSoundEditor,
    fitRegionSoundEditorToView,
    getRegionSoundEditorCursor,
    regionSoundEditorCanvasToRegion,
    regionSoundEditorRegionToPixelX,
    regionSoundEditorRegionToPixelY,
} from '@/features/editor/map/runtime/regionsound-editor-view';

export function bindRegionSoundEditorMethods(editor: any): void {
    Object.assign(editor, {
        _initMFO() {
            initRegionSoundEditorMfo(editor);
        },

        _loadProfiles() {
            loadRegionSoundEditorProfiles(editor);
        },

        _loadExistingData() {
            loadExistingRegionSoundEditorData(editor);
        },

        _nextColor() {
            return nextRegionSoundEditorColor(editor);
        },

        async _loadMinimapTextures() {
            await loadRegionSoundEditorMinimapTextures(editor);
        },

        async _scanMusicFiles() {
            await scanRegionSoundEditorMusicFiles(editor);
        },

        _regionToPixelX(rx) {
            return regionSoundEditorRegionToPixelX(editor, rx);
        },

        _regionToPixelY(rz) {
            return regionSoundEditorRegionToPixelY(editor, rz);
        },

        _canvasToRegion(event) {
            return regionSoundEditorCanvasToRegion(editor, event);
        },

        _buildUI() {
            mountPaintEditorCanvas(editor, 'RegionSoundEditor');
        },

        _registerUiActions() {
            registerRegionSoundEditorUiActions(editor);
        },

        _setCoordText(text) {
            setRegionSoundEditorCoordText(editor, text);
        },

        _setZoomText() {
            setRegionSoundEditorZoomText(editor);
        },

        _buildProfilesView() {
            return buildRegionSoundEditorProfilesView(editor);
        },

        _statusLabel() {
            return getRegionSoundEditorStatusLabel(editor);
        },

        _syncUiState() {
            syncRegionSoundEditorUiState(editor);
        },

        selectProfile(name) {
            selectRegionSoundEditorProfile(editor, name);
        },

        toggleEraser() {
            toggleRegionSoundEditorEraser(editor);
        },

        cycleProfileColor(name) {
            cycleRegionSoundEditorProfileColor(editor, name);
        },

        _bindEvents() {
            bindPaintEditorCanvas(editor, {
                canPaintPrimary: () => Boolean(editor._selected),
                getCoordLabel: ({ x, z }) => {
                    const id = (z << 8) | x;
                    const profile = editor._assignments.get(id);
                    return `(${x}, ${z})${profile ? ' — ' + profile : ''}`;
                },
            });
        },

        _getCursor() {
            return getRegionSoundEditorCursor(editor);
        },

        _doPaint(x, z) {
            applyRegionSoundEditorPaint(editor, x, z);
        },

        _fitToView() {
            fitRegionSoundEditorToView(editor);
        },

        _draw() {
            drawRegionSoundEditor(editor);
        },

        _computeCentroids() {
            return computeRegionSoundEditorCentroids(editor);
        },

        _updateStatus() {
            updateRegionSoundEditorStatus(editor);
        },

        async _saveToFile() {
            await saveRegionSoundEditorToFile(editor);
        },

        close() {
            closeRegionSoundEditor(editor);
        },
    });
}
