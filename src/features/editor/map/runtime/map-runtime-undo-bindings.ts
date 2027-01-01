// @ts-nocheck
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';

export function createMapRuntimeUndoBindings({ undoManager, setStatus }) {
    function undoAction() {
        const label = undoManager.undo();
        if (label) setStatus(`Undo: ${label}`);
    }

    function redoAction() {
        const label = undoManager.redo();
        if (label) setStatus(`Redo: ${label}`);
    }

    function syncUndoState() {
        useMapRuntimeStore.getState().setUndoState({
            canUndo: undoManager.canUndo,
            canRedo: undoManager.canRedo,
            undoCount: undoManager.undoCount,
            redoCount: undoManager.redoCount,
        });
    }

    function installUndoStateSync() {
        undoManager.onChange = () => {
            syncUndoState();
        };
        syncUndoState();
    }

    return {
        installUndoStateSync,
        redoAction,
        undoAction,
    };
}
