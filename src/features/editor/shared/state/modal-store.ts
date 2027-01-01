// @ts-nocheck
import { create } from 'zustand';

/**
 * Modal state store.
 * Tools open modals by calling openModal(name, props).
 * React ModalManager component renders the active modal.
 */
export const useModalStore = create<any>((set) => ({
    activeModal: null, // 'delete-object' | 'add-object' | 'teleport' | 'startup' | ...
    modalProps: {}, // arbitrary data passed to the modal component

    openModal: (name, props = {}) => set({ activeModal: name, modalProps: props }),
    closeModal: () => set({ activeModal: null, modalProps: {} }),
}));
