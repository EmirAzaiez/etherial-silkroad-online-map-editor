// @ts-nocheck
export {
    defaultMusicEditorPeriods,
    getMusicEditorZoneMusic,
    initMusicEditorMfo,
    loadMusicEditorData,
    loadMusicEditorMinimapTextures,
    nextMusicEditorColor,
    scanMusicEditorFiles,
} from '@/features/editor/map/runtime/music-editor-data';
export {
    buildMusicEditorZonesView,
    changeMusicEditorZoneMusic,
    closeMusicEditorModal,
    createMusicEditorZone,
    cycleMusicEditorZoneColor,
    deleteMusicEditorZone,
    getMusicEditorStatusLabel,
    openMusicEditorChangeMusicModal,
    openMusicEditorNewZoneModal,
    openMusicEditorUploadMusicModal,
    selectMusicEditorZone,
    setMusicEditorCoordText,
    setMusicEditorZoomText,
    syncMusicEditorUiState,
    toggleMusicEditorEraser,
    updateMusicEditorStatus,
} from '@/features/editor/map/runtime/music-editor-ui-state';
export { saveMusicEditorToFile, uploadMusicEditorFile } from '@/features/editor/map/runtime/music-editor-persistence';
