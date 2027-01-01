export function setWorldEditorMfo(editor, active) {
    if (!editor._selection) {
        editor._setStatus('No selection');
        return;
    }

    const { x1, y1, x2, y2 } = editor._selection;
    let count = 0;
    for (let ry = y1; ry <= y2; ry++) {
        for (let rx = x1; rx <= x2; rx++) {
            if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
            editor.mapInfo.setRegionActive(rx, ry, active);
            editor.loader.markRegionMfoChanged(rx, ry);
            count++;
        }
    }

    editor._setStatus(`MFO ${active ? 'ON' : 'OFF'}: ${count}`);
    editor._draw();
}

export function copyWorldEditorSelection(editor) {
    if (!editor._selection) {
        editor._setStatus('No selection');
        return;
    }

    editor._clipboard = { ...editor._selection };
    const width = editor._clipboard.x2 - editor._clipboard.x1 + 1;
    const height = editor._clipboard.y2 - editor._clipboard.y1 + 1;
    editor._setStatus(`Copied ${width}x${height}`);
}

export function enterWorldEditorPaste(editor) {
    if (!editor._clipboard) {
        editor._setStatus('Nothing copied');
        return;
    }

    editor._pasteMode = true;
    editor._pasteGhost = null;
    editor._updateCursor();
    editor._setStatus('Click to place (Esc cancel)');
}

export async function commitWorldEditorPaste(editor, event) {
    if (!editor._clipboard) return;

    const { rx, ry } = editor._canvasToRegion(event);
    const { x1, y1, x2, y2 } = editor._clipboard;
    const width = x2 - x1 + 1;
    const height = y2 - y1 + 1;

    editor._pasteMode = false;
    editor._pasteGhost = null;
    editor._updateCursor();

    if (editor._pendingChunk) {
        const chunk = editor._pendingChunk;
        editor._pendingChunk = null;
        const targetX1 = rx - Math.floor(width / 2);
        const targetY1 = ry - Math.floor(height / 2);
        editor._showLoader(`Importing ${width}x${height} chunk...`);
        editor._draw();
        try {
            const pasted = await editor.loader.pasteChunk(
                chunk.manifest,
                chunk.files,
                targetX1,
                targetY1,
                (_stage, current, total) => {
                    editor._updateLoader(`Importing... ${current}/${total}`);
                },
            );
            editor._hideLoader();
            editor._setStatus(`Imported ${pasted} regions`);
            editor._draw();
            if (editor._onMinimapRefresh && pasted > 0) {
                const tiles = [];
                for (const r of chunk.manifest.regions) {
                    const tx = r.x + (targetX1 - chunk.manifest.origin.x1);
                    const ty = r.y + (targetY1 - chunk.manifest.origin.y1);
                    if (tx >= 0 && ty >= 0 && tx <= 255 && ty <= 127) tiles.push({ rx: tx, ry: ty });
                }
                editor._onMinimapRefresh(tiles);
            }
        } catch (err) {
            editor._hideLoader();
            console.error('[WE] Chunk paste fail:', err);
            editor._setStatus(`Import error: ${err?.message ?? 'paste failed'}`);
        }
        return;
    }

    editor._showLoader(`Pasting ${width}x${height} regions...`);
    editor._draw();

    let pasted = 0;
    const total = width * height;
    for (let dy = 0; dy < height; dy++) {
        for (let dx = 0; dx < width; dx++) {
            const sourceX = x1 + dx;
            const sourceY = y1 + dy;
            const targetX = rx + dx - Math.floor(width / 2);
            const targetY = ry + dy - Math.floor(height / 2);
            if (targetX < 0 || targetY < 0 || targetX > 255 || targetY > 127) continue;

            try {
                await editor.loader.copyRegions(sourceX, sourceY, targetX, targetY, 0);
                editor.mapInfo.setRegionActive(targetX, targetY, true);
                editor.loader.markRegionMfoChanged(targetX, targetY);
                editor.loader.addRefRegionEntry(targetX, targetY);
                pasted++;
                editor._updateLoader(`Pasting... ${pasted}/${total}`);
                await new Promise((resolve) => setTimeout(resolve, 0));
            } catch (err) {
                console.warn('[WE] Paste fail:', err.message);
            }
        }
    }

    editor._hideLoader();
    editor._setStatus(`Pasted ${pasted}`);
    editor._draw();

    if (editor._onMinimapRefresh && pasted > 0) {
        const tiles = [];
        for (let dy = 0; dy < height; dy++) {
            for (let dx = 0; dx < width; dx++) {
                const tileX = rx + dx - Math.floor(width / 2);
                const tileY = ry + dy - Math.floor(height / 2);
                if (tileX >= 0 && tileY >= 0 && tileX <= 255 && tileY <= 127) {
                    tiles.push({ rx: tileX, ry: tileY });
                }
            }
        }
        editor._onMinimapRefresh(tiles);
    }
}

export function openWorldEditorExportDialog(editor) {
    if (!editor._selection) {
        editor._setStatus('No selection');
        return;
    }
    const { x1, y1, x2, y2 } = editor._selection;
    const w = x2 - x1 + 1;
    const h = y2 - y1 + 1;
    const defaultName = `chunk-${w}x${h}-${x1}-${y1}`;
    editor._setExportDialogState({
        open: true,
        selection: { x1, y1, x2, y2 },
        name: defaultName,
        includeContinentInfo: true,
        busy: false,
        status: '',
    });
}

export function closeWorldEditorExportDialog(editor) {
    editor._setExportDialogState({
        open: false,
        selection: null,
        name: '',
        includeContinentInfo: true,
        busy: false,
        status: '',
    });
}

export function setWorldEditorExportName(editor, value) {
    editor._patchExportDialogState({ name: value });
}

export function setWorldEditorExportIncludeContinentInfo(editor, checked) {
    editor._patchExportDialogState({ includeContinentInfo: checked });
}

export async function submitWorldEditorExportDialog(editor) {
    const state = editor._getExportDialogState();
    if (!state || !state.selection) return;
    if (state.busy) return;

    const { exportWorldEditorChunk, downloadChunkBlob } = await import(
        '@/features/editor/map/runtime/world-editor-export-chunk'
    );

    editor._patchExportDialogState({ busy: true, status: 'Preparing...' });
    try {
        const result = await exportWorldEditorChunk(
            editor.loader,
            {
                name: state.name,
                selection: state.selection,
                includeContinentInfo: state.includeContinentInfo,
                exportedBy: 'editor',
                sourceClient: '',
            },
            (stage, current, total) => {
                editor._patchExportDialogState({
                    status: `${stage} ${current}/${total}`,
                });
            },
        );
        downloadChunkBlob(result);
        const mb = (result.sizeBytes / (1024 * 1024)).toFixed(2);
        editor._setStatus(
            `Exported ${result.regionCount} regions (${result.bsrAssetCount} BSR refs, ${mb} MB)`,
        );
        closeWorldEditorExportDialog(editor);
    } catch (err) {
        console.error('[WE] Export fail:', err);
        editor._patchExportDialogState({
            busy: false,
            status: `Error: ${err?.message ?? 'export failed'}`,
        });
    }
}

export async function deleteWorldEditorSelection(editor) {
    if (!editor._selection) {
        editor._setStatus('No selection');
        return;
    }

    const { x1, y1, x2, y2 } = editor._selection;
    const total = (x2 - x1 + 1) * (y2 - y1 + 1);
    if (!confirm(`Delete ${total} region(s)?`)) return;

    editor._showLoader(`Deleting ${total} regions...`);
    editor._draw();

    let deleted = 0;
    for (let ry = y1; ry <= y2; ry++) {
        for (let rx = x1; rx <= x2; rx++) {
            if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
            try {
                await editor.loader.deleteRegions(rx, ry, 0);
                editor.loader.removeRefRegionEntry(rx, ry);
                deleted++;
                editor._updateLoader(`Deleting... ${deleted}/${total}`);
                await new Promise((resolve) => setTimeout(resolve, 0));
            } catch (err) {
                console.warn('[WE] Delete fail:', err.message);
            }
        }
    }

    editor._hideLoader();
    editor._selection = null;
    editor._setStatus(`Deleted ${deleted}`);
    editor._draw();
}

export function runWorldEditorPopupAction(editor, action) {
    switch (action) {
        case 'create':
            editor._showCreateDialog();
            return;
        case 'enable-mfo':
            editor._dismissPopup();
            setWorldEditorMfo(editor, true);
            return;
        case 'disable-mfo':
            editor._dismissPopup();
            setWorldEditorMfo(editor, false);
            return;
        case 'copy':
            editor._dismissPopup();
            copyWorldEditorSelection(editor);
            enterWorldEditorPaste(editor);
            return;
        case 'rotate':
            editor._dismissPopup();
            editor._openRotateDialog();
            return;
        case 'flip':
            editor._dismissPopup();
            editor._openFlipDialog();
            return;
        case 'generate-minimap':
            editor._dismissPopup();
            editor._generateMinimap();
            return;
        case 'export':
            editor._dismissPopup();
            openWorldEditorExportDialog(editor);
            return;
        case 'delete':
            editor._dismissPopup();
            deleteWorldEditorSelection(editor);
            return;
        case 'cancel':
            editor._dismissPopup();
            editor._selection = null;
            editor._setStatus('');
            editor._draw();
            return;
        default:
            return;
    }
}
