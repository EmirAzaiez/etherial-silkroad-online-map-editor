// @ts-nocheck
import { disposeMapRuntimeSession } from '@/features/editor/map/runtime/map-runtime-lifecycle';

export function createMapRuntimeSessionPublicApi({
    environment,
    debugGridController,
    toolManager,
    switchWorkspace,
    workspaceController,
    runtimeBindings,
}) {
    const { canvas, resizeRenderer, compass, loader, sceneCtx, renderer, stopFpsLoop } = environment;

    function dispose() {
        disposeMapRuntimeSession({
            toolManager,
            debugGridController,
            sceneCtx,
            compass,
            renderer,
            loader,
            stopFpsLoop,
        });
    }

    return {
        canvas,
        compassCanvas: compass.canvas,
        loader,
        resizeRenderer,
        switchWorkspace,
        resetWorkspace: () => workspaceController.resetWorkspace(),
        handleGlobalKeyDown: runtimeBindings.handleGlobalKeyDown,
        handleGlobalKeyUp: runtimeBindings.handleGlobalKeyUp,
        dispose,
    };
}
