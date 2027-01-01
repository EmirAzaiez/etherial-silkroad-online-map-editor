// @ts-nocheck
import { EditorNavSource } from '@/shared/game/nvm/nav-runtime-source';

export function installMapRuntimeRenderLoop({
    toolManager,
    sceneCtx,
    getTerrainMeshes,
    loader,
    isDebugGridEnabled,
    setStatus,
    updateDebugGrid,
    raycast,
    applyEnvironment,
    compass,
    camera,
    scene,
    renderer,
    updateSkybox,
    animateSkybox,
    updateParticles,
    updateUVAnimations,
    mapRuntimeActions,
}) {
    toolManager.setActive('object');
    sceneCtx.flyControls.terrainMeshes = getTerrainMeshes;
    sceneCtx.walkControls.terrainMeshes = getTerrainMeshes;
    // Walk mode moves through the game server's navigation runtime where a .nvm is loaded.
    sceneCtx.walkControls.navSource = new EditorNavSource(loader);

    sceneCtx.flyControls.onDebugPick = (sprite) => {
        if (!isDebugGridEnabled() || !loader.mapInfo) return;
        const { regionX, regionY } = sprite.userData;
        const wasActive = loader.mapInfo.hasRegion(regionX, regionY);
        loader.mapInfo.setRegionActive(regionX, regionY, !wasActive);
        loader.markRegionMfoChanged(regionX, regionY);
        const state = wasActive ? 'OFF' : 'ON';
        setStatus(`Region ${regionY}/${regionX} MFO: ${state}`);
        updateDebugGrid();
    };

    sceneCtx.setOnBeforeRender((delta) => {
        raycast.advanceFrame();
        toolManager.update(delta);
        applyEnvironment();
        compass.update(camera);
        updateSkybox(camera);
        animateSkybox(delta);
        updateParticles(scene, delta, camera, renderer);
        updateUVAnimations(delta);
        mapRuntimeActions.tick(delta);
    });
}
