// @ts-nocheck
import { create } from 'zustand';

/**
 * NavMesh tool UI state.
 * Written by navmesh-tool.js, read by NavmeshEditSection.jsx.
 */
export const useNavmeshStore = create<any>((set) => ({
    paintMode: 'walkable', // 'walkable' | 'blocked' | 'forced'
    brushRadius: 3,

    setPaintMode: (m) => set({ paintMode: m }),
    setBrushRadius: (r) => set({ brushRadius: r }),
}));
