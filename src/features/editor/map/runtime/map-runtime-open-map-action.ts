// @ts-nocheck
import { getRootHandle } from '@/shared/game/engine/fs';
import { loadSkybox } from '@/shared/game/engine/skybox';
import { createMinimap } from '@/features/editor/map/runtime/minimap';
import { showStartupConfig } from '@/features/editor/map/runtime/map-runtime-modals';
import { useProjectStore } from '@/features/project/state/project-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';

function updateRootDirName(loader, store) {
    const rootDirName = getRootHandle()?.name || loader.rootDirPath || 'Game data';
    useProjectStore.getState().setRootDirName(rootDirName);
    store.setRootDirName(rootDirName);
}

export function createMapRuntimeOpenMapAction({
    loader,
    scene,
    loadingOverlay,
    store,
    setStatus,
    showMapInfo,
    waitForMinimapPanelCanvas,
    loadWalkCharacter,
    getCameraMode,
    applyCameraMode,
    setEditorMode,
    debugGridController,
    onStartupModalCancelChange,
    getMinimap,
    setMinimapInstance,
    teleportToRegion,
}) {
    return async function openMapAction() {
        try {
            const overlay = loadingOverlay;
            let mapInfo;

            if (loader.mapInfo) {
                mapInfo = loader.mapInfo;
                showMapInfo(mapInfo);
                updateRootDirName(loader, store);
                setStatus(`Map loaded: ${mapInfo.activeCount} regions`);
            } else {
                setStatus('Opening map directory...');
                overlay.classList.remove('hidden');
                overlay.textContent = 'Opening directory...';

                mapInfo = await loader.openRootDirectory((fileCount, dirCount) => {
                    overlay.textContent = `Indexing Data/... ${fileCount} files, ${dirCount} dirs`;
                });

                overlay.classList.add('hidden');
                showMapInfo(mapInfo);
                updateRootDirName(loader, store);
                setStatus(`Map loaded: ${mapInfo.activeCount} regions`);
            }

            await loadWalkCharacter();

            if (loader.mapDirPath) {
                loadSkybox(scene, loader.mapDirPath).catch((error) => {
                    console.warn('[Skybox] Failed to load:', error);
                });
            }

            const config = await showStartupConfig(mapInfo, loader, (cancel) => {
                onStartupModalCancelChange?.(cancel);
            });
            onStartupModalCancelChange?.(null);

            overlay.classList.remove('hidden');
            overlay.textContent = `Loading region (${config.x}, ${config.y}) radius ${config.radius}...`;

            store.setEditorActive(true);
            store.setDebugVisible(true);
            useMapRuntimeStore.getState().setLoadRadius(config.radius);

            debugGridController?.resetModes();
            debugGridController?.activateMode('editor');
            setEditorMode('object');
            applyCameraMode(getCameraMode());

            const previousMinimap = getMinimap();
            if (previousMinimap) {
                previousMinimap.destroy();
                setMinimapInstance(null);
            }

            const minimapCanvas = await waitForMinimapPanelCanvas();
            if (!minimapCanvas) {
                throw new Error('Minimap panel did not mount in time.');
            }

            const nextMinimap = createMinimap(
                minimapCanvas,
                mapInfo,
                (regionX, regionY) => teleportToRegion(regionX, regionY),
                () => loader.scanMapFiles(),
            );

            nextMinimap._loader = loader;
            setMinimapInstance(nextMinimap);
            nextMinimap.setRootDirPath(loader.rootDirPath).catch((error) => {
                console.warn('[Minimap] Failed to load minimap textures:', error.message);
            });

            await teleportToRegion(config.x, config.y);
            useProjectStore.getState().setMapLoaded(true);
            store.setMapLoaded(true);

            loader
                .scanMapFiles()
                .then((fileData) => {
                    const minimap = getMinimap();
                    if (minimap) minimap.setFileData(fileData);
                })
                .catch((error) => {
                    console.warn('[Scan] File scan failed:', error.message);
                });
        } catch (error) {
            onStartupModalCancelChange?.(null);
            if (error?.name === 'AbortError') return;
            console.error(error);
            setStatus(`Error: ${error.message}`);
        }
    };
}
