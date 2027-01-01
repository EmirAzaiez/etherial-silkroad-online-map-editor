'use client';

import TextureThumbCanvas from '@/components/editor/shared/TextureThumbCanvas';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useTerrainStore } from '@/features/editor/map/state/terrain-store';
import { useKeyTooltipStore } from '@/features/editor/map/state/key-tooltip-store';

const OBJECT_KEYS = [
    [
        { className: 'kk', keyName: 't', label: 'T', hint: 'up' },
        { className: 'kk', keyName: 'y', label: 'Y', hint: '\u21ba' },
        { className: 'kk', keyName: 'u', label: 'U', hint: 'fwd' },
        { className: 'kk', keyName: 'i', label: 'I', hint: '\u21bb' },
    ],
    [
        { className: 'kk', keyName: 'g', label: 'G', hint: 'down' },
        { className: 'kk', keyName: 'h', label: 'H', hint: '\u2190' },
        { className: 'kk', keyName: 'j', label: 'J', hint: 'back' },
        { className: 'kk', keyName: 'k', label: 'K', hint: '\u2192' },
    ],
    [
        { className: 'kk kk-spacer', spacer: true },
        { className: 'kk', keyName: 'n', label: 'N', hint: 'snap' },
    ],
];

const TERRAIN_HEIGHT_KEYS = [
    [
        { className: 'kk', keyName: 'f', label: 'F', hint: 'str+' },
        { className: 'kk', keyName: 'b', label: 'B', hint: 'rad+' },
    ],
    [
        { className: 'kk', keyName: 'c', label: 'C', hint: 'str-' },
        { className: 'kk', keyName: 'v', label: 'V', hint: 'rad-' },
    ],
];

const TERRAIN_TEX_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'];

const NAVMESH_KEYS = [
    [
        { className: 'kk', keyName: 't', label: 'T', hint: 'walk' },
        { className: 'kk', keyName: 'y', label: 'Y', hint: 'block' },
    ],
    [
        { className: 'kk kk-spacer', spacer: true },
        { className: 'kk kk-spacer', spacer: true },
        { className: 'kk kk-spacer', spacer: true },
        { className: 'kk', keyName: 'v', label: 'V', hint: 'rad-' },
        { className: 'kk', keyName: 'b', label: 'B', hint: 'rad+' },
    ],
];

const WATER_KEYS = [
    [
        { className: 'kk', keyName: 't', label: 'T', hint: 'none' },
        { className: 'kk', keyName: 'y', label: 'Y', hint: 'water' },
        { className: 'kk', keyName: 'u', label: 'U', hint: 'ice' },
    ],
    [
        { className: 'kk', keyName: 'g', label: 'G', hint: 'h-' },
        { className: 'kk', keyName: 'h', label: 'H', hint: 'h+' },
    ],
    [
        { className: 'kk kk-spacer', spacer: true },
        { className: 'kk', keyName: 'n', label: 'N', hint: 'clear' },
        { className: 'kk', keyName: 'b', label: 'B', hint: 'level' },
    ],
];

const ENV_KEYS = [
    [
        { className: 'kk kk-spacer', spacer: true },
        { className: 'kk kk-spacer', spacer: true },
        { className: 'kk kk-spacer', spacer: true },
        { className: 'kk', keyName: 'v', label: 'V', hint: 'prev' },
        { className: 'kk', keyName: 'b', label: 'B', hint: 'next' },
        { className: 'kk', keyName: 'n', label: 'N', hint: 'clear' },
    ],
];

function Key({ className, keyName, keyCode, label, hint, spacer = false, active = false }) {
    return (
        <div className={`${className}${active ? ' pressed' : ''}`} data-key={keyName} data-keycode={keyCode}>
            {spacer ? null : (
                <>
                    <span>{label}</span>
                    <small>{hint}</small>
                </>
            )}
        </div>
    );
}

function KeyRow({ keys, style, pressedKeys }) {
    return (
        <div className="key-row" style={style}>
            {keys.map((key, index) => (
                <Key
                    key={`${key.keyName ?? key.keyCode ?? 'spacer'}-${index}`}
                    className={key.className}
                    keyName={key.keyName}
                    keyCode={key.keyCode}
                    label={key.label}
                    hint={key.hint}
                    spacer={key.spacer}
                    active={Boolean(
                        (key.keyName && pressedKeys[key.keyName]) || (key.keyCode && pressedKeys[key.keyCode]),
                    )}
                />
            ))}
        </div>
    );
}

export default function KeyTooltip() {
    const editorActive = useEditorStore((s) => s.editorActive);
    const activeWorkspace = useEditorStore((s) => s.activeWorkspace);
    const editorMode = useEditorStore((s) => s.editorMode);
    const brushAction = useTerrainStore((s) => s.brushAction);
    const activeTextureID = useTerrainStore((s) => s.activeTextureID);
    const textureMRU = useTerrainStore((s) => s.textureMRU);
    const pressedKeys = useKeyTooltipStore((s) => s.pressedKeys);
    const visible = editorActive && activeWorkspace === 'map';

    return (
        <div id="key-tooltip" style={{ display: visible ? 'block' : 'none' }}>
            <div id="keys-object" className="key-layout" style={{ display: editorMode === 'object' ? '' : 'none' }}>
                <KeyRow keys={OBJECT_KEYS[0]} pressedKeys={pressedKeys} />
                <KeyRow keys={OBJECT_KEYS[1]} pressedKeys={pressedKeys} style={{ paddingLeft: 9 }} />
                <KeyRow keys={OBJECT_KEYS[2]} pressedKeys={pressedKeys} style={{ paddingLeft: 18 }} />
            </div>

            <div
                id="keys-terrain-height"
                className="key-layout"
                style={{ display: editorMode === 'terrain' && brushAction !== 'texture' ? '' : 'none' }}
            >
                <KeyRow keys={TERRAIN_HEIGHT_KEYS[0]} pressedKeys={pressedKeys} />
                <KeyRow keys={TERRAIN_HEIGHT_KEYS[1]} pressedKeys={pressedKeys} />
            </div>

            <div
                id="keys-terrain-tex"
                className="key-layout"
                style={{ display: editorMode === 'terrain' && brushAction === 'texture' ? '' : 'none' }}
            >
                <div className="key-row">
                    {TERRAIN_TEX_KEYS.map((keyCode, index) => (
                        <div
                            key={keyCode}
                            className={`kk kk-tex${pressedKeys[keyCode] || textureMRU[index] === activeTextureID ? ' pressed' : ''}`}
                            data-keycode={keyCode}
                        >
                            <TextureThumbCanvas textureId={textureMRU[index]} size={32} />
                            <span className="kk-tex-num">{index + 1}</span>
                        </div>
                    ))}
                </div>
            </div>

            <div id="keys-navmesh" className="key-layout" style={{ display: editorMode === 'navmesh' ? '' : 'none' }}>
                <KeyRow keys={NAVMESH_KEYS[0]} pressedKeys={pressedKeys} />
                <KeyRow keys={NAVMESH_KEYS[1]} pressedKeys={pressedKeys} style={{ paddingLeft: 27, marginTop: 6 }} />
            </div>

            <div id="keys-water" className="key-layout" style={{ display: editorMode === 'water' ? '' : 'none' }}>
                <KeyRow keys={WATER_KEYS[0]} pressedKeys={pressedKeys} />
                <KeyRow keys={WATER_KEYS[1]} pressedKeys={pressedKeys} style={{ paddingLeft: 9 }} />
                <KeyRow keys={WATER_KEYS[2]} pressedKeys={pressedKeys} style={{ paddingLeft: 18 }} />
            </div>

            <div id="keys-env" className="key-layout" style={{ display: editorMode === 'env' ? '' : 'none' }}>
                <KeyRow keys={ENV_KEYS[0]} pressedKeys={pressedKeys} style={{ paddingLeft: 27 }} />
            </div>
        </div>
    );
}
