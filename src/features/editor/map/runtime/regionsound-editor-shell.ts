// @ts-nocheck
import { useRegionSoundEditorStore } from '@/features/editor/map/state/region-sound-editor-store';
import { closePaintEditor } from '@/features/editor/map/runtime/map-runtime-paint-editor-shell';

export function registerRegionSoundEditorUiActions(editor) {
    useRegionSoundEditorStore.getState().setActions({
        close: () => editor.close(),
        save: () => editor._saveToFile(),
        toggleEraser: () => editor.toggleEraser(),
        selectProfile: (name) => editor.selectProfile(name),
        cycleProfileColor: (name) => editor.cycleProfileColor(name),
    });
}

export function closeRegionSoundEditor(editor) {
    closePaintEditor(editor, {
        resetStore: () => useRegionSoundEditorStore.getState().reset(),
    });
}
