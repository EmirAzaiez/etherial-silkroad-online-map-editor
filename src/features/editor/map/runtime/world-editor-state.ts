// @ts-nocheck
import { useWorldEditorStore } from '@/features/editor/map/state/world-editor-store';

function getDefaultWorldEditorCreateDialog() {
    return {
        open: false,
        width: 0,
        height: 0,
        textureId: '1',
        waterType: 'none',
        waterLevel: '0',
        heightValue: '0',
        hmMin: '0',
        hmMax: '500',
        expectedWidth: 0,
        expectedHeight: 0,
        hmInfo: '',
        hmInfoTone: 'muted',
        hasHeightmap: false,
    };
}

export function showWorldEditorLoader(editor, text) {
    useWorldEditorStore.getState().setUiState({
        loader: { visible: true, text },
    });
}

export function updateWorldEditorLoader(editor, text) {
    useWorldEditorStore.getState().setUiState({
        loader: { visible: true, text },
    });
}

export function hideWorldEditorLoader() {
    useWorldEditorStore.getState().setUiState({
        loader: { visible: false, text: 'Working...' },
    });
}

export function setWorldEditorCoordText(editor, text) {
    editor._coordText = text;
    useWorldEditorStore.getState().setUiState({ coordText: text });
}

export function syncWorldEditorUiState(editor, extra = {}) {
    useWorldEditorStore.getState().setUiState({
        coordText: editor._coordText,
        zoomText: `${editor._zoom.toFixed(1)}x`,
        statusText: editor._statusText,
        layers: { ...editor._layers },
        ...extra,
    });
}

export function setWorldEditorStatus(editor, text) {
    editor._statusText = text;
    useWorldEditorStore.getState().setUiState({ statusText: text });
}

export function setWorldEditorLayer(editor, key, checked) {
    editor._layers[key] = checked;
    editor._syncUiState({ layers: { ...editor._layers } });
    editor._draw();
}

export function showWorldEditorPopup(mouseEvent) {
    const popupWidth = 120;
    const popupHeight = 220;
    let x = mouseEvent.clientX + 8;
    let y = mouseEvent.clientY + 8;
    if (x + popupWidth > window.innerWidth) x = mouseEvent.clientX - popupWidth - 8;
    if (y + popupHeight > window.innerHeight) y = mouseEvent.clientY - popupHeight - 8;

    useWorldEditorStore.getState().setUiState({
        popup: { open: true, x, y },
    });
}

export function dismissWorldEditorPopup() {
    useWorldEditorStore.getState().setUiState({
        popup: { open: false, x: 0, y: 0 },
    });
}

export function showWorldEditorCreateDialog(editor) {
    editor._dismissPopup();
    if (!editor._selection) return;

    const { x1, y1, x2, y2 } = editor._selection;
    const width = x2 - x1 + 1;
    const height = y2 - y1 + 1;
    const expectedWidth = width * 96 + 1;
    const expectedHeight = height * 96 + 1;
    editor._createHeightmapData = null;
    useWorldEditorStore.getState().setUiState({
        createDialog: {
            open: true,
            width,
            height,
            textureId: '1',
            waterType: 'none',
            waterLevel: '0',
            heightValue: '0',
            hmMin: '0',
            hmMax: '500',
            expectedWidth,
            expectedHeight,
            hmInfo: `Expected size: ${expectedWidth}x${expectedHeight}px for ${width}x${height} region(s)`,
            hmInfoTone: 'muted',
            hasHeightmap: false,
        },
    });
}

export function closeWorldEditorCreateDialog(editor) {
    editor._createHeightmapData = null;
    useWorldEditorStore.getState().setUiState({
        createDialog: getDefaultWorldEditorCreateDialog(),
    });
}

export function updateWorldEditorCreateField(field, value) {
    const current = useWorldEditorStore.getState().createDialog;
    useWorldEditorStore.getState().setUiState({
        createDialog: { ...current, [field]: value },
    });
}

export function setWorldEditorCreateWaterType(value) {
    const current = useWorldEditorStore.getState().createDialog;
    useWorldEditorStore.getState().setUiState({
        createDialog: { ...current, waterType: value },
    });
}

export function setWorldEditorExportDialogState(next) {
    useWorldEditorStore.getState().setUiState({ exportDialog: next });
}

export function patchWorldEditorExportDialogState(patch) {
    const current = useWorldEditorStore.getState().exportDialog;
    useWorldEditorStore.getState().setUiState({
        exportDialog: { ...current, ...patch },
    });
}

export function getWorldEditorExportDialogState() {
    return useWorldEditorStore.getState().exportDialog;
}

export function setWorldEditorFlipDialogState(next) {
    useWorldEditorStore.getState().setUiState({ flipDialog: next });
}

export function patchWorldEditorFlipDialogState(patch) {
    const current = useWorldEditorStore.getState().flipDialog;
    useWorldEditorStore.getState().setUiState({
        flipDialog: { ...current, ...patch },
    });
}

export function getWorldEditorFlipDialogState() {
    return useWorldEditorStore.getState().flipDialog;
}

export function setWorldEditorRotateDialogState(next) {
    useWorldEditorStore.getState().setUiState({ rotateDialog: next });
}

export function patchWorldEditorRotateDialogState(patch) {
    const current = useWorldEditorStore.getState().rotateDialog;
    useWorldEditorStore.getState().setUiState({
        rotateDialog: { ...current, ...patch },
    });
}

export function getWorldEditorRotateDialogState() {
    return useWorldEditorStore.getState().rotateDialog;
}
