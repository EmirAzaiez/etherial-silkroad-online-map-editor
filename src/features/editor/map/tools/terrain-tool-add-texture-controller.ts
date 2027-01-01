// @ts-nocheck
import { encodeDDJ } from '@/shared/game/parsers/ddj-encoder';
import { serializeTile2D } from '@/shared/game/parsers/tile2d';
import { joinPath, writeBinary, ensureDir } from '@/shared/game/engine/fs';
import { encodeTextFile } from '@/shared/game/parsers/text-codec';
import {
    createTerrainTextureCanvas,
    loadTerrainTextureDraft,
} from '@/features/editor/map/tools/terrain-tool-image-utils';

export function createTerrainToolAddTextureController({
    state,
    loader,
    terrainStore,
    terrainModalStore,
    setStatus,
    getDefaultTileType,
    serializeGrass,
    populateTexGrid,
    updateActiveTexturePreview,
}) {
    function revokeAddTexturePreviewUrl() {
        if (state.addTexturePreviewUrl) {
            URL.revokeObjectURL(state.addTexturePreviewUrl);
            state.addTexturePreviewUrl = null;
        }
    }

    function resetAddTextureDraft() {
        revokeAddTexturePreviewUrl();
        state.addTextureLoadToken += 1;
        state.addTextureLoadedRGBA = null;
        state.addTextureWidth = 0;
        state.addTextureHeight = 0;
    }

    function showAddTextureModal() {
        resetAddTextureDraft();
        terrainModalStore.getState().openAddTexture({
            tileType: getDefaultTileType(),
        });
    }

    function closeAddTextureModal() {
        resetAddTextureDraft();
        terrainModalStore.getState().closeObjectPicker();
        terrainModalStore.getState().closeAddTexture();
    }

    async function loadAddTextureFile(file) {
        const modalState = terrainModalStore.getState();

        resetAddTextureDraft();

        if (!file) {
            modalState.patchAddTexture({
                previewUrl: null,
                previewSizeText: '',
                error: '',
                imageReady: false,
            });
            return;
        }

        const token = state.addTextureLoadToken;
        const result = await loadTerrainTextureDraft(file);
        if (token !== state.addTextureLoadToken) {
            if (result.previewUrl) URL.revokeObjectURL(result.previewUrl);
            return;
        }

        state.addTexturePreviewUrl = result.previewUrl;
        state.addTextureWidth = result.width;
        state.addTextureHeight = result.height;
        state.addTextureLoadedRGBA = result.ok ? result.rgba : null;

        modalState.patchAddTexture({
            previewUrl: result.previewUrl,
            previewSizeText: result.width && result.height ? `${result.width}x${result.height}` : '',
            error: result.ok ? '' : result.error,
            imageReady: Boolean(result.ok),
        });
    }

    function openAddTextureGrassPicker() {
        terrainModalStore.getState().openObjectPicker('add-texture-grass', 'grass');
    }

    function appendAddTextureGrass() {
        const { addTexture, patchAddTexture, closeObjectPicker } = terrainModalStore.getState();
        if (addTexture.pickedObjectId === null) return;

        patchAddTexture({
            grassEntries: [...addTexture.grassEntries, { id: addTexture.pickedObjectId, count: addTexture.grassCount }],
            pickedObjectId: null,
            pickedObjectLabel: 'Select object...',
        });
        closeObjectPicker();
    }

    function removeAddTextureGrass(index) {
        const { addTexture, patchAddTexture } = terrainModalStore.getState();
        patchAddTexture({
            grassEntries: addTexture.grassEntries.filter((_, entryIndex) => entryIndex !== index),
        });
    }

    async function confirmAddTexture() {
        const { addTexture, patchAddTexture } = terrainModalStore.getState();
        const texName = addTexture.name.trim();
        if (!state.addTextureLoadedRGBA || !texName) return;

        patchAddTexture({ saving: true, error: '' });

        try {
            const filename = `${texName}.ddj`;

            for (let i = 0; i < loader.tile2dTable.length; i += 1) {
                if (loader.tile2dTable[i] && loader.tile2dTable[i].filename.toLowerCase() === filename.toLowerCase()) {
                    patchAddTexture({
                        saving: false,
                        error: `Texture "${filename}" already exists (ID ${i})`,
                    });
                    return;
                }
            }

            const ddjBuffer = encodeDDJ(state.addTextureLoadedRGBA, state.addTextureWidth, state.addTextureHeight);
            const ddjPath = joinPath(loader.tile2dDirPath, filename);
            await writeBinary(ddjPath, new Uint8Array(ddjBuffer));

            let newId = 1;
            for (let i = 1; i < loader.tile2dTable.length; i += 1) {
                if (loader.tile2dTable[i]) newId = i + 1;
            }

            loader.tile2dTable[newId] = {
                id: newId,
                tileType: addTexture.tileType || getDefaultTileType(),
                folder: '',
                filename,
                grass: serializeGrass(addTexture.grassEntries),
            };

            // Written back in the encoding the loader read it in (EUC-KR / UTF-16).
            const tile2dBytes = encodeTextFile(serializeTile2D(loader.tile2dTable), loader.textFileFormats?.tile2d);
            const tile2dPath = joinPath(loader.mapDirPath, 'tile2d.ifo');
            await writeBinary(tile2dPath, tile2dBytes);
            const navmeshTile2dPath = joinPath(loader.dataDirPath, 'navmesh', 'tile2d.ifo');
            await writeBinary(navmeshTile2dPath, tile2dBytes);
            try {
                const srNavmeshDir = joinPath(loader.rootDirPath, 'SR_GameServer', 'Data', 'navmesh');
                await ensureDir(srNavmeshDir);
                await writeBinary(joinPath(srNavmeshDir, 'tile2d.ifo'), tile2dBytes);
            } catch {
                // SR_GameServer may not exist
            }

            loader._textureCanvasCache.set(
                filename,
                createTerrainTextureCanvas(state.addTextureLoadedRGBA, state.addTextureWidth, state.addTextureHeight),
            );

            populateTexGrid(terrainStore.getState().texGridFilter);
            updateActiveTexturePreview();
            setStatus(`Texture "${filename}" added (ID ${newId})`);
            closeAddTextureModal();
        } catch (err) {
            patchAddTexture({
                saving: false,
                error: `Error: ${err.message}`,
            });
        }
    }

    function disposeAddTexture() {
        closeAddTextureModal();
    }

    return {
        showAddTextureModal,
        closeAddTextureModal,
        loadAddTextureFile,
        openAddTextureGrassPicker,
        appendAddTextureGrass,
        removeAddTextureGrass,
        confirmAddTexture,
        disposeAddTexture,
    };
}
