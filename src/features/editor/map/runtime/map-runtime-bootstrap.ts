// @ts-nocheck
import { createScene } from '@/shared/game/engine/scene';
import { MapLoader } from '@/shared/game/engine/loader';
import { Compass } from '@/features/editor/map/runtime/compass';
import { createMapRuntimeLoadingOverlayBridge } from '@/features/editor/map/runtime/map-runtime-view-helpers';

export function createMapRuntimeBootstrap({
    getContainer,
    existingLoader,
    projectStore,
    store,
    viewportCanvas,
    compassCanvas,
}) {
    if (!viewportCanvas) throw new Error('Map runtime bootstrap requires a React-owned viewport canvas.');
    if (!compassCanvas) throw new Error('Map runtime bootstrap requires a React-owned compass canvas.');

    const canvas = viewportCanvas;
    canvas.id = 'viewport';

    const loadingOverlay = createMapRuntimeLoadingOverlayBridge();
    const sceneCtx = createScene(canvas);
    const { scene, camera, animate, renderer, setCameraMode, getCameraMode, ambientLight, dirLight, hemiLight } =
        sceneCtx;

    store.setSceneCtx(sceneCtx);
    store.setCanvas(canvas);
    store.setCameraMode(getCameraMode());

    function resizeRenderer() {
        const container = getContainer();
        const width = container ? container.clientWidth : window.innerWidth;
        const height = container ? container.clientHeight : window.innerHeight;
        renderer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
    }

    resizeRenderer();

    const compass = new Compass(compassCanvas);
    animate();

    const loader = existingLoader || new MapLoader(scene);
    if (existingLoader) {
        loader.scene = scene;
        loader.objectLoader.scene = scene;
    }

    window.mapLoader = loader;
    projectStore.setLoader(loader);
    store.setLoader(loader);

    return {
        canvas,
        loadingOverlay,
        sceneCtx,
        scene,
        camera,
        renderer,
        setCameraMode,
        getCameraMode,
        ambientLight,
        dirLight,
        hemiLight,
        resizeRenderer,
        compass,
        loader,
    };
}
