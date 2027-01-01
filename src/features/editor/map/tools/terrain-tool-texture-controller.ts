// @ts-nocheck
import { serializeTile2D, TILE_TYPES } from '@/shared/game/parsers/tile2d';
import { createTerrainToolAddTextureController } from '@/features/editor/map/tools/terrain-tool-add-texture-controller';
import { createTerrainToolGrassController } from '@/features/editor/map/tools/terrain-tool-grass-controller';

export function createTerrainToolTextureController(deps) {
    const { loader, terrainStore, terrainModalStore, setStatus } = deps;

    let activeTextureID = 1;
    let textureMRU = JSON.parse(localStorage.getItem('sro_textureMRU') || '[1]');
    if (!Array.isArray(textureMRU) || textureMRU.length === 0) textureMRU = [1];

    const state = {
        texGridSearchTimer: null,
        addTextureLoadedRGBA: null,
        addTextureWidth: 0,
        addTextureHeight: 0,
        addTexturePreviewUrl: null,
        addTextureLoadToken: 0,
        grassEditorEntry: null,
    };

    terrainStore.getState().setActiveTextureID(activeTextureID);
    terrainStore.getState().setTextureMRU([...textureMRU]);

    function getActiveTextureId() {
        return activeTextureID;
    }

    function getTextureMRU() {
        return textureMRU;
    }

    function getDefaultTileType() {
        return `0x${TILE_TYPES[0].value.toString(16).toUpperCase().padStart(8, '0')}`;
    }

    function getObjectPickerLabel(objID) {
        const objName = loader.objectLoader?.objectInfoMap?.get(objID)?.path?.split('/').pop() || '';
        return `${objID}${objName ? ` (${objName})` : ''}`;
    }

    function parseGrassString(s) {
        if (!s) return [];
        const result = [];
        const re = /\{(\d+),(\d+)\}/g;
        let match;
        while ((match = re.exec(s)) !== null) {
            result.push({ id: parseInt(match[1]), count: parseInt(match[2]) });
        }
        return result;
    }

    function serializeGrass(grassArr) {
        if (!grassArr || grassArr.length === 0) return '';
        return grassArr.map((grass) => `{${grass.id},${grass.count}}`).join(' ');
    }

    function textureMRUPush(id) {
        textureMRU = [id, ...textureMRU.filter((existingId) => existingId !== id)];
        if (textureMRU.length > 9) textureMRU.length = 9;
        localStorage.setItem('sro_textureMRU', JSON.stringify(textureMRU));
        terrainStore.getState().setTextureMRU([...textureMRU]);
    }

    function updateActiveTexturePreview() {
        const terrainState = terrainStore.getState();
        const entry = loader.tile2dTable?.[activeTextureID];
        const grassArr = entry ? parseGrassString(entry.grass) : [];
        const grassText =
            grassArr.length > 0
                ? ` | Grass: ${grassArr.map((grass) => `${grass.id}\u00d7${grass.count}`).join(', ')}`
                : '';
        terrainState.setActiveTextureID(activeTextureID);
        terrainState.setTextureMRU([...textureMRU]);
        terrainState.setActiveTexLabel(`ID: ${activeTextureID}${grassText}`);
    }

    function setActiveTexture(id) {
        activeTextureID = id;
        textureMRUPush(id);
        updateActiveTexturePreview();
    }

    function populateTexGrid(filter = '') {
        const terrainState = terrainStore.getState();
        if (!loader.tile2dTable) {
            terrainState.setTexGridEntries([]);
            return;
        }

        const filterLower = filter.toLowerCase();
        const entries = [];

        for (let i = 0; i < loader.tile2dTable.length; i++) {
            const entry = loader.tile2dTable[i];
            if (!entry) continue;
            if (filterLower) {
                const idStr = String(entry.id);
                const nameStr = entry.filename.toLowerCase();
                if (!idStr.includes(filterLower) && !nameStr.includes(filterLower)) continue;
            }
            entries.push({
                id: entry.id,
                filename: entry.filename,
            });
        }

        terrainState.setTexGridEntries(entries);
        terrainState.setTexGridPopulated(true);
    }

    function filterTexGrid(value) {
        terrainStore.getState().setTexGridFilter(value);
        clearTimeout(state.texGridSearchTimer);
        state.texGridSearchTimer = setTimeout(() => populateTexGrid(value), 200);
    }

    const addTextureController = createTerrainToolAddTextureController({
        state,
        loader,
        terrainStore,
        terrainModalStore,
        setStatus,
        getDefaultTileType,
        serializeGrass,
        populateTexGrid,
        updateActiveTexturePreview,
    });
    const grassController = createTerrainToolGrassController({
        state,
        loader,
        terrainStore,
        terrainModalStore,
        setStatus,
        getActiveTextureId,
        parseGrassString,
        serializeGrass,
        getObjectPickerLabel,
        updateActiveTexturePreview,
        populateTexGrid,
    });

    function dispose() {
        clearTimeout(state.texGridSearchTimer);
        state.texGridSearchTimer = null;
        addTextureController.disposeAddTexture();
        grassController.disposeGrassEditor();
    }

    return {
        getActiveTextureId,
        getTextureMRU,
        setActiveTexture,
        updateActiveTexturePreview,
        populateTexGrid,
        filterTexGrid,
        showAddTextureModal: addTextureController.showAddTextureModal,
        closeAddTextureModal: addTextureController.closeAddTextureModal,
        loadAddTextureFile: addTextureController.loadAddTextureFile,
        openAddTextureGrassPicker: addTextureController.openAddTextureGrassPicker,
        appendAddTextureGrass: addTextureController.appendAddTextureGrass,
        removeAddTextureGrass: addTextureController.removeAddTextureGrass,
        confirmAddTexture: addTextureController.confirmAddTexture,
        showGrassEditor: grassController.showGrassEditor,
        closeGrassEditor: grassController.closeGrassEditor,
        openGrassObjectPicker: grassController.openGrassObjectPicker,
        appendGrassEditorEntry: grassController.appendGrassEditorEntry,
        removeGrassEditorEntry: grassController.removeGrassEditorEntry,
        saveGrassEditor: grassController.saveGrassEditor,
        confirmTerrainObjectPick: grassController.confirmTerrainObjectPick,
        dispose,
    };
}
