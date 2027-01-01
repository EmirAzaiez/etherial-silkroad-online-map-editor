import { useWorldEditorStore } from '@/features/editor/map/state/world-editor-store';

export async function loadWorldEditorHeightmapFile(editor, file) {
    const current = useWorldEditorStore.getState().createDialog;
    const expectedLabel = `Expected size: ${current.expectedWidth}x${current.expectedHeight}px for ${current.width}x${current.height} region(s)`;
    if (!file) {
        editor._createHeightmapData = null;
        useWorldEditorStore.getState().setUiState({
            createDialog: { ...current, hmInfo: expectedLabel, hmInfoTone: 'muted', hasHeightmap: false },
        });
        return;
    }

    try {
        const bitmap = await createImageBitmap(file);
        const imgW = bitmap.width;
        const imgH = bitmap.height;

        if (imgW !== current.expectedWidth || imgH !== current.expectedHeight) {
            bitmap.close();
            editor._createHeightmapData = null;
            useWorldEditorStore.getState().setUiState({
                createDialog: {
                    ...current,
                    hmInfo: `Wrong size: ${imgW}x${imgH}px, expected ${current.expectedWidth}x${current.expectedHeight}px`,
                    hmInfoTone: 'error',
                    hasHeightmap: false,
                },
            });
            return;
        }

        const tmpCanvas = document.createElement('canvas');
        tmpCanvas.width = imgW;
        tmpCanvas.height = imgH;
        const ctx2 = tmpCanvas.getContext('2d');
        ctx2.drawImage(bitmap, 0, 0);
        bitmap.close();
        const pixels = ctx2.getImageData(0, 0, imgW, imgH).data;
        const luminosity = new Float32Array(imgW * imgH);
        for (let i = 0; i < imgW * imgH; i++) {
            luminosity[i] = (pixels[i * 4] + pixels[i * 4 + 1] + pixels[i * 4 + 2]) / 3;
        }
        editor._createHeightmapData = { luminosity, imgW, imgH };
        useWorldEditorStore.getState().setUiState({
            createDialog: {
                ...current,
                hmInfo: `${imgW}x${imgH}px - OK`,
                hmInfoTone: 'ok',
                hasHeightmap: true,
            },
        });
    } catch {
        editor._createHeightmapData = null;
        useWorldEditorStore.getState().setUiState({
            createDialog: {
                ...current,
                hmInfo: 'Failed to load image',
                hmInfoTone: 'error',
                hasHeightmap: false,
            },
        });
    }
}

export async function submitWorldEditorCreateDialog(editor) {
    if (!editor._selection) return;
    const state = useWorldEditorStore.getState().createDialog;
    const { x1, y1, x2, y2 } = editor._selection;
    const width = x2 - x1 + 1;
    const heightCount = y2 - y1 + 1;
    const textureID = parseInt(state.textureId, 10) || 1;
    const heightValue = parseFloat(state.heightValue) || 0;
    const waterLevel = parseFloat(state.waterLevel) || 0;
    const waterType = state.waterType === 'water' ? 0 : state.waterType === 'ice' ? 1 : -1;
    const hmMin = parseFloat(state.hmMin) || 0;
    const hmMax = parseFloat(state.hmMax) || 500;
    const hmImageData = editor._createHeightmapData;

    editor.closeCreateDialog();
    editor._showLoader(`Creating ${width}x${heightCount} regions...`);
    editor._draw();

    let created = 0;
    const total = width * heightCount;
    for (let ry = y1; ry <= y2; ry++) {
        for (let rx = x1; rx <= x2; rx++) {
            if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
            try {
                await editor.loader.createRegions(rx, ry, 0, textureID, heightValue, waterType, waterLevel);
                editor.mapInfo.setRegionActive(rx, ry, true);
                editor.loader.markRegionMfoChanged(rx, ry);
                editor.loader.addRefRegionEntry(rx, ry);

                if (hmImageData) {
                    const data = editor.loader.loadedRegions.get(`${rx},${ry}`);
                    if (data && data.terrain && data.meshData) {
                        const imgDx = rx - x1;
                        const imgDy = ry - y1;
                        const imgOffX = imgDx * 96;
                        const imgOffY = imgDy * 96;
                        const { luminosity, imgW, imgH } = hmImageData;
                        const hmRange = hmMax - hmMin;
                        const posAttr = data.terrain.geometry.attributes.position;

                        for (let gz = 0; gz < 97; gz++) {
                            for (let gx = 0; gx < 97; gx++) {
                                const px = imgOffX + gx;
                                const py = imgOffY + gz;
                                if (px >= imgW || py >= imgH) continue;
                                const lum = luminosity[py * imgW + px];
                                const mappedHeight = hmMin + (lum / 255) * hmRange;
                                posAttr.setY(gz * 97 + gx, mappedHeight);

                                const bx = Math.min(5, Math.floor(gx / 16));
                                const bz = Math.min(5, Math.floor(gz / 16));
                                const block = data.meshData.blocks.find(
                                    (item) => item.xBlock === bx && item.zBlock === bz,
                                );
                                if (block) {
                                    const vertex = block.vertices[(gz - bz * 16) * 17 + (gx - bx * 16)];
                                    if (vertex) vertex.height = mappedHeight;
                                }
                            }
                        }

                        for (const block of data.meshData.blocks) {
                            let blockMin = Infinity;
                            let blockMax = -Infinity;
                            for (const vertex of block.vertices) {
                                if (vertex.height < blockMin) blockMin = vertex.height;
                                if (vertex.height > blockMax) blockMax = vertex.height;
                            }
                            block.heightMin = blockMin;
                            block.heightMax = blockMax;
                        }

                        posAttr.needsUpdate = true;
                        data.terrain.geometry.computeVertexNormals();
                        // Heights changed → keep raycast BVH in sync.
                        data.terrain.geometry.boundsTree?.refit();
                        data.meshData.dirty = true;
                    }
                }

                created++;
                editor._updateLoader(`Creating regions... ${created}/${total}`);
                await new Promise((resolve) => setTimeout(resolve, 0));
            } catch (err) {
                console.warn('[WE] Create fail:', err.message);
            }
        }
    }

    editor._hideLoader();
    editor._selection = null;
    editor._setStatus(`Created ${created} region(s)${hmImageData ? ' with heightmap' : ''}`);
    editor._draw();
}
