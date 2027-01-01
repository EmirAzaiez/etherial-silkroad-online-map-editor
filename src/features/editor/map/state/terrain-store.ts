// @ts-nocheck
import { create } from 'zustand';

/**
 * Terrain tool UI state.
 * Written by terrain-tool.js, read by TerrainBrushSection.jsx.
 */
export const useTerrainStore = create<any>((set, get) => ({
    // ─── Brush Mode ───
    brushAction: 'raise', // 'raise' | 'lower' | 'equalize' | 'smooth' | 'texture'

    // ─── Height Brush (raise/lower) ───
    heightRadius: 3,
    heightStrength: 30,

    // ─── Equalize Brush ───
    eqRadius: 3,
    eqTargetHeight: 0,

    // ─── Smooth Brush ───
    smoothRadius: 3,
    smoothStrength: 50,

    // ─── Texture Brush ───
    texRadius: 3,
    activeTextureID: 1,
    textureMRU: [], // [{id, name}] most recently used textures (1-9 keys)

    // ─── Texture Grid ───
    texGridEntries: [], // [{id, name, grassCount}] populated on first texture mode entry
    texGridPopulated: false,
    texGridFilter: '',

    // ─── Active Texture Info ───
    activeTexLabel: 'ID: 1', // label shown next to preview

    // ─── Setters ───
    setBrushAction: (a) => set({ brushAction: a }),
    setHeightRadius: (r) => set({ heightRadius: r }),
    setHeightStrength: (s) => set({ heightStrength: s }),
    setEqRadius: (r) => set({ eqRadius: r }),
    setEqTargetHeight: (h) => set({ eqTargetHeight: h }),
    setSmoothRadius: (r) => set({ smoothRadius: r }),
    setSmoothStrength: (s) => set({ smoothStrength: s }),
    setTexRadius: (r) => set({ texRadius: r }),
    setActiveTextureID: (id) => set({ activeTextureID: id }),
    setTextureMRU: (mru) => set({ textureMRU: mru }),
    setTexGridEntries: (entries) => set({ texGridEntries: entries }),
    setTexGridPopulated: (v) => set({ texGridPopulated: v }),
    setTexGridFilter: (f) => set({ texGridFilter: f }),
    setActiveTexLabel: (l) => set({ activeTexLabel: l }),
}));
