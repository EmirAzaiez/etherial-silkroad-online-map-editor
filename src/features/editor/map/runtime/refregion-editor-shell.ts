// @ts-nocheck
import { useRefRegionEditorStore } from '@/features/editor/map/state/ref-region-editor-store';
import { closePaintEditor } from '@/features/editor/map/runtime/map-runtime-paint-editor-shell';
import { commitRefRegionEditorEntries } from '@/features/editor/map/runtime/refregion-editor-persistence';

export function registerRefRegionEditorUiActions(editor) {
    useRefRegionEditorStore.getState().setActions({
        close: () => editor.close(),
        save: () => editor._saveToFile(),
        addContinent: () => editor._addContinent(),
        selectContinent: (name) => editor.selectContinent(name),
        cycleContinentColor: (name) => editor.cycleContinentColor(name),
        deleteContinent: (name) => editor.deleteContinent(name),
        renameContinent: (currentName, newName) => editor.renameContinent(currentName, newName),
        setContinentAssocServer: (name, assocServer) => editor.setContinentAssocServer(name, assocServer),
        exportContinentSQL: (name) => editor._exportContinentSQL(name),
        setMode: (mode) => editor.setMode(mode),
        selectRegion: (wRegionID) => editor.selectRegion(wRegionID),
        updateRegionField: (wRegionID, field, value) => editor.updateRegionField(wRegionID, field, value),
        enableRegion: (wRegionID) => editor.enableRegion(wRegionID),
        disableRegion: (wRegionID) => editor.disableRegion(wRegionID),
    });
}

export function closeRefRegionEditor(editor) {
    closePaintEditor(editor, {
        // Unsaved edits still reach refregion.txt through the next map save;
        // the rows that changed are flagged for the _RefRegion sync after it.
        beforeReset: () => commitRefRegionEditorEntries(editor, editor._buildCurrentEntries()),
        resetStore: () => useRefRegionEditorStore.getState().reset(),
    });
}
