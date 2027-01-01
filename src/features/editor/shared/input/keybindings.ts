// @ts-nocheck
const STORAGE_KEY = 'sro-keybindings';

export const PRESETS = {
    WASD: {
        forward: ['KeyW'],
        backward: ['KeyS'],
        left: ['KeyA'],
        right: ['KeyD'],
        up: ['Space'],
        down: ['ShiftLeft', 'ShiftRight'],
        sprint: ['ControlLeft', 'ControlRight'],
    },
    ZQSD: {
        forward: ['KeyZ'],
        backward: ['KeyS'],
        left: ['KeyQ'],
        right: ['KeyD'],
        up: ['Space'],
        down: ['ShiftLeft', 'ShiftRight'],
        sprint: ['ControlLeft', 'ControlRight'],
    },
};

/** Default bindings: both WASD and ZQSD + arrows */
const DEFAULT_BINDINGS = {
    forward: ['KeyW', 'KeyZ', 'ArrowUp'],
    backward: ['KeyS', 'ArrowDown'],
    left: ['KeyA', 'KeyQ', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
    up: ['Space'],
    down: ['ShiftLeft', 'ShiftRight'],
    sprint: ['ControlLeft', 'ControlRight'],
};

export const ACTIONS = ['forward', 'backward', 'left', 'right', 'up', 'down', 'sprint'];

export const ACTION_LABELS = {
    forward: 'Forward',
    backward: 'Backward',
    left: 'Strafe Left',
    right: 'Strafe Right',
    up: 'Up',
    down: 'Down',
    sprint: 'Sprint',
};

// In-memory cache to avoid localStorage + JSON.parse every frame
let _cachedBindings = null;

/** Read current bindings from localStorage (or return defaults). Uses in-memory cache. */
export function getBindings() {
    if (_cachedBindings) return _cachedBindings;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            for (const action of ACTIONS) {
                if (!Array.isArray(parsed[action])) {
                    _cachedBindings = { ...DEFAULT_BINDINGS };
                    return _cachedBindings;
                }
            }
            _cachedBindings = parsed;
            return _cachedBindings;
        }
    } catch {
        /* ignore */
    }
    _cachedBindings = { ...DEFAULT_BINDINGS };
    return _cachedBindings;
}

/** Save bindings to localStorage. */
export function setBindings(bindings) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
    _cachedBindings = bindings; // invalidate cache
}

/** Check if a key code matches an action. */
export function isAction(action, keyCode) {
    const bindings = getBindings();
    const keys = bindings[action];
    return keys ? keys.includes(keyCode) : false;
}

/** Human-readable label for a key code. */
export function keyCodeLabel(code) {
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Arrow')) return code.slice(5);
    const map = {
        Space: 'Space',
        ShiftLeft: 'L-Shift',
        ShiftRight: 'R-Shift',
        ControlLeft: 'L-Ctrl',
        ControlRight: 'R-Ctrl',
        AltLeft: 'L-Alt',
        AltRight: 'R-Alt',
        Tab: 'Tab',
        Backspace: 'Bksp',
        Enter: 'Enter',
        CapsLock: 'Caps',
    };
    return map[code] || code;
}
