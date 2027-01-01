// @ts-nocheck
import { serializeTile2D } from '@/shared/game/parsers/tile2d';
import { joinPath, writeBinary, ensureDir } from '@/shared/game/engine/fs';
import { encodeTextFile } from '@/shared/game/parsers/text-codec';

export function createTerrainToolGrassController({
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
}) {
    function showGrassEditor() {
        if (!loader.tile2dTable) {
            setStatus('Load a map first');
            return;
        }
        const entry = loader.tile2dTable[getActiveTextureId()];
        if (!entry) {
            setStatus('No texture selected');
            return;
        }

        state.grassEditorEntry = entry;
        terrainModalStore.getState().openGrassEditor({
            textureId: entry.id,
            textureFilename: entry.filename,
            entries: parseGrassString(entry.grass),
        });
    }

    function closeGrassEditor() {
        state.grassEditorEntry = null;
        terrainModalStore.getState().closeObjectPicker();
        terrainModalStore.getState().closeGrassEditor();
    }

    function openGrassObjectPicker() {
        terrainModalStore.getState().openObjectPicker('grass-editor', 'grass');
    }

    function appendGrassEditorEntry() {
        const { grassEditor, patchGrassEditor, closeObjectPicker } = terrainModalStore.getState();
        if (grassEditor.pickedObjectId === null) return;

        patchGrassEditor({
            entries: [...grassEditor.entries, { id: grassEditor.pickedObjectId, count: grassEditor.count }],
            pickedObjectId: null,
            pickedObjectLabel: 'Select object...',
        });
        closeObjectPicker();
    }

    function removeGrassEditorEntry(index) {
        const { grassEditor, patchGrassEditor } = terrainModalStore.getState();
        patchGrassEditor({
            entries: grassEditor.entries.filter((_, entryIndex) => entryIndex !== index),
        });
    }

    async function saveGrassEditor() {
        if (!state.grassEditorEntry) return;

        const { grassEditor, patchGrassEditor } = terrainModalStore.getState();
        patchGrassEditor({ saving: true });

        try {
            state.grassEditorEntry.grass = serializeGrass(grassEditor.entries);

            // Written back in the encoding the loader read it in (EUC-KR / UTF-16).
            const tile2dBytes = encodeTextFile(serializeTile2D(loader.tile2dTable), loader.textFileFormats?.tile2d);
            const tile2dPath = joinPath(loader.mapDirPath, 'tile2d.ifo');
            await writeBinary(tile2dPath, tile2dBytes);
            await writeBinary(joinPath(loader.dataDirPath, 'navmesh', 'tile2d.ifo'), tile2dBytes);
            try {
                const srDir = joinPath(loader.rootDirPath, 'SR_GameServer', 'Data', 'navmesh');
                await ensureDir(srDir);
                await writeBinary(joinPath(srDir, 'tile2d.ifo'), tile2dBytes);
            } catch {
                // ignore missing SR_GameServer
            }

            updateActiveTexturePreview();
            populateTexGrid(terrainStore.getState().texGridFilter);
            setStatus(`Grass updated for texture ${state.grassEditorEntry.id}`);
            closeGrassEditor();
        } catch (err) {
            patchGrassEditor({ saving: false });
            setStatus(`Grass save failed: ${err.message}`);
        }
    }

    function confirmTerrainObjectPick(objID) {
        if (objID === null || objID === undefined) return;

        const modalState = terrainModalStore.getState();
        if (modalState.objectPickerContext === 'add-texture-grass') {
            modalState.patchAddTexture({
                pickedObjectId: objID,
                pickedObjectLabel: getObjectPickerLabel(objID),
            });
        } else if (modalState.objectPickerContext === 'grass-editor') {
            modalState.patchGrassEditor({
                pickedObjectId: objID,
                pickedObjectLabel: getObjectPickerLabel(objID),
            });
        }

        modalState.closeObjectPicker();
    }

    function disposeGrassEditor() {
        closeGrassEditor();
    }

    return {
        showGrassEditor,
        closeGrassEditor,
        openGrassObjectPicker,
        appendGrassEditorEntry,
        removeGrassEditorEntry,
        saveGrassEditor,
        confirmTerrainObjectPick,
        disposeGrassEditor,
    };
}
