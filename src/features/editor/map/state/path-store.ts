// @ts-nocheck
import { create } from 'zustand';

// Path tool runtime state. Stores the in-progress polylines (multi-segment)
// and the active biome/overrides. Not persisted — user-saved biomes live in
// path-biomes-store. Cleared on tool exit.
//
// `segments` is a list of polylines. Each click appends to the *last* segment
// (the "current" one). `finishSegment()` closes the current one and starts a
// new empty one, so the user can drop their pen, move elsewhere, and start a
// new path in the same session — Preview/Apply treat each segment as an
// independent corridor (each gets its own wobble seed via world position).
//
// `segments` is guaranteed to always contain at least one (possibly empty)
// segment — code never has to check for an empty list, only for an empty
// trailing segment.
export const usePathStore = create<any>((set) => ({
    // Array of polylines. segments[segments.length - 1] is the "current" one
    // being edited. A point shape is { x, y, z }.
    segments: [[]],

    // Active biome id (from path-biomes-store). null = no biome selected.
    activeBiomeId: null,

    // Width override from the panel — if non-null, takes precedence over the
    // biome's widthCells.
    widthCellsOverride: null, // number | null

    // Border thickness override (in cells). If non-null, takes precedence over
    // the biome's borderCells (default 1). The border eats into the main area,
    // so a thicker border narrows the main strip.
    borderCellsOverride: null, // number | null

    // Submain stipple density inside the main band. 0..1 — 0 means never paint
    // submain (pure main); 1 means always paint submain. Default 0.25.
    submainMixRate: 0.25,

    // Subborder density on the outermost ring. 0..1 — controls how often the
    // subborder pixel is painted (vs. leaving the existing terrain). 0.5 = half.
    subborderRate: 0.5,

    // Wobble: perpendicular meander applied via smooth value noise on the
    // sampling position. 0 = perfectly straight polyline segments, 1 = strong
    // wandering (peak displacement ≈ 1.5× core half-width).
    noiseAmount: 0,

    // Carve terrain along the corridor on Apply. When true, vertex heights are
    // blended toward the interpolated anchor Y at the closest segment, so the
    // road sits IN the terrain (cuts hills, fills shallow dips) instead of
    // just being painted over whatever topology is there.
    carveTerrain: false,

    // Preview cache from the last preview() call:
    //   { vertexCount, regionsTouched: [keys] }
    preview: null,

    busy: false,

    addPoint: (p) =>
        set((s) => {
            const next = s.segments.slice();
            const lastIdx = next.length - 1;
            next[lastIdx] = [...next[lastIdx], p];
            return { segments: next, preview: null };
        }),

    // Close the current segment and open a fresh empty one. No-op if the
    // current segment is empty (user pressed Enter without dropping a point).
    finishSegment: () =>
        set((s) => {
            const last = s.segments[s.segments.length - 1];
            if (last.length === 0) return s;
            return { segments: [...s.segments, []], preview: null };
        }),

    // Retire the last point. If the current segment has points, pop one. If
    // it's empty and there's a previous segment, drop the trailing empty so
    // the previous one becomes the "open" segment again — keeps Undo intuitive
    // when the user pressed Enter then changed their mind.
    removeLastPoint: () =>
        set((s) => {
            const next = s.segments.slice();
            let lastIdx = next.length - 1;
            if (next[lastIdx].length === 0 && next.length > 1) {
                next.pop();
                lastIdx = next.length - 1;
            }
            if (next[lastIdx].length > 0) {
                next[lastIdx] = next[lastIdx].slice(0, -1);
            }
            return { segments: next, preview: null };
        }),

    clearPoints: () => set({ segments: [[]], preview: null }),

    setActiveBiomeId: (id) => set({ activeBiomeId: id, preview: null }),

    setWidthOverride: (cells) => set({ widthCellsOverride: cells, preview: null }),
    setBorderOverride: (cells) => set({ borderCellsOverride: cells, preview: null }),
    setSubmainMixRate: (rate) => set({ submainMixRate: rate, preview: null }),
    setSubborderRate: (rate) => set({ subborderRate: rate, preview: null }),
    setNoiseAmount: (amount) => set({ noiseAmount: amount, preview: null }),
    setCarveTerrain: (carve) => set({ carveTerrain: carve, preview: null }),

    setPreview: (preview) => set({ preview }),
    setBusy: (busy) => set({ busy }),
}));
