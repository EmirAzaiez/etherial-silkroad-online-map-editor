import { create } from 'zustand';
import type { ProjectStoreState } from '@/features/project/types/project-types';

export const useProjectStore = create<ProjectStoreState>((set) => ({
    loader: null,
    mapLoaded: false,
    rootDirName: null,
    setLoader: (loader) => set({ loader }),
    setMapLoaded: (mapLoaded) => set({ mapLoaded }),
    setRootDirName: (rootDirName) => set({ rootDirName }),
    resetProjectState: () =>
        set({
            loader: null,
            mapLoaded: false,
            rootDirName: null,
        }),
}));
