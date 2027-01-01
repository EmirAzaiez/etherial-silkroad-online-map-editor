// @ts-nocheck
import { useRegionObjectListStore } from '@/features/editor/map/state/region-object-list-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';

function refreshRegionObjectList(loader) {
    const listStore = useRegionObjectListStore.getState();
    if (!listStore.visible || !listStore.regionKey) return;
    const o2Data = loader.objectLoader.regionO2Data.get(listStore.regionKey);
    if (!o2Data) return;
    const seen = new Set();
    const objects = [];
    for (const entry of o2Data.entries) {
        const key = `${entry.regionID}_${entry.uid}_${entry.objID}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const info = loader.objectLoader.objectInfoMap.get(entry.objID);
        objects.push({
            objID: entry.objID,
            uid: entry.uid,
            regionID: entry.regionID,
            short0: entry.short0,
            path: info?.path ?? '?',
            position: { x: entry.position.x, y: entry.position.y, z: entry.position.z },
            yaw: entry.yaw,
            isStatic: entry.isStatic !== 0,
            isBig: entry.isBig,
            isStruct: entry.isStruct,
            lodGroup: entry.lodGroup,
        });
    }
    useRegionObjectListStore.getState().show(listStore.regionKey, objects);
}

export function registerMapRuntimeToolApis({
    store,
    loader,
    waterTool,
    navmeshTool,
    envTool,
    terrainTool,
    objectTool,
    spawnTool,
    teleportTool,
    shadowTool,
    regionTool,
    composeTool,
    pathTool,
    biomeTool,
}) {
    store.registerToolAPI('water', {
        applyWaterType: (type) => waterTool.applyWaterType(type),
        applyWaterWaveBit: (bit, on) => waterTool.applyWaterWaveBit(bit, on),
        levelWaterHeight: () => waterTool.levelWaterHeight(),
        adjustWaterHeight: (delta) => waterTool.adjustWaterHeight(delta),
        setWaterHeight: (height) => waterTool.setWaterHeight(height),
        toggleObjectsHidden: () => waterTool.toggleObjectsHidden(),
    });

    store.registerToolAPI('navmesh', {
        setPaintMode: (mode) => navmeshTool.setPaintMode(mode),
        toggleObjectsHidden: () => navmeshTool.toggleObjectsHidden(),
        regenerateAllNVMs: () => {
            const actions = useMapRuntimeStore.getState().runtimeActions;
            actions?.regenerateAllNVMs?.();
        },
    });

    store.registerToolAPI('env', {
        selectProfile: (id) => envTool.selectProfile(id),
        applyProfile: () => envTool.applyProfile(),
        clearSelection: () => envTool.clearSelection(),
        setLabelsVisible: (visible) => envTool.setLabelsVisible(visible),
        toggleObjectsHidden: () => envTool.toggleObjectsHidden(),
        populateProfiles: () => envTool.populateProfiles?.(),
    });

    store.registerToolAPI('terrain', {
        onBrushModeChange: (mode) => terrainTool.onBrushModeChange(mode),
        selectTexture: (id) => terrainTool.selectTexture(id),
        showAddTextureModal: () => terrainTool.showAddTextureModal(),
        closeAddTextureModal: () => terrainTool.closeAddTextureModal(),
        loadAddTextureFile: (file) => terrainTool.loadAddTextureFile(file),
        openAddTextureGrassPicker: () => terrainTool.openAddTextureGrassPicker(),
        appendAddTextureGrass: () => terrainTool.appendAddTextureGrass(),
        removeAddTextureGrass: (index) => terrainTool.removeAddTextureGrass(index),
        confirmAddTexture: () => terrainTool.confirmAddTexture(),
        showGrassEditor: () => terrainTool.showGrassEditor(),
        closeGrassEditor: () => terrainTool.closeGrassEditor(),
        openGrassObjectPicker: () => terrainTool.openGrassObjectPicker(),
        appendGrassEditorEntry: () => terrainTool.appendGrassEditorEntry(),
        removeGrassEditorEntry: (index) => terrainTool.removeGrassEditorEntry(index),
        saveGrassEditor: () => terrainTool.saveGrassEditor(),
        confirmTerrainObjectPick: (objectId) => terrainTool.confirmTerrainObjectPick(objectId),
        filterTexGrid: (value) => terrainTool.filterTexGrid(value),
        toggleObjectsHidden: () => terrainTool.toggleObjectsHidden(),
    });

    store.registerToolAPI('object', {
        openAddObjectModal: () => objectTool.openAddObjectModal(),
        closeAddObjectModal: () => objectTool.closeAddObjectModal(),
        confirmAddObjectImport: () => {
            objectTool.confirmAddObjectImport();
            setTimeout(() => refreshRegionObjectList(loader), 300);
        },
        selectAddObject: (objID) => objectTool.selectAddObject(objID),
        setAddObjectPreviewContainer: (container) => objectTool.setAddObjectPreviewContainer(container),
        setAddObjectSearch: (value) => objectTool.setAddObjectSearch(value),
        setAddObjectFolderFilter: (filter) => objectTool.setAddObjectFolderFilter(filter),
        pushAddObjectFolder: (folder) => objectTool.pushAddObjectFolder(folder),
        toggleAddObjectCollisionOnly: () => objectTool.toggleAddObjectCollisionOnly(),
        setAddObjectScale: (scale) => objectTool.setAddObjectScale(scale),
        setAddObjectReferenceVisible: (visible) => objectTool.setAddObjectReferenceVisible(visible),
        confirmDeleteObject: () => {
            objectTool.confirmDeleteObject();
            setTimeout(() => refreshRegionObjectList(loader), 100);
        },
        deselectObject: () => objectTool.deselectObject(),
        setPosition: (axis, value) => objectTool.setPosition(axis, value),
        setRotation: (yaw) => objectTool.setRotation(yaw),
        rotateBy: (degrees) => objectTool.rotateBy(degrees),
        setGizmoMode: (mode) => objectTool.setGizmoMode(mode),
        setStatic: (checked) => objectTool.setStatic(checked),
        setBig: (checked) => objectTool.setBig(checked),
        setStruct: (checked) => objectTool.setStruct(checked),
        setLodGroup: (lod) => objectTool.setLodGroup(lod),
        stickToGround: () => objectTool.stickToGround(),
        resetPosition: () => objectTool.resetPosition(),
        cloneObject: () => {
            objectTool.cloneObject();
            setTimeout(() => refreshRegionObjectList(loader), 300);
        },
        changeObject: () => {
            objectTool.changeObject();
            setTimeout(() => refreshRegionObjectList(loader), 300);
        },
        showDeleteConfirm: () => objectTool.showDeleteConfirm(),
        setMultiMode: (on) => objectTool.setMultiMode(on),
        setMultiGizmoMode: (mode) => objectTool.setMultiGizmoMode(mode),
        clearMultiSelection: () => objectTool.clearMultiSelection(),
        multiTranslateBy: (dx, dy, dz) => objectTool.multiTranslateBy(dx, dy, dz),
        multiRotateBy: (degrees, aroundCenter) => objectTool.multiRotateBy(degrees, aroundCenter),
        multiSnapToGround: () => objectTool.multiSnapToGround(),
        multiResetTransforms: () => objectTool.multiResetTransforms(),
        showDeleteMultiConfirm: () => objectTool.showDeleteMultiConfirm(),
        confirmDeleteMulti: async () => {
            await objectTool.confirmDeleteMulti();
            setTimeout(() => refreshRegionObjectList(loader), 100);
        },
        changeMultiObjects: () => {
            objectTool.changeMultiObjects();
            setTimeout(() => refreshRegionObjectList(loader), 300);
        },
        listRegionObjects: (regionKey) => {
            const o2Data = loader.objectLoader.regionO2Data.get(regionKey);
            const seen = new Set();
            const objects = [];
            for (const entry of o2Data?.entries || []) {
                const key = `${entry.regionID}_${entry.uid}_${entry.objID}`;
                if (seen.has(key)) continue;
                seen.add(key);
                const info = loader.objectLoader.objectInfoMap.get(entry.objID);
                objects.push({
                    objID: entry.objID,
                    uid: entry.uid,
                    regionID: entry.regionID,
                    short0: entry.short0,
                    path: info?.path ?? '?',
                    position: { x: entry.position.x, y: entry.position.y, z: entry.position.z },
                    yaw: entry.yaw,
                    isStatic: entry.isStatic !== 0,
                    isBig: entry.isBig,
                    isStruct: entry.isStruct,
                    lodGroup: entry.lodGroup,
                });
            }
            useRegionObjectListStore.getState().show(regionKey, objects);
        },
        getLoadedRegionKeys: () => {
            return Array.from(loader.objectLoader.regionO2Data.keys());
        },
        selectObjectByUid: (regionKey, uid, objID, regionID) =>
            objectTool.selectObjectByUid?.(regionKey, uid, objID, regionID),
    });

    store.registerToolAPI('spawn', {
        loadSpawns: () => spawnTool.loadSpawns(),
        refreshVisuals: () => spawnTool.refreshVisuals(),
        togglePlacing: () => spawnTool.togglePlacing(),
        openObjectPicker: () => spawnTool.openObjectPicker(),
        confirmChangeObject: (objID) => spawnTool.confirmChangeObject(objID),
        confirmCreateSpawn: (objID) => spawnTool.confirmCreateSpawn(objID),
        saveNest: () => spawnTool.saveNest(),
        deleteNest: () => spawnTool.deleteNest(),
        previewRadius: (value) => spawnTool.previewRadius(value),
        previewDirection: (value) => spawnTool.previewDirection(value),
        getUnsavedState: () => spawnTool.getUnsavedState?.(),
    });

    store.registerToolAPI('shadow', {
        onBrushModeChange: (mode) => shadowTool.onBrushModeChange(mode),
    });

    store.registerToolAPI('region', {
        getCurrentRegion: () => regionTool.getCurrentRegion(),
        setBoundsVisible: (visible) => regionTool.setBoundsVisible(visible),
        beginHeightPreview: () => regionTool.beginHeightPreview(),
        setHeightDelta: (delta) => regionTool.setHeightDelta(delta),
        commitHeightPreview: () => regionTool.commitHeightPreview(),
        cancelHeightPreview: () => regionTool.cancelHeightPreview(),
        flattenHeight: (targetY) => regionTool.flattenHeight(targetY),
        fillWithWater: (type, targetY) => regionTool.fillWithWater(type, targetY),
        removeWater: () => regionTool.removeWater(),
        paintFloor: (textureID) => regionTool.paintFloor(textureID),
        clearObjects: async () => {
            await regionTool.clearObjects();
            setTimeout(() => refreshRegionObjectList(loader), 300);
        },
        setClimate: (climate) => regionTool.setClimate(climate),
        setEnv: (envID) => regionTool.setEnv(envID),
        transformRegion: (op) => regionTool.transformRegion(op),
        getMusicState: () => regionTool.getMusicState(),
        setMusic: (fileName) => regionTool.setMusic(fileName),
    });

    store.registerToolAPI('compose', {
        selectObject: (objID) => composeTool.selectObject(objID),
        removePick: (objID) => composeTool.removePick(objID),
        setPickWeight: (objID, weight) => composeTool.setPickWeight(objID, weight),
        clearPicks: () => composeTool.clearPicks(),
        addPolygonPoint: (p) => composeTool.addPolygonPoint(p),
        removeLastPolygonPoint: () => composeTool.removeLastPolygonPoint(),
        clearPolygon: () => composeTool.clearPolygon(),
        preview: async () => composeTool.preview(),
        apply: async () => {
            await composeTool.apply();
            setTimeout(() => refreshRegionObjectList(loader), 200);
        },
        clearPreview: () => composeTool.clearPreview(),
    });

    store.registerToolAPI('path', {
        clearPoints: () => pathTool.clearPoints(),
        undoLastPoint: () => pathTool.undoLastPoint(),
        finishSegment: () => pathTool.finishSegment(),
        preview: async () => pathTool.preview(),
        apply: async () => pathTool.apply(),
        clearPreview: () => pathTool.clearPreview(),
    });

    store.registerToolAPI('biome', {
        addPolygonPoint: (p) => biomeTool.addPolygonPoint(p),
        removeLastPolygonPoint: () => biomeTool.removeLastPolygonPoint(),
        clearPolygon: () => biomeTool.clearPolygon(),
        preview: async () => biomeTool.preview(),
        apply: async () => biomeTool.apply(),
        clearPreview: () => biomeTool.clearPreview(),
    });

    store.registerToolAPI('teleport', {
        loadTeleports: () => teleportTool.loadTeleports(),
        refreshVisuals: () => teleportTool.refreshVisuals(),
        togglePlacing: () => teleportTool.togglePlacing(),
        selectTeleport: (id, options) => teleportTool.selectTeleport(id, options),
        focusTeleport: (id) => teleportTool.focusTeleport(id),
        saveTeleport: () => teleportTool.saveTeleport(),
        deleteTeleport: () => teleportTool.deleteTeleport(),
        startLinkFromSelected: () => teleportTool.startLinkFromSelected(),
        cancelLinking: () => teleportTool.cancelLinking(),
        linkToTeleport: (id) => teleportTool.linkToTeleport(id),
        deleteTeleportLink: (ownerTeleportID, targetTeleportID, options) =>
            teleportTool.deleteTeleportLink(ownerTeleportID, targetTeleportID, options),
        getUnsavedState: () => teleportTool.getUnsavedState?.(),
    });
}
