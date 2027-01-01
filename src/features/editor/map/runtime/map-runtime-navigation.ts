// @ts-nocheck

const REGION_WORLD_SIZE = 1920;

export function createMapRuntimeNavigation({
    loader,
    camera,
    sceneCtx,
    loadingOverlay,
    setStatus,
    getLoadRadius,
    setNavPosition,
    getMinimap,
    refreshLoadedRegionState,
}) {
    function cameraToRegion() {
        if (!loader.mapInfo) return null;
        const cx = loader.getCenterX();
        const cy = loader.getCenterY();
        return {
            x: Math.round(-camera.position.x / REGION_WORLD_SIZE) + cx,
            y: Math.round(camera.position.z / REGION_WORLD_SIZE) + cy,
        };
    }

    function syncMinimapCameraRegion() {
        if (!loader.mapInfo) return;
        const reg = cameraToRegion();
        if (!reg) return;
        getMinimap()?.setCameraRegion(reg.x, reg.y);
    }

    async function teleportToRegion(x, y) {
        setNavPosition(x, y);

        loadingOverlay.classList.remove('hidden');
        loadingOverlay.textContent = `Teleporting to (${x}, ${y})...`;
        setStatus(`Teleporting to (${x}, ${y})...`);

        const worldX = -(x - loader.getCenterX()) * REGION_WORLD_SIZE;
        const worldZ = (y - loader.getCenterY()) * REGION_WORLD_SIZE;

        camera.position.set(worldX, 3000, worldZ + 4000);
        camera.lookAt(worldX, 0, worldZ);

        sceneCtx.orbitControls.target.set(worldX, 0, worldZ);
        sceneCtx.orbitControls.update();
        sceneCtx.flyControls.euler.setFromQuaternion(camera.quaternion);

        const radius = getLoadRadius();
        await loader.loadRegionsAround(x, y, radius);
        loader.unloadFarRegions(x, y, radius + 6);

        getMinimap()?.setCameraRegion(x, y);
        refreshLoadedRegionState();

        loadingOverlay.classList.add('hidden');
        setStatus(`Region (${x}, ${y}) - ${loader.loadedRegions.size} regions loaded`);
    }

    return {
        cameraToRegion,
        syncMinimapCameraRegion,
        teleportToRegion,
    };
}
