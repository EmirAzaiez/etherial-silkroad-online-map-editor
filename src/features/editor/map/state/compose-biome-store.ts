// @ts-nocheck
import { create } from 'zustand';

// Runtime state for the Compose Biome tool. Mirrors the panel state. Polygon
// points persist across mode toggles so the user doesn't lose their area if
// they peek at another tool, but they're cleared on tool exit when the user
// explicitly switches away.
export const useComposeBiomeStore = create<any>((set) => ({
    // Active biome ID (texture palette). null = nothing selected, Preview/Apply disabled.
    activeBiomeId: null,

    // Polygon area — closed polygon in world space, drawn click-by-click on
    // the terrain like Compose Objects / Path. ≥3 points required.
    polygonPoints: [], // [{ x, y, z }, ...]

    // Deterministic seed so preview/apply produce the same pattern.
    seed: 4242,

    // Preview output filled by the tool after Preview.
    preview: null, // { vertexCount, regionsTouched: [...] }
    busy: false,

    setActiveBiomeId: (id) => set({ activeBiomeId: id, preview: null }),

    addPolygonPoint: (p) =>
        set((s) => ({ polygonPoints: [...s.polygonPoints, p], preview: null })),
    removeLastPolygonPoint: () =>
        set((s) => ({ polygonPoints: s.polygonPoints.slice(0, -1), preview: null })),
    clearPolygon: () => set({ polygonPoints: [], preview: null }),

    setSeed: (seed) => set({ seed: seed | 0, preview: null }),

    setPreview: (preview) => set({ preview }),
    setBusy: (busy) => set({ busy }),
}));
