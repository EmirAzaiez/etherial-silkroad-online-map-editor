// @ts-nocheck
import { useMapAuxEditorStore } from '@/features/editor/map/state/map-aux-editor-store';

export function createMapRuntimeAuxEditorActions({ loader, renderer, store, getMinimap }) {
    function openWorldEditorAction() {
        const minimap = getMinimap();
        if (!minimap) return;

        const memoryData = {
            loaded: new Set([...loader.loadedRegions.keys()]),
            preserved: new Set([...loader._preservedRegions.keys()]),
        };

        useMapAuxEditorStore.getState().openWorldEditor({
            loader,
            mapInfo: loader.mapInfo,
            compositeImage: minimap._compositeImage,
            minimap,
            fileData: minimap.fileData,
            onClose: () => minimap.draw(),
            memoryData,
            renderer,
            onMinimapRefresh: (tiles) => minimap.refreshTiles(tiles),
        });
    }

    function openRefRegionEditorAction() {
        useMapAuxEditorStore.getState().openRefRegionEditor({ loader });
    }

    function openRegionSoundEditorAction() {
        useMapAuxEditorStore.getState().openRegionSoundEditor({ loader });
    }

    function openMusicEditorAction() {
        useMapAuxEditorStore.getState().openMusicEditor({ loader });
    }

    function openResourceEditorAction() {
        (
            store.navigate ||
            ((path) => {
                window.location.href = path;
            })
        )('/editor/resource');
    }

    return {
        openMusicEditorAction,
        openRefRegionEditorAction,
        openRegionSoundEditorAction,
        openResourceEditorAction,
        openWorldEditorAction,
    };
}
