// @ts-nocheck
import { create } from 'zustand';

function createAbortError() {
    return new DOMException('Startup modal cancelled', 'AbortError');
}

export const useMapRuntimeModalStore = create<any>((set, get) => ({
    startupConfigRequest: null,
    importHeightmapRequest: null,

    openStartupConfig: (request) => {
        const existing = get().startupConfigRequest;
        if (existing?.onCancel) {
            existing.onCancel(createAbortError());
        }
        set({ startupConfigRequest: request });
    },

    confirmStartupConfig: (value) => {
        const request = get().startupConfigRequest;
        set({ startupConfigRequest: null });
        request?.onConfirm?.(value);
    },

    cancelStartupConfig: (error = createAbortError()) => {
        const request = get().startupConfigRequest;
        set({ startupConfigRequest: null });
        request?.onCancel?.(error);
    },

    openImportHeightmap: (request) => {
        const existing = get().importHeightmapRequest;
        if (existing?.onCancel) {
            existing.onCancel(null);
        }
        set({ importHeightmapRequest: request });
    },

    confirmImportHeightmap: (value) => {
        const request = get().importHeightmapRequest;
        set({ importHeightmapRequest: null });
        request?.onConfirm?.(value);
    },

    cancelImportHeightmap: (value = null) => {
        const request = get().importHeightmapRequest;
        set({ importHeightmapRequest: null });
        request?.onCancel?.(value);
    },
}));
