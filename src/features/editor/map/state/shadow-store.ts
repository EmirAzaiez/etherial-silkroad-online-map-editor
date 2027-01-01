// @ts-nocheck
import { create } from 'zustand';

/**
 * Shadow tool UI state.
 * Written by shadow-tool, read by ShadowBrushSection.jsx.
 *
 * brushAction:
 *   'paint'   — darken tiles (push lightmap96 toward 0x00) with radial falloff
 *   'erase'   — lighten tiles (push toward 0xFF) with radial falloff
 *   'smooth'  — 3×3 average around each touched tile
 *   'fill'    — fills the whole region under the cursor in one click
 */
export const useShadowStore = create<any>((set) => ({
    brushAction: 'paint', // 'paint' | 'erase' | 'smooth' | 'fill'

    radius: 4,           // tile radius (1..20)
    strength: 60,        // 1..100 (% applied per stroke tick)
    fillValue: 'shadow', // 'shadow' (0x00) | 'lit' (0xFF) — only used by 'fill'

    setBrushAction: (a) => set({ brushAction: a }),
    setRadius: (r) => set({ radius: r }),
    setStrength: (s) => set({ strength: s }),
    setFillValue: (v) => set({ fillValue: v }),
}));
