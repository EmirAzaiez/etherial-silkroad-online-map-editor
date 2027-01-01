// @ts-nocheck
export function createRefRegionEditorState(loader: any, onClose: any, options: any = {}): any {
    return {
        loader,
        onClose,
        _externalRoot: options.mount || null,
        _externalCanvas: options.canvas || null,
        _ownsRoot: !options.mount,

        _mfoSet: new Set(),
        _minX: 0,
        _maxX: 255,
        _minZ: 0,
        _maxZ: 127,

        _continents: new Map(),
        _assignments: new Map(),
        _regionRows: new Map(),
        _originalEntries: new Map(),
        _colorIdx: 0,
        _compositeImage: null,

        _mode: 'continent', // 'continent' | 'region'
        _selectedRegion: null, // wRegionID when in region mode
        _selected: null,

        _scale: 5,
        _zoom: 1,
        _minZoom: 1,
        _panX: 0,
        _panY: 0,

        _spaceHeld: false,
        _dragging: false,
        _dragStart: null,
        _painting: false,
        _coordText: '',
    };
}
