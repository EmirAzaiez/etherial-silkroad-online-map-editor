// @ts-nocheck
import { useWorldEditorStore } from '@/features/editor/map/state/world-editor-store';
import {
    loadAndValidateChunkFile,
    pickChunkFile,
    type LoadedChunk,
} from '@/features/editor/map/runtime/world-editor-import-chunk';

const importStateByEditor = new WeakMap<object, LoadedChunk>();

function setImportDialogState(next) {
    useWorldEditorStore.getState().setUiState({ importDialog: next });
}

function patchImportDialogState(patch) {
    const current = useWorldEditorStore.getState().importDialog;
    useWorldEditorStore.getState().setUiState({
        importDialog: { ...current, ...patch },
    });
}

function resetImportDialog() {
    setImportDialogState({
        open: false,
        chunkName: '',
        chunkWidth: 0,
        chunkHeight: 0,
        okCount: 0,
        conflictCount: 0,
        missingCount: 0,
        assets: [],
        busy: false,
    });
}

export function getPendingChunkForEditor(editor): LoadedChunk | undefined {
    return importStateByEditor.get(editor);
}

export function clearPendingChunkForEditor(editor) {
    importStateByEditor.delete(editor);
}

export async function openWorldEditorImportChunk(editor) {
    const file = await pickChunkFile();
    if (!file) return;

    editor._showLoader('Reading chunk...');
    try {
        const loaded = await loadAndValidateChunkFile(file, editor.loader?.objectLoader?.objectInfoMap);
        importStateByEditor.set(editor, loaded);
        const { manifest, report } = loaded;
        setImportDialogState({
            open: true,
            chunkName: file.name,
            chunkWidth: manifest.size.width,
            chunkHeight: manifest.size.height,
            okCount: report.okCount,
            conflictCount: report.conflictCount,
            missingCount: report.missingCount,
            assets: report.assets.map((a) => ({
                objID: a.asset.objID,
                sourcePath: a.asset.path,
                targetPath: a.targetPath,
                status: a.status,
            })),
            busy: false,
        });
    } catch (err) {
        console.error('[WE] Import read fail:', err);
        editor._setStatus(`Import error: ${err?.message ?? 'failed to read chunk'}`);
        importStateByEditor.delete(editor);
    } finally {
        editor._hideLoader();
    }
}

export function closeWorldEditorImportDialog(editor) {
    importStateByEditor.delete(editor);
    resetImportDialog();
}

export function confirmWorldEditorImportDialog(editor) {
    const loaded = importStateByEditor.get(editor);
    if (!loaded) {
        resetImportDialog();
        return;
    }
    setImportDialogState({
        open: false,
        chunkName: '',
        chunkWidth: 0,
        chunkHeight: 0,
        okCount: 0,
        conflictCount: 0,
        missingCount: 0,
        assets: [],
        busy: false,
    });
    enterWorldEditorChunkPaste(editor, loaded);
}

export function enterWorldEditorChunkPaste(editor, loaded: LoadedChunk) {
    const { x1, y1, x2, y2 } = loaded.manifest.origin;
    editor._clipboard = { x1, y1, x2, y2 };
    editor._pendingChunk = loaded;
    editor._pasteMode = true;
    editor._pasteGhost = null;
    editor._updateCursor();
    editor._setStatus(`Click to place ${loaded.manifest.size.width}x${loaded.manifest.size.height} chunk (Esc cancel)`);
}
