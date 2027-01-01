// @ts-nocheck
import { create } from 'zustand';

/**
 * Store for the region object list panel.
 * Holds a snapshot of objects in a given region, populated by the object tool API.
 */
export const useRegionObjectListStore = create<any>((set, get) => ({
    visible: false,
    regionKey: '',
    objects: [],
    filter: '',

    show: (regionKey, objects) => set({ visible: true, regionKey, objects }),
    hide: () => set({ visible: false, regionKey: '', objects: [], filter: '' }),
    setFilter: (filter) => set({ filter }),

    // Called by tool API after add/delete/clone to refresh if visible
    refreshIfVisible: null, // set by tool API registration
    setRefreshFn: (fn) => set({ refreshIfVisible: fn }),
}));
