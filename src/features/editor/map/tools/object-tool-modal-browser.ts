// @ts-nocheck
import {
    getFilteredObjectToolEntries,
    refreshObjectToolList,
    setObjectToolFolderFilter,
    setObjectToolSearch,
    pushObjectToolFolder,
    syncObjectToolAddEntries,
    toggleObjectToolCollisionOnly,
} from '@/features/editor/map/tools/object-tool-modal-listing';
import {
    disposeObjectToolPreview,
    setObjectToolPreviewContainer,
    setObjectToolPreviewScale,
    setObjectToolReferenceVisible,
} from '@/features/editor/map/tools/object-tool-modal-preview';

export function createObjectToolModalBrowser({ state, loader, setStatus, objectAddModalStore, modalStore }) {
    function syncAddObjectEntries(entries, countTextOverride = null) {
        syncObjectToolAddEntries(state, objectAddModalStore, entries, countTextOverride);
    }

    function syncAddObjectMeta(extra = {}) {
        objectAddModalStore.getState().setUiState({
            title: state.changeAllMode ? 'Change Objects (Multi)' : state.changeMode ? 'Change Object' : 'Add Object',
            importLabel: state.changeAllMode ? 'Change All' : state.changeMode ? 'Change' : 'Import',
            collisionOnly: state.collisionFilterOn,
            collisionScanDone: state.collisionScanDone,
            collisionScanRunning: state.collisionScanRunning,
            selectedObjID: state.selectedAddObjID,
            refCharVisible: state.objectPreview?._refCharVisible ?? true,
            scale: state.objectPreview?.getObjectScale?.() ?? 1,
            ...extra,
        });
    }

    function refreshObjectList() {
        refreshObjectToolList(state, loader, objectAddModalStore);
    }

    async function selectAddObject(objID) {
        state.selectedAddObjID = objID;

        const info = loader.objectLoader.objectInfoMap.get(objID);
        syncAddObjectEntries(getFilteredObjectToolEntries(state, loader, objectAddModalStore));
        syncAddObjectMeta({
            infoText: `ID: ${objID} - ${info ? info.path : 'unknown'}`,
            infoTone: 'default',
            importDisabled: true,
            scale: 1,
        });

        if (!state.objectPreview) return;

        state.objectPreview.setObjectScale(1);
        const ok = await state.objectPreview.showObject(objID, loader.objectLoader);
        if (ok) {
            syncAddObjectMeta({
                infoText: `ID: ${objID} - ${info ? info.path : 'unknown'}`,
                infoTone: 'default',
                importDisabled: false,
                refCharVisible: state.objectPreview._refCharVisible,
                scale: state.objectPreview.getObjectScale(),
            });
            return;
        }

        syncAddObjectMeta({
            infoText: `ID: ${objID} - resource not found`,
            infoTone: 'error',
            importDisabled: true,
        });
    }

    function setAddObjectPreviewContainer(container) {
        setObjectToolPreviewContainer(state, container, syncAddObjectMeta, selectAddObject);
    }

    function openAddObjectModal() {
        state.selectedAddObjID = null;
        state.folderFilter = [];
        modalStore.getState().openModal('add-object');

        objectAddModalStore.getState().reset({
            title: state.changeAllMode ? 'Change Objects (Multi)' : state.changeMode ? 'Change Object' : 'Add Object',
            importLabel: state.changeAllMode ? 'Change All' : state.changeMode ? 'Change' : 'Import',
            collisionOnly: state.collisionFilterOn,
            collisionScanDone: state.collisionScanDone,
            collisionScanRunning: state.collisionScanRunning,
            refCharVisible: state.objectPreview?._refCharVisible ?? true,
            scale: 1,
        });

        if (state.objectPreview) {
            state.objectPreview.clear();
            state.objectPreview.setObjectScale(1);
        }

        refreshObjectList();
    }

    function closeAddObjectModal() {
        if (modalStore.getState().activeModal === 'add-object') {
            modalStore.getState().closeModal();
        }
        if (state.objectPreview) state.objectPreview.clear();
        state.selectedAddObjID = null;
        state.changeMode = false;
        state.changeAllMode = false;
        objectAddModalStore.getState().reset({
            collisionOnly: state.collisionFilterOn,
            collisionScanDone: state.collisionScanDone,
            collisionScanRunning: state.collisionScanRunning,
            refCharVisible: state.objectPreview?._refCharVisible ?? true,
        });
    }

    function setAddObjectSearch(value) {
        setObjectToolSearch(state, objectAddModalStore, refreshObjectList, value);
    }

    function setAddObjectFolderFilter(nextFilter) {
        setObjectToolFolderFilter(state, refreshObjectList, nextFilter);
    }

    function pushAddObjectFolder(folder) {
        pushObjectToolFolder(state, refreshObjectList, folder);
    }

    function toggleAddObjectCollisionOnly() {
        toggleObjectToolCollisionOnly(state, loader, objectAddModalStore, refreshObjectList, syncAddObjectMeta);
    }

    function setAddObjectScale(scale) {
        setObjectToolPreviewScale(state, scale, syncAddObjectMeta);
    }

    async function setAddObjectReferenceVisible(visible) {
        await setObjectToolReferenceVisible(state, visible, loader, setStatus, syncAddObjectMeta);
    }

    function disposeBrowser() {
        clearTimeout(state.addSearchTimer);
        state.addSearchTimer = null;
        disposeObjectToolPreview(state);
        state.selectedAddObjID = null;
        state.changeMode = false;
        state.changeAllMode = false;
    }

    return {
        refreshObjectList,
        syncAddObjectEntries,
        syncAddObjectMeta,
        selectAddObject,
        setAddObjectPreviewContainer,
        openAddObjectModal,
        closeAddObjectModal,
        setAddObjectSearch,
        setAddObjectFolderFilter,
        pushAddObjectFolder,
        toggleAddObjectCollisionOnly,
        setAddObjectScale,
        setAddObjectReferenceVisible,
        disposeBrowser,
    };
}
