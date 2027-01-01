// @ts-nocheck
import { create } from 'zustand';

/**
 * Environment tool UI state.
 * Written by env-tool.js, read by EnvEditSection.jsx.
 */
export const useEnvStore = create<any>((set) => ({
    selectionCount: 0,
    currentProfile: '', // display string e.g. "Profile 3 — Desert"
    brushSize: 1,
    labelsVisible: false,
    profiles: [], // [{ id, name, selected }] for the profile list

    setSelectionCount: (n) => set({ selectionCount: n }),
    setCurrentProfile: (s) => set({ currentProfile: s }),
    setBrushSize: (s) => set({ brushSize: s }),
    setLabelsVisible: (v) => set({ labelsVisible: v }),
    setProfiles: (p) => set({ profiles: p }),
}));
