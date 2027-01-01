// @ts-nocheck
import { createObjectToolModalBrowser } from '@/features/editor/map/tools/object-tool-modal-browser';
import { createObjectToolModalActions } from '@/features/editor/map/tools/object-tool-modal-actions';

export function createObjectToolModalController({
    loader,
    camera,
    raycastTerrain,
    getTerrainHeightAt,
    REGION_SIZE,
    setStatus,
    selectObject,
    deselectObject,
    getSelectedObject,
    getMultiSelectedObjects,
    changeAllObjectsTo,
    objectMRUPush,
    objectAddModalStore,
    modalStore,
}) {
    const state = {
        objectPreview: null,
        objectPreviewContainer: null,
        selectedAddObjID: null,
        addSearchTimer: null,
        folderFilter: [],
        collisionFilterOn: false,
        collisionScanDone: false,
        collisionScanRunning: false,
        changeMode: false,
        changeAllMode: false,
    };

    const browser = createObjectToolModalBrowser({
        state,
        loader,
        setStatus,
        objectAddModalStore,
        modalStore,
    });
    const actions = createObjectToolModalActions({
        state,
        loader,
        camera,
        raycastTerrain,
        getTerrainHeightAt,
        REGION_SIZE,
        setStatus,
        selectObject,
        deselectObject,
        getSelectedObject,
        getMultiSelectedObjects,
        changeAllObjectsTo,
        objectMRUPush,
        closeAddObjectModal: browser.closeAddObjectModal,
        openAddObjectModal: browser.openAddObjectModal,
    });

    return {
        openAddObjectModal: browser.openAddObjectModal,
        closeAddObjectModal: browser.closeAddObjectModal,
        setAddObjectPreviewContainer: browser.setAddObjectPreviewContainer,
        setAddObjectSearch: browser.setAddObjectSearch,
        setAddObjectFolderFilter: browser.setAddObjectFolderFilter,
        pushAddObjectFolder: browser.pushAddObjectFolder,
        selectAddObject: browser.selectAddObject,
        toggleAddObjectCollisionOnly: browser.toggleAddObjectCollisionOnly,
        setAddObjectScale: browser.setAddObjectScale,
        setAddObjectReferenceVisible: browser.setAddObjectReferenceVisible,
        confirmAddObjectImport: actions.confirmAddObjectImport,
        changeSelectedObject: actions.changeSelectedObject,
        changeMultiObjects: actions.changeMultiObjects,
        dispose: browser.disposeBrowser,
    };
}
