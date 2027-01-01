// @ts-nocheck
export function createMusicEditorState(loader: any, onClose: any, options: any = {}): any {
    return {
        loader,
        onClose,
        _externalRoot: options.mount || null,
        _externalCanvas: options.canvas || null,
        _ownsRoot: !options.mount,

        // MFO region set
        _mfoSet: new Set(),
        _minX: 0,
        _maxX: 255,
        _minZ: 0,
        _maxZ: 127,

        // Data model
        _zones: [],
        _soundProfiles: new Map(),
        _musicFiles: [],
        _zoneColors: new Map(),
        _regionToZone: new Map(),
        _colorIdx: 0,
        _compositeImage: null,

        // UI state
        _selectedZone: null,
        _eraseMode: false,
        _paintMode: false,

        // Viewport
        _scale: 5,
        _zoom: 1,
        _minZoom: 1,
        _panX: 0,
        _panY: 0,

        // Interaction
        _spaceHeld: false,
        _dragging: false,
        _dragStart: null,
        _painting: false,
        _coordText: '',
    };
}
