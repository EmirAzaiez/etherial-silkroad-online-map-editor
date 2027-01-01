// @ts-nocheck
import { getRootHandle } from '@/shared/game/engine/fs';
import { undoManager } from '@/shared/game/engine/undo';

export function createMapRuntimeWorkspaceController({
    store,
    loader,
    closeEditorOverlays,
    unloadAllTerrain,
    getMapRuntimeActions,
}) {
    let activeWorkspace = null;

    function resetWorkspace() {
        activeWorkspace = null;
    }

    function switchWorkspace(workspace) {
        if (workspace === activeWorkspace) return;

        activeWorkspace = workspace;
        store.setActiveWorkspace(workspace);
        closeEditorOverlays();

        if (workspace === 'map') {
            unloadAllTerrain();
            undoManager.clear();
            getMapRuntimeActions().resetAutoLoad();

            if (loader.mapInfo || getRootHandle()) {
                setTimeout(() => getMapRuntimeActions().openMapAction(), 0);
            }
        }
    }

    return {
        resetWorkspace,
        switchWorkspace,
    };
}
