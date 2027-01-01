// @ts-nocheck
import { useMusicEditorStore } from '@/features/editor/map/state/music-editor-store';
import { closePaintEditor } from '@/features/editor/map/runtime/map-runtime-paint-editor-shell';

export function registerMusicEditorUiActions(editor) {
    useMusicEditorStore.getState().setActions({
        close: () => editor.close(),
        save: () => editor._saveToFile(),
        toggleEraser: () => editor.toggleEraser(),
        selectZone: (zoneIndex) => editor.selectZone(zoneIndex),
        cycleZoneColor: (zoneIndex) => editor.cycleZoneColor(zoneIndex),
        openNewZoneModal: () => editor.openNewZoneModal(),
        openChangeMusicModal: (zoneIndex) => editor.openChangeMusicModal(zoneIndex),
        openUploadMusicModal: () => editor.openUploadMusicModal(),
        closeModal: () => editor.closeModal(),
        createZone: (payload) => editor.createZone(payload),
        changeZoneMusic: (zoneIndex, music) => editor.changeZoneMusic(zoneIndex, music),
        uploadMusicFile: (fileName, data) => editor.uploadMusicFile(fileName, data),
        deleteZone: (zoneIndex) => editor.deleteZone(zoneIndex),
    });
}

export function closeMusicEditor(editor) {
    closePaintEditor(editor, {
        resetStore: () => useMusicEditorStore.getState().reset(),
    });
}
