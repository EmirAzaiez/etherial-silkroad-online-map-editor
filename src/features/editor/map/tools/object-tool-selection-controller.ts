// @ts-nocheck
import { createObjectToolSelectionActions } from '@/features/editor/map/tools/object-tool-selection-actions';
import { createObjectToolSelectionState } from '@/features/editor/map/tools/object-tool-selection-state';

export function createObjectToolSelectionController(deps) {
    const { scene, loader, undoManager, setStatus, REGION_SIZE, gizmo, getGizmoMode, objectStore, modalStore } = deps;

    const selectionState = createObjectToolSelectionState({
        scene,
        loader,
        gizmo,
        getGizmoMode,
        objectStore,
        modalStore,
        setStatus,
    });

    const actions = createObjectToolSelectionActions({
        loader,
        undoManager,
        setStatus,
        REGION_SIZE,
        scene,
        modalStore,
        getSelectedObject: selectionState.getSelectedObject,
        deselectObject: selectionState.deselectObject,
        selectObject: selectionState.selectObject,
    });

    return {
        ...selectionState,
        showDeleteConfirm: actions.showDeleteConfirm,
        confirmDeleteSelectedObject: actions.confirmDeleteSelectedObject,
        cloneSelectedObject: actions.cloneSelectedObject,
        onExtractInstance: actions.onExtractInstance,
    };
}
