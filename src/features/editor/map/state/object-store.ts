// @ts-nocheck
import { create } from 'zustand';

/**
 * Object tool UI state.
 * Written by object-tool.js (selection, position sync, gizmo),
 * read by ObjectEditorPanel.jsx and ObjectToolsSection.jsx.
 */
export const useObjectStore = create<any>((set) => ({
    // ─── Selection Display ───
    selected: false,
    objID: 0,
    uid: 0,
    regionID: 0,
    short0: 0,
    regionKey: '',
    extraInfo: '',
    objPath: '',
    isStatic: false,
    isBig: false,
    isStruct: false,
    lodGroup: 2,

    // ─── Position ───
    posX: 0,
    posY: 0,
    posZ: 0,
    sliderXMin: -5000,
    sliderXMax: 5000,
    sliderYMin: -2000,
    sliderYMax: 5000,
    sliderZMin: -5000,
    sliderZMax: 5000,

    // ─── Rotation ───
    rotYaw: 0,

    // ─── Gizmo ───
    gizmoMode: 'off', // 'off' | 'translate' | 'rotate'

    // ─── Multi-select ───
    multiMode: false,
    multiCount: 0,
    multiGizmoMode: 'translate', // 'off' | 'translate' | 'rotate' — move by default

    // ─── Stick to Ground ───
    stickToGround: false,

    // ─── Setters ───
    setSelected: (v) => set({ selected: v }),
    setGizmoMode: (m) => set({ gizmoMode: m }),
    setStickToGround: (v) => set({ stickToGround: v }),
    setIsStatic: (v) => set({ isStatic: v }),

    // Bulk update — used by syncEditorFields / selectObject for high-frequency updates
    syncFields: (data) => set(data),
}));
