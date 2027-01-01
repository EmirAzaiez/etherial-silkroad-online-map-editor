// @ts-nocheck
import { updateMapRuntimeDebugPanel } from '@/features/editor/map/runtime/map-runtime-status';

export function createMapRuntimeDebugPanelUpdater({ loader, camera, getBlockAt, regionSize }) {
    return function updateDebugPanel() {
        updateMapRuntimeDebugPanel({
            loader,
            camera,
            getBlockAt,
            REGION_SIZE: regionSize,
        });
    };
}

export async function loadMapRuntimeWalkCharacterIntoControls(loader, sceneCtx) {
    const { loadMapRuntimeWalkCharacter } = await import('@/features/editor/map/runtime/map-runtime-character-loader');
    await loadMapRuntimeWalkCharacter(loader, sceneCtx.walkControls);
}

export function disposeMapRuntimeSession({ toolManager, debugGridController, sceneCtx, compass, renderer, loader, stopFpsLoop }) {
    stopFpsLoop?.();
    toolManager.deactivate();
    debugGridController?.clear();
    sceneCtx.setOnBeforeRender(null);
    sceneCtx.stop();
    sceneCtx.flyControls.dispose();
    sceneCtx.walkControls.dispose();
    sceneCtx.orbitControls?.dispose?.();
    compass.dispose();
    renderer.dispose();
    loader.scene = null;
    if (loader.objectLoader) loader.objectLoader.scene = null;
}
