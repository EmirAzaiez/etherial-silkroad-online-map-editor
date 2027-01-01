// @ts-nocheck
import { useMapRuntimeModalStore } from '@/features/editor/map/state/map-runtime-modal-store';

function createAbortError() {
    return new DOMException('Startup modal cancelled', 'AbortError');
}

export function showStartupConfig(mapInfo, loader, onCancelSetter) {
    return new Promise((resolve, reject) => {
        const cleanup = () => onCancelSetter?.(null);

        useMapRuntimeModalStore.getState().openStartupConfig({
            mapInfo,
            loader,
            onConfirm: (value) => {
                cleanup();
                resolve(value);
            },
            onCancel: (error) => {
                cleanup();
                reject(error || createAbortError());
            },
        });

        onCancelSetter?.(() => {
            useMapRuntimeModalStore.getState().cancelStartupConfig(createAbortError());
        });
    });
}

export function showImportHeightmapModal(currentX, currentY) {
    return new Promise((resolve) => {
        useMapRuntimeModalStore.getState().openImportHeightmap({
            currentX,
            currentY,
            onConfirm: (value) => resolve(value),
            onCancel: (value) => resolve(value ?? null),
        });
    });
}
