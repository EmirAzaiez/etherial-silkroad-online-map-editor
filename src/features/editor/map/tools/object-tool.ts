// @ts-nocheck
import { useObjectStore } from '@/features/editor/map/state/object-store';
import { useObjectAddModalStore } from '@/features/editor/map/state/object-add-modal-store';
import { useModalStore } from '@/features/editor/shared/state/modal-store';
import { createObjectToolGizmoRuntime } from '@/features/editor/map/tools/object-tool-gizmo';
import { createObjectToolModalController } from '@/features/editor/map/tools/object-tool-modal-controller';
import { createObjectToolDragController } from '@/features/editor/map/tools/object-tool-drag-controller';
import { createObjectToolSelectionController } from '@/features/editor/map/tools/object-tool-selection-controller';
import { createObjectToolMovementController } from '@/features/editor/map/tools/object-tool-movement-controller';
import { createObjectToolMultiSelectController } from '@/features/editor/map/tools/object-tool-multi-select';

/**
 * ObjectTool — handles object selection, placement, drag-to-move, gizmo,
 * object editor panel, add-object modal, delete modal, and keyboard shortcuts.
 *
 * @param {object} deps — shared dependencies from main.js
 * @returns {import('./tool-manager').EditorTool & { selectObject, deselectObject, openAddObjectModal }}
 */
export function createObjectTool(deps) {
    const {
        scene,
        camera,
        renderer,
        canvas,
        sceneCtx,
        loader,
        undoManager,
        setStatus,
        getTerrainHeightAt,
        raycastTerrain,
        isObjectsHidden,
        setObjectsHidden,
        REGION_SIZE,
    } = deps;

    let _isActive = false;

    // ─── Store Reference ───
    const objectStore = useObjectStore;
    const objectAddModalStore = useObjectAddModalStore;
    const modalStore = useModalStore;

    let selectionController = null;
    // Transform at gizmo grab, for the undo step pushed on release.
    let gizmoDragStart = null;

    function applyGizmoTransform(obj, position, rotationY) {
        obj.position.copy(position);
        obj.rotation.set(0, rotationY, 0);
        loader.objectLoader.commitObjectTransform(obj);
        if (selectionController?.getSelectedObject?.() === obj) {
            selectionController.syncEditorFields();
            selectionController.updateHighlight();
        }
    }

    const gizmoRuntime = createObjectToolGizmoRuntime({
        scene,
        camera,
        renderer,
        sceneCtx,
        objectStore,
        getSelectedObject: () => selectionController?.getSelectedObject?.(),
        onObjectChanged: (selectedObject) => {
            selectionController?.syncEditorFields?.();
            loader.objectLoader.checkAndMigrateRegionGroup(selectedObject);
        },
        onDragStart: (obj) => {
            gizmoDragStart = { obj, position: obj.position.clone(), rotationY: obj.rotation.y };
        },
        // The per-frame handler above only re-files the object when it crosses
        // a region border; the release writes the final transform to the .o2
        // (which also marks the region dirty) and records the undo step.
        onDragEnd: (obj) => {
            const start = gizmoDragStart;
            gizmoDragStart = null;
            loader.objectLoader.commitObjectTransform(obj);
            selectionController?.updateHighlight?.();
            if (!start || start.obj !== obj) return;
            const endPosition = obj.position.clone();
            const endRotationY = obj.rotation.y;
            if (endPosition.distanceToSquared(start.position) < 1e-6 && Math.abs(endRotationY - start.rotationY) < 1e-6) {
                return;
            }
            undoManager.push(
                'Transform object',
                () => applyGizmoTransform(obj, start.position, start.rotationY),
                () => applyGizmoTransform(obj, endPosition, endRotationY),
            );
        },
    });

    selectionController = createObjectToolSelectionController({
        scene,
        loader,
        undoManager,
        setStatus,
        REGION_SIZE,
        gizmo: gizmoRuntime.gizmo,
        getGizmoMode: gizmoRuntime.getGizmoMode,
        objectStore,
        modalStore,
    });

    // ─── Multi-select ───
    const multiController = createObjectToolMultiSelectController({
        scene,
        loader,
        undoManager,
        setStatus,
        objectStore,
        modalStore,
        getTerrainHeightAt,
        camera,
        renderer,
        sceneCtx,
        deselectSingle: selectionController.deselectObject,
    });

    // Position/rotation/gizmo/close/static listeners removed — React ObjectEditorPanel handles via toolAPI

    // ─── Object Favorites (MRU) ───

    let _objectMRU = JSON.parse(localStorage.getItem('sro_objectMRU') || '[]');

    function objectMRUPush(id) {
        const idx = _objectMRU.indexOf(id);
        if (idx === 0) return;
        if (idx > 0) _objectMRU.splice(idx, 1);
        _objectMRU.unshift(id);
        if (_objectMRU.length > 9) _objectMRU.length = 9;
        localStorage.setItem('sro_objectMRU', JSON.stringify(_objectMRU));
    }

    // ─── Add Object Modal ───
    const modalController = createObjectToolModalController({
        loader,
        camera,
        raycastTerrain,
        getTerrainHeightAt,
        REGION_SIZE,
        setStatus,
        selectObject: selectionController.selectObject,
        deselectObject: selectionController.deselectObject,
        getSelectedObject: selectionController.getSelectedObject,
        getMultiSelectedObjects: multiController.getSelectedObjects,
        changeAllObjectsTo: (newObjID) => multiController.changeAllTo(newObjID, REGION_SIZE),
        objectMRUPush,
        objectAddModalStore,
        modalStore,
    });

    // Middle-click to open add-object modal in object mode (when pointer locked)
    canvas.addEventListener('mousedown', (e) => {
        if (e.button !== 1) return;
        if (!_isActive) return;
        if (modalStore.getState().activeModal === 'add-object') return;
        if (!loader.objectLoader.objectInfoMap) return;
        e.preventDefault();
        if (sceneCtx.flyControls.pointerLocked) document.exitPointerLock();
        modalController.openAddObjectModal();
    });

    const movementController = createObjectToolMovementController({
        camera,
        loader,
        getTerrainHeightAt,
        objectStore,
        getSelectedObject: selectionController.getSelectedObject,
        syncEditorFields: selectionController.syncEditorFields,
        updateHighlight: selectionController.updateHighlight,
        showDeleteConfirm: selectionController.showDeleteConfirm,
    });

    // ─── Drag-to-Move ───
    const dragController = createObjectToolDragController({
        canvas,
        camera,
        scene,
        loader,
        undoManager,
        getTerrainHeightAt,
        getSelectedObject: selectionController.getSelectedObject,
        getGizmoMode: gizmoRuntime.getGizmoMode,
        isStickToGround: movementController.isStickToGround,
        syncEditorFields: selectionController.syncEditorFields,
        updateHighlight: selectionController.updateHighlight,
    });

    // ─── Tool Interface ───

    return {
        name: 'object',

        // ── Public API (called from React via toolAPIs.object) ──
        openAddObjectModal: modalController.openAddObjectModal,
        deselectObject: selectionController.deselectObject,
        setPosition: selectionController.setPosition,
        setRotation: selectionController.setRotation,
        rotateBy: selectionController.rotateBy,
        setGizmoMode: gizmoRuntime.setGizmoMode,
        setStatic: selectionController.setStatic,
        stickToGround: movementController.snapToGround,
        resetPosition: selectionController.resetPosition,
        setBig: selectionController.setBig,
        setStruct: selectionController.setStruct,
        setLodGroup: selectionController.setLodGroup,
        cloneObject: selectionController.cloneSelectedObject,
        changeObject: modalController.changeSelectedObject,
        showDeleteConfirm: selectionController.showDeleteConfirm,
        confirmDeleteObject: selectionController.confirmDeleteSelectedObject,
        closeAddObjectModal: modalController.closeAddObjectModal,
        confirmAddObjectImport: modalController.confirmAddObjectImport,
        setAddObjectPreviewContainer: modalController.setAddObjectPreviewContainer,
        setAddObjectSearch: modalController.setAddObjectSearch,
        setAddObjectFolderFilter: modalController.setAddObjectFolderFilter,
        pushAddObjectFolder: modalController.pushAddObjectFolder,
        selectAddObject: modalController.selectAddObject,
        toggleAddObjectCollisionOnly: modalController.toggleAddObjectCollisionOnly,
        setAddObjectScale: modalController.setAddObjectScale,
        setAddObjectReferenceVisible: modalController.setAddObjectReferenceVisible,

        // ── Multi-select API ──
        setMultiMode: multiController.setMultiMode,
        setMultiGizmoMode: multiController.setGizmoMode,
        clearMultiSelection: multiController.clearSelection,
        multiTranslateBy: multiController.translateAllBy,
        multiRotateBy: multiController.rotateAllBy,
        multiSnapToGround: multiController.snapAllToGround,
        multiResetTransforms: multiController.resetAllTransforms,
        showDeleteMultiConfirm: multiController.showDeleteAllConfirm,
        confirmDeleteMulti: multiController.confirmDeleteAll,
        changeMultiObjects: modalController.changeMultiObjects,

        enter() {
            _isActive = true;
            if (isObjectsHidden()) setObjectsHidden(false);
        },

        exit() {
            _isActive = false;
            multiController.setMultiMode(false);
            selectionController.deselectObject();
            modalController.closeAddObjectModal();
            modalController.dispose();
            modalStore.getState().closeModal();
            movementController.reset();
            multiController.reset();
        },

        update(delta) {
            movementController.update(delta);
            multiController.update(delta);
        },

        onSelect(obj) {
            if (multiController.isMultiMode()) {
                if (!multiController.isGizmoBusy()) multiController.toggleObject(obj);
            } else {
                selectionController.selectObject(obj);
            }
        },
        onExtractInstance(instMesh, instanceId) {
            // While the multi gizmo is hovered/dragged, clicks must not extract instances
            if (multiController.isMultiMode() && multiController.isGizmoBusy()) return null;
            return selectionController.onExtractInstance(instMesh, instanceId);
        },
        onDragStart: dragController.onDragStart,
        onDrag: dragController.onDrag,
        onDragEnd: dragController.onDragEnd,
        onKeyDown(e) {
            if (multiController.isMultiMode()) multiController.onKeyDown(e);
            else movementController.onKeyDown(e);
        },
        onKeyUp(e) {
            multiController.onKeyUp(e);
            movementController.onKeyUp(e);
        },

        selectObject(obj) {
            if (multiController.isMultiMode()) multiController.toggleObject(obj);
            else selectionController.selectObject(obj);
        },

        selectObjectByUid(regionKey, uid, objID, regionID = null) {
            const groups = [];
            const preferred = loader.objectLoader.regionObjects.get(regionKey);
            if (preferred) groups.push(preferred);
            for (const [key, group] of loader.objectLoader.regionObjects) {
                if (key !== regionKey) groups.push(group);
            }

            const matches = (data) =>
                data.uid === uid && data.objID === objID && (regionID == null || data.regionID === regionID);

            for (const group of groups) {
                for (const child of group.children) {
                    if (matches(child.userData)) {
                        if (multiController.isMultiMode()) multiController.toggleObject(child);
                        else selectionController.selectObject(child);
                        return;
                    }
                }
                for (const child of group.children) {
                    if (child.isInstancedMesh && child.userData._instanceMap) {
                        for (const [instId, data] of Object.entries(child.userData._instanceMap)) {
                            if (matches(data)) {
                                // onExtractInstance only builds the mesh; the caller
                                // selects it (same as a click in the viewport).
                                const target = selectionController.onExtractInstance(child, parseInt(instId));
                                if (target) {
                                    if (multiController.isMultiMode()) multiController.toggleObject(target);
                                    else selectionController.selectObject(target);
                                }
                                return;
                            }
                        }
                    }
                }
            }
        },
    };
}
