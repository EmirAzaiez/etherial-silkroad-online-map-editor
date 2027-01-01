// @ts-nocheck
import { create } from 'zustand';

let nextRequestId = 1;

function createRequest(payload) {
    return {
        id: nextRequestId++,
        ...payload,
    };
}

function emptyRequests() {
    return {
        worldEditorRequest: null,
        refRegionEditorRequest: null,
        regionSoundEditorRequest: null,
        musicEditorRequest: null,
    };
}

export const useMapAuxEditorStore = create<any>((set) => ({
    worldEditorRequest: null,
    refRegionEditorRequest: null,
    regionSoundEditorRequest: null,
    musicEditorRequest: null,

    openWorldEditor: (payload) => set({ ...emptyRequests(), worldEditorRequest: createRequest(payload) }),
    closeWorldEditor: () => set({ worldEditorRequest: null }),

    openRefRegionEditor: (payload) => set({ ...emptyRequests(), refRegionEditorRequest: createRequest(payload) }),
    closeRefRegionEditor: () => set({ refRegionEditorRequest: null }),

    openRegionSoundEditor: (payload) => set({ ...emptyRequests(), regionSoundEditorRequest: createRequest(payload) }),
    closeRegionSoundEditor: () => set({ regionSoundEditorRequest: null }),

    openMusicEditor: (payload) => set({ ...emptyRequests(), musicEditorRequest: createRequest(payload) }),
    closeMusicEditor: () => set({ musicEditorRequest: null }),

    reset: () => set(emptyRequests()),
}));
