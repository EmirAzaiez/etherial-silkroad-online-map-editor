// @ts-nocheck
import { create } from 'zustand';

function createAddTextureState() {
    return {
        name: '',
        tileType: '',
        previewUrl: null,
        previewSizeText: '',
        error: '',
        imageReady: false,
        saving: false,
        grassEntries: [],
        pickedObjectId: null,
        pickedObjectLabel: 'Select object...',
        grassCount: 10,
    };
}

function createGrassEditorState() {
    return {
        textureId: null,
        textureFilename: '',
        entries: [],
        pickedObjectId: null,
        pickedObjectLabel: 'Select object...',
        count: 10,
        saving: false,
    };
}

export const useTerrainModalStore = create<any>((set) => ({
    addTextureOpen: false,
    addTexture: createAddTextureState(),

    grassEditorOpen: false,
    grassEditor: createGrassEditorState(),

    objectPickerOpen: false,
    objectPickerContext: null,
    objectPickerSearch: '',

    openAddTexture: (nextState = {}) =>
        set({
            addTextureOpen: true,
            addTexture: { ...createAddTextureState(), ...nextState },
        }),
    patchAddTexture: (patch) =>
        set((state) => ({
            addTexture: { ...state.addTexture, ...patch },
        })),
    closeAddTexture: () =>
        set({
            addTextureOpen: false,
            addTexture: createAddTextureState(),
        }),

    openGrassEditor: (nextState = {}) =>
        set({
            grassEditorOpen: true,
            grassEditor: { ...createGrassEditorState(), ...nextState },
        }),
    patchGrassEditor: (patch) =>
        set((state) => ({
            grassEditor: { ...state.grassEditor, ...patch },
        })),
    closeGrassEditor: () =>
        set({
            grassEditorOpen: false,
            grassEditor: createGrassEditorState(),
        }),

    openObjectPicker: (context, search = '') =>
        set({
            objectPickerOpen: true,
            objectPickerContext: context,
            objectPickerSearch: search,
        }),
    setObjectPickerSearch: (value) => set({ objectPickerSearch: value }),
    closeObjectPicker: () =>
        set({
            objectPickerOpen: false,
            objectPickerContext: null,
            objectPickerSearch: '',
        }),

    reset: () =>
        set({
            addTextureOpen: false,
            addTexture: createAddTextureState(),
            grassEditorOpen: false,
            grassEditor: createGrassEditorState(),
            objectPickerOpen: false,
            objectPickerContext: null,
            objectPickerSearch: '',
        }),
}));
