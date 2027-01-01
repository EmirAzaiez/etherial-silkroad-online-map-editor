// @ts-nocheck
import { create } from 'zustand';

/**
 * Water tool UI state.
 * Written by water-tool.js, read by WaterModeSection.jsx.
 * Slider values written by React, read by tool via getState().
 */
export const useWaterStore = create<any>((set) => ({
    selectionCount: 0,
    waterHeight: null, // null when no selection, number when selected
    waveBitA: false, // bit 0 — null = mixed across selection, true/false = uniform
    waveBitB: false, // bit 1 — null = mixed across selection, true/false = uniform
    brushSize: 1,
    showHeightControl: false,

    setSelectionCount: (n) => set({ selectionCount: n }),
    setWaterHeight: (h) => set({ waterHeight: h }),
    setWaveBits: (a, b) => set({ waveBitA: a, waveBitB: b }),
    setBrushSize: (s) => set({ brushSize: s }),
    setShowHeightControl: (v) => set({ showHeightControl: v }),
}));
