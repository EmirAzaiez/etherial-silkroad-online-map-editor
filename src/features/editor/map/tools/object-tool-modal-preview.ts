// @ts-nocheck
import { ObjectPreview } from '@/features/editor/shared/runtime/object-preview';

export function setObjectToolPreviewContainer(state, container, syncAddObjectMeta, selectAddObject) {
    if (state.objectPreviewContainer === container) return;

    if (state.objectPreview) {
        state.objectPreview.dispose();
        state.objectPreview = null;
    }

    state.objectPreviewContainer = container;
    if (!container) return;

    state.objectPreview = new ObjectPreview(container);
    syncAddObjectMeta();
    if (state.selectedAddObjID !== null) {
        selectAddObject(state.selectedAddObjID);
    }
}

export function setObjectToolPreviewScale(state, scale, syncAddObjectMeta) {
    if (state.objectPreview) state.objectPreview.setObjectScale(scale);
    syncAddObjectMeta({ scale });
}

export async function setObjectToolReferenceVisible(state, visible, loader, setStatus, syncAddObjectMeta) {
    if (!state.objectPreview) {
        syncAddObjectMeta({ refCharVisible: visible });
        return;
    }

    if (visible && !state.objectPreview._refCharLoaded) {
        await state.objectPreview.loadReferenceCharacter(loader.objectLoader);
        if (!state.objectPreview._refCharLoaded) {
            setStatus('Reference character not found');
            syncAddObjectMeta({ refCharVisible: false });
            return;
        }
    }

    state.objectPreview.setReferenceCharacter(visible);
    syncAddObjectMeta({ refCharVisible: state.objectPreview._refCharVisible });
}

export function disposeObjectToolPreview(state) {
    if (state.objectPreview) {
        state.objectPreview.dispose();
        state.objectPreview = null;
    }
    state.objectPreviewContainer = null;
}
