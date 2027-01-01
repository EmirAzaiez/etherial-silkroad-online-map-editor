// @ts-nocheck
export function bootMusicEditor(editor: any): void {
    editor._initMFO();
    editor._loadData();
    editor._buildUI();
    editor._registerUiActions();
    editor._bindEvents();
    editor._fitToView();
    editor._draw();
    editor._syncUiState();
    editor._loadMinimapTextures();
    editor._scanMusicFiles();
}
