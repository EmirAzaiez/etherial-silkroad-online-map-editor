// @ts-nocheck
import { create } from 'zustand';

// UI state for the region-scope authoring tool.
// `boundsVisible` toggles the wireframe overlay.
// `heightPreview` tracks an in-progress raise/lower session:
//   { rx, ry, delta }
// While a preview is active, the panel shows the slider/save/cancel controls
// instead of the regular Raise/Lower button.
export const useRegionToolStore = create<any>((set) => ({
    boundsVisible: true,
    heightPreview: null,

    setBoundsVisible: (visible) => set({ boundsVisible: Boolean(visible) }),
    setHeightPreview: (preview) => set({ heightPreview: preview }),
    setHeightPreviewDelta: (delta) =>
        set((state) =>
            state.heightPreview ? { heightPreview: { ...state.heightPreview, delta } } : {},
        ),
}));
