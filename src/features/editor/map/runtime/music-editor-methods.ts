// @ts-nocheck
import {
    bindPaintEditorCanvas,
    mountPaintEditorCanvas,
} from '@/features/editor/map/runtime/map-runtime-paint-editor-shell';
import { applyMusicEditorPaint } from '@/features/editor/map/runtime/music-editor-paint';
import { closeMusicEditor, registerMusicEditorUiActions } from '@/features/editor/map/runtime/music-editor-shell';
import {
    buildMusicEditorZonesView,
    changeMusicEditorZoneMusic,
    closeMusicEditorModal,
    createMusicEditorZone,
    cycleMusicEditorZoneColor,
    defaultMusicEditorPeriods,
    deleteMusicEditorZone,
    getMusicEditorStatusLabel,
    getMusicEditorZoneMusic,
    initMusicEditorMfo,
    loadMusicEditorData,
    loadMusicEditorMinimapTextures,
    nextMusicEditorColor,
    openMusicEditorChangeMusicModal,
    openMusicEditorNewZoneModal,
    openMusicEditorUploadMusicModal,
    saveMusicEditorToFile,
    scanMusicEditorFiles,
    selectMusicEditorZone,
    setMusicEditorCoordText,
    setMusicEditorZoomText,
    syncMusicEditorUiState,
    toggleMusicEditorEraser,
    updateMusicEditorStatus,
    uploadMusicEditorFile,
} from '@/features/editor/map/runtime/music-editor-state';
import {
    computeMusicEditorCentroids,
    drawMusicEditor,
    fitMusicEditorToView,
    getMusicEditorCursor,
    musicEditorCanvasToRegion,
    musicEditorRegionToPixelX,
    musicEditorRegionToPixelY,
} from '@/features/editor/map/runtime/music-editor-view';

export function bindMusicEditorMethods(editor: any): void {
    Object.assign(editor, {
        _initMFO() {
            initMusicEditorMfo(editor);
        },

        _loadData() {
            loadMusicEditorData(editor);
        },

        _nextColor() {
            return nextMusicEditorColor(editor);
        },

        _getZoneMusic(zone) {
            return getMusicEditorZoneMusic(editor, zone);
        },

        async _loadMinimapTextures() {
            await loadMusicEditorMinimapTextures(editor);
        },

        async _scanMusicFiles() {
            await scanMusicEditorFiles(editor);
        },

        _regionToPixelX(rx) {
            return musicEditorRegionToPixelX(editor, rx);
        },

        _regionToPixelY(rz) {
            return musicEditorRegionToPixelY(editor, rz);
        },

        _canvasToRegion(event) {
            return musicEditorCanvasToRegion(editor, event);
        },

        _buildUI() {
            mountPaintEditorCanvas(editor, 'MusicEditor');
        },

        _registerUiActions() {
            registerMusicEditorUiActions(editor);
        },

        _defaultPeriods() {
            return defaultMusicEditorPeriods();
        },

        _setCoordText(text) {
            setMusicEditorCoordText(editor, text);
        },

        _setZoomText() {
            setMusicEditorZoomText(editor);
        },

        _buildZonesView() {
            return buildMusicEditorZonesView(editor);
        },

        _statusLabel() {
            return getMusicEditorStatusLabel(editor);
        },

        _syncUiState(extra = {}) {
            syncMusicEditorUiState(editor, extra);
        },

        selectZone(zoneIndex) {
            selectMusicEditorZone(editor, zoneIndex);
        },

        toggleEraser() {
            toggleMusicEditorEraser(editor);
        },

        cycleZoneColor(zoneIndex) {
            cycleMusicEditorZoneColor(editor, zoneIndex);
        },

        openNewZoneModal() {
            openMusicEditorNewZoneModal();
        },

        openChangeMusicModal(zoneIndex) {
            openMusicEditorChangeMusicModal(editor, zoneIndex);
        },

        openUploadMusicModal() {
            openMusicEditorUploadMusicModal();
        },

        closeModal() {
            closeMusicEditorModal();
        },

        createZone(payload) {
            createMusicEditorZone(editor, payload);
        },

        changeZoneMusic(zoneIndex, newMusic) {
            changeMusicEditorZoneMusic(editor, zoneIndex, newMusic);
        },

        async uploadMusicFile(fileName, data) {
            await uploadMusicEditorFile(editor, fileName, data);
        },

        deleteZone(idx) {
            deleteMusicEditorZone(editor, idx);
        },

        _bindEvents() {
            bindPaintEditorCanvas(editor, {
                canPaintPrimary: () => editor._selectedZone !== null,
                getCoordLabel: ({ x, z }) => {
                    const id = (z << 8) | x;
                    const zoneIdx = editor._regionToZone.get(id);
                    const zoneName = zoneIdx !== undefined ? editor._zones[zoneIdx].name : '';
                    const music = zoneIdx !== undefined ? editor._getZoneMusic(editor._zones[zoneIdx]) : '';
                    let label = `(${x}, ${z})`;
                    if (music) label += ` — ${music}`;
                    else if (zoneName) label += ` — ${zoneName}`;
                    return label;
                },
            });
        },

        _getCursor() {
            return getMusicEditorCursor(editor);
        },

        _doPaint(x, z) {
            applyMusicEditorPaint(editor, x, z);
        },

        _fitToView() {
            fitMusicEditorToView(editor);
        },

        _draw() {
            drawMusicEditor(editor);
        },

        _computeCentroids() {
            return computeMusicEditorCentroids(editor);
        },

        _updateStatus() {
            updateMusicEditorStatus(editor);
        },

        async _saveToFile() {
            await saveMusicEditorToFile(editor);
        },

        close() {
            closeMusicEditor(editor);
        },
    });
}
