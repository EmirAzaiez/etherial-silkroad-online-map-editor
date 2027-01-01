// @ts-nocheck
import {
    transformMeshData,
    transformO2Data,
    transformSelectionRegion,
    is90Rotation,
    type RegionTransformOp,
} from '@/shared/game/engine/region-transform';
import {
    readRegionDataForTransform,
    unloadRegionFromScene,
    writeTransformedRegion,
    transformLightmap,
} from '@/features/editor/map/runtime/region-transform-runtime';

function rotateModeToOp(mode: 'cw' | 'ccw' | '180'): RegionTransformOp {
    if (mode === 'cw') return 'rotate-cw';
    if (mode === 'ccw') return 'rotate-ccw';
    return 'rotate-180';
}

function flipModeToOp(mode: 'h' | 'v' | 'both'): RegionTransformOp {
    if (mode === 'h') return 'flip-h';
    if (mode === 'v') return 'flip-v';
    return 'flip-both';
}

/**
 * Apply a flip/rotate transformation to the rectangular selection.
 *
 * Two-level transform:
 *   - interior: heightmap blocks/vertices/tiles + env object local positions and yaw
 *     + the baked lightmap (.t)
 *   - grid: each region's position in the world (only when selection > 1×1)
 *
 * Reads all sources before writing so source/dest overlap (always the case for
 * symmetric ops) is safe.
 */
export async function applyWorldEditorTransform(editor: any, op: RegionTransformOp): Promise<void> {
    if (!editor._selection) {
        editor._setStatus('No selection');
        return;
    }

    const { x1, y1, x2, y2 } = editor._selection;
    const W = x2 - x1 + 1;
    const H = y2 - y1 + 1;

    if (is90Rotation(op) && W !== H) {
        editor._setStatus('90° rotation requires a square selection');
        return;
    }

    const total = W * H;
    editor._showLoader(`${labelForOp(op)}: reading ${total} region(s)...`);
    editor._draw();

    // 1. Read all sources
    const sources = new Map<string, { meshData: any; o2Data: any | null; lightmap: any | null }>();
    let readCount = 0;
    for (let ry = y1; ry <= y2; ry++) {
        for (let rx = x1; rx <= x2; rx++) {
            if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
            const data = await readRegionDataForTransform(editor.loader, rx, ry);
            if (data && data.meshData) {
                sources.set(`${rx},${ry}`, { meshData: data.meshData, o2Data: data.o2Data, lightmap: data.lightmap });
            }
            readCount++;
            editor._updateLoader(`${labelForOp(op)}: read ${readCount}/${total}`);
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
    }

    if (sources.size === 0) {
        editor._hideLoader();
        editor._setStatus('No region data found in selection');
        return;
    }

    // 2. Apply transform + compute destination keys
    const transformed = new Map<
        string,
        { meshData: any; o2Data: any | null; lightmap: any; rx: number; ry: number }
    >();
    for (const [oldKey, src] of sources) {
        const [oldRx, oldRy] = oldKey.split(',').map(Number);
        const [localX, localY] = [oldRx - x1, oldRy - y1];
        const [newLocalX, newLocalY] = transformSelectionRegion(localX, localY, W, H, op);
        const newRx = x1 + newLocalX;
        const newRy = y1 + newLocalY;
        const sourceRegionID = (oldRy << 8) | oldRx;
        const newRegionID = (newRy << 8) | newRx;

        const newMesh = transformMeshData(src.meshData, op);
        const newO2 = transformO2Data(src.o2Data, op, sourceRegionID, newRegionID);
        // Baked shadows / unsaved Shadow brush paint follow the terrain.
        const newLightmap = transformLightmap(src.lightmap, op);

        transformed.set(`${newRx},${newRy}`, {
            meshData: newMesh,
            o2Data: newO2,
            lightmap: newLightmap,
            rx: newRx,
            ry: newRy,
        });
    }

    // 3. Unload every region in the selection rect from the scene
    for (let ry = y1; ry <= y2; ry++) {
        for (let rx = x1; rx <= x2; rx++) {
            if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
            unloadRegionFromScene(editor.loader, rx, ry);
        }
    }

    // 4. Write transformed regions at their new positions
    let written = 0;
    for (const { meshData, o2Data, lightmap, rx, ry } of transformed.values()) {
        if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
        await writeTransformedRegion(editor.loader, rx, ry, meshData, o2Data, lightmap);
        editor.loader.mapInfo.setRegionActive(rx, ry, true);
        editor.loader.addRefRegionEntry?.(rx, ry);
        written++;
        editor._updateLoader(`${labelForOp(op)}: wrote ${written}/${transformed.size}`);
        await new Promise((resolve) => setTimeout(resolve, 0));
    }

    // 5. Cells that had data before but no longer receive any (S \ T) must be
    // cleared, otherwise the stale disk data would resurface on reload.
    const writtenKeys = new Set([...transformed.values()].map((t) => `${t.rx},${t.ry}`));
    const stale = [...sources.keys()].filter((k) => !writtenKeys.has(k));
    for (const key of stale) {
        const [rx, ry] = key.split(',').map(Number);
        if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
        await editor.loader.deleteRegions(rx, ry, 0);
        editor.loader.removeRefRegionEntry?.(rx, ry);
    }

    // Only drops the in-memory copy of the minimap tiles: the .ddj files still
    // show the old terrain until "Generate minimap" rewrites them (it writes
    // straight to disk, so it is left to the user rather than run on an
    // unsaved transform).
    editor.loader._minimapCache?.clear?.();

    editor._hideLoader();
    editor._setStatus(
        `${labelForOp(op)} applied to ${written} region(s) — shadows follow the terrain (written on save); ` +
            'minimap not updated: run Generate minimap on this selection',
    );
    editor._draw();
}

function labelForOp(op: RegionTransformOp): string {
    switch (op) {
        case 'rotate-cw':
            return 'Rotate 90° CW';
        case 'rotate-ccw':
            return 'Rotate 90° CCW';
        case 'rotate-180':
            return 'Rotate 180°';
        case 'flip-h':
            return 'Flip Horizontal';
        case 'flip-v':
            return 'Flip Vertical';
        case 'flip-both':
            return 'Flip Both';
    }
}

export async function openWorldEditorFlipDialog(editor: any) {
    if (!editor._selection) {
        editor._setStatus('No selection');
        return;
    }
    const { x1, y1, x2, y2 } = editor._selection;
    editor._setFlipDialogState({
        open: true,
        selection: { x1, y1, x2, y2 },
        mode: 'h',
        busy: false,
        status: '',
    });
}

export function closeWorldEditorFlipDialog(editor: any) {
    editor._setFlipDialogState({
        open: false,
        selection: null,
        mode: 'h',
        busy: false,
        status: '',
    });
}

export function setWorldEditorFlipMode(editor: any, mode: 'h' | 'v' | 'both') {
    editor._patchFlipDialogState({ mode });
}

export async function submitWorldEditorFlipDialog(editor: any) {
    const state = editor._getFlipDialogState();
    if (!state || state.busy) return;
    editor._patchFlipDialogState({ busy: true, status: 'Applying...' });
    try {
        await applyWorldEditorTransform(editor, flipModeToOp(state.mode));
        closeWorldEditorFlipDialog(editor);
    } catch (err: any) {
        console.error('[WE] Flip fail:', err);
        editor._patchFlipDialogState({ busy: false, status: `Error: ${err?.message ?? 'flip failed'}` });
    }
}

export async function openWorldEditorRotateDialog(editor: any) {
    if (!editor._selection) {
        editor._setStatus('No selection');
        return;
    }
    const { x1, y1, x2, y2 } = editor._selection;
    const isSquare = x2 - x1 === y2 - y1;
    editor._setRotateDialogState({
        open: true,
        selection: { x1, y1, x2, y2 },
        mode: isSquare ? 'cw' : '180',
        busy: false,
        status: '',
    });
}

export function closeWorldEditorRotateDialog(editor: any) {
    editor._setRotateDialogState({
        open: false,
        selection: null,
        mode: 'cw',
        busy: false,
        status: '',
    });
}

export function setWorldEditorRotateMode(editor: any, mode: 'cw' | 'ccw' | '180') {
    editor._patchRotateDialogState({ mode });
}

export async function submitWorldEditorRotateDialog(editor: any) {
    const state = editor._getRotateDialogState();
    if (!state || state.busy) return;
    editor._patchRotateDialogState({ busy: true, status: 'Applying...' });
    try {
        await applyWorldEditorTransform(editor, rotateModeToOp(state.mode));
        closeWorldEditorRotateDialog(editor);
    } catch (err: any) {
        console.error('[WE] Rotate fail:', err);
        editor._patchRotateDialogState({ busy: false, status: `Error: ${err?.message ?? 'rotate failed'}` });
    }
}
