// @ts-nocheck
export function bootRegionSoundEditor(editor: any): void {
    editor._initMFO();
    editor._loadProfiles();
    editor._loadExistingData();
    editor._buildUI();
    editor._registerUiActions();
    editor._bindEvents();
    editor._fitToView();
    editor._draw();
    editor._syncUiState();
    editor._loadMinimapTextures();
    editor._scanMusicFiles();
}
