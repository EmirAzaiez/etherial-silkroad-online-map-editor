'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useObjectStore } from '@/features/editor/map/state/object-store';
import { isServerSpawnedStructure } from '@/shared/game/engine/objectloader';
import GlassPanel from '../shared/GlassPanel';
import { useT } from '@/shared/i18n/i18n';

const GIZMO_MODES = [
    { key: 'off', labelKey: 'mapEditor.object.gizmoModes.off' },
    { key: 'translate', labelKey: 'mapEditor.object.gizmoModes.move' },
    { key: 'rotate', labelKey: 'mapEditor.object.gizmoModes.rotate' },
];

const STATIC_INFO =
    'isStatic marks the object as fully baked into the world geometry — no runtime processing.\n' +
    '• Checked (default, ~86% of objects) — buildings, trees, rocks, regular grass.\n' +
    '• Unchecked (~14%) — animated meshes (sway grass, water grass), animals (sheep, camels), ' +
    'boats, war-system flags. The engine ticks these every frame.\n' +
    'Uncheck only if the .bsr has bones/animations or needs to move.';

const BIG_INFO =
    'isBig forces the engine to place the object across a 3×3 block grid instead of a single block. ' +
    'Reserved for very large landmarks (cliffs, castle walls, scarps). vSRO uses it on ~0.6% of objects. ' +
    'Auto-enabled for assets with huge bounding spheres or known big-asset paths.\n' +
    'In game the client does not read this byte: it takes the "large object" flag from the ' +
    "object's object.ifo entry (SWorld::CreateMapObject overwrites it).";

const STRUCT_INFO =
    'Byte +0x1B of the .o2 entry. Bit 0 tells the CLIENT to skip the object when it loads the region ' +
    '(SWorld, FLAG_SKIP): it is never drawn from the map. It is meant for the structures the server ' +
    'spawns itself (fortress HQ, defensive positions, guard towers, barricades, big gates, Togui doors): ' +
    'stock vSRO sets it on those 174 entries only, never on walls or other guild parts. The navmesh ' +
    'ignores it: on any other object it makes an invisible wall.';

const LOD_INFO =
    'LOD bucket the object lives in.\n' +
    '• 0, 1 — reserved, never used by vSRO.\n' +
    '• 2 — default. Standard objects (buildings, trees, rocks).\n' +
    '• 3 — ground decoration that culls early (grass, flowers, weeds, low bushes).\n' +
    'Auto-set to 3 for foliage paths, 2 otherwise.';

function InfoIcon({ text, reco }) {
    const ref = useRef(null);
    const [coords, setCoords] = useState(null);

    function onEnter() {
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        setCoords({ top: r.top, right: window.innerWidth - r.right });
    }
    function onLeave() {
        setCoords(null);
    }

    return (
        <>
            <span
                ref={ref}
                onMouseEnter={onEnter}
                onMouseLeave={onLeave}
                style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 13,
                    height: 13,
                    borderRadius: '50%',
                    background: coords ? 'rgba(232,197,71,0.35)' : 'rgba(255,255,255,0.15)',
                    color: coords ? '#fff' : '#cfd6e4',
                    fontSize: 10,
                    fontStyle: 'italic',
                    fontFamily: 'serif',
                    cursor: 'help',
                    userSelect: 'none',
                    lineHeight: 1,
                    transition: 'background 0.12s',
                }}
            >
                i
            </span>
            {coords &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        style={{
                            position: 'fixed',
                            top: coords.top - 6,
                            right: coords.right - 4,
                            transform: 'translateY(-100%)',
                            width: 240,
                            padding: '6px 8px',
                            background: 'rgba(20,22,28,0.97)',
                            border: '1px solid rgba(255,255,255,0.15)',
                            borderRadius: 4,
                            color: '#e0e0e8',
                            fontSize: 11,
                            fontStyle: 'normal',
                            fontFamily: 'inherit',
                            lineHeight: 1.4,
                            whiteSpace: 'pre-line',
                            textAlign: 'left',
                            zIndex: 10000,
                            boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                            pointerEvents: 'none',
                        }}
                    >
                        {text}
                        {reco && (
                            <div style={{ marginTop: 6, fontWeight: 700, color: '#ffd76b' }}>
                                {reco}
                            </div>
                        )}
                    </div>,
                    document.body,
                )}
        </>
    );
}

// ─── Per-object recommendations from path heuristics ───
const ANIM_PATTERNS = /(animal|sheep|camel|horse|ship|boat|ferry|flag_war|water|sway|wind)/;

function recommendStatic(path) {
    const p = (path || '').toLowerCase().replace(/\\/g, '/');
    if (!p) return null;
    if (ANIM_PATTERNS.test(p)) {
        return { value: false, why: 'animated/mobile asset — engine should tick it each frame' };
    }
    return { value: true, why: 'baked decoration/structure — no runtime behavior needed' };
}

function recommendLOD(path) {
    const p = (path || '').toLowerCase().replace(/\\/g, '/');
    if (!p) return null;
    const isFoliage =
        /\/grass\//.test(p) || /\/flower\//.test(p) || /(weed|herbage|barley|branch|bush)/.test(p);
    return isFoliage
        ? { value: 3, why: 'ground decoration / foliage path — culls early' }
        : { value: 2, why: 'standard object — default bucket' };
}

function recommendBig(path) {
    const p = (path || '').toLowerCase().replace(/\\/g, '/');
    if (!p) return null;
    if (/(cliff|castle_wall|caswall|scarp|seventop)/.test(p)) {
        return { value: true, why: 'known giant landmark — needs 3×3 block coverage' };
    }
    return { value: false, why: 'normal-sized asset — single block is enough' };
}

function recommendStruct(path) {
    const p = (path || '').toLowerCase().replace(/\\/g, '/');
    if (!p) return null;
    if (isServerSpawnedStructure(p)) {
        return { value: true, why: 'structure the server spawns itself (stock sets the skip bit on it)' };
    }
    return { value: false, why: 'stock vSRO never sets the skip bit on this asset' };
}

function recoLine(reco, formatter) {
    if (!reco) return '';
    return `Recommended: ${formatter(reco.value)} — ${reco.why}.`;
}

/**
 * Floating right panel — shows when an object is selected.
 * Position, rotation, gizmo controls, clone/change/delete actions.
 */
export default function ObjectEditorPanel() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const objectAPI = toolAPIs.object;

    const selected = useObjectStore((s) => s.selected);
    const objID = useObjectStore((s) => s.objID);
    const uid = useObjectStore((s) => s.uid);
    const short0 = useObjectStore((s) => s.short0);
    const regionKey = useObjectStore((s) => s.regionKey);
    const extraInfo = useObjectStore((s) => s.extraInfo);
    const objPath = useObjectStore((s) => s.objPath);
    const isStatic = useObjectStore((s) => s.isStatic);
    const isBig = useObjectStore((s) => s.isBig);
    const isStruct = useObjectStore((s) => s.isStruct);
    const lodGroup = useObjectStore((s) => s.lodGroup);

    const posX = useObjectStore((s) => s.posX);
    const posY = useObjectStore((s) => s.posY);
    const posZ = useObjectStore((s) => s.posZ);
    const sliderXMin = useObjectStore((s) => s.sliderXMin);
    const sliderXMax = useObjectStore((s) => s.sliderXMax);
    const sliderYMin = useObjectStore((s) => s.sliderYMin);
    const sliderYMax = useObjectStore((s) => s.sliderYMax);
    const sliderZMin = useObjectStore((s) => s.sliderZMin);
    const sliderZMax = useObjectStore((s) => s.sliderZMax);
    const rotYaw = useObjectStore((s) => s.rotYaw);
    const gizmoMode = useObjectStore((s) => s.gizmoMode);
    const stickToGround = useObjectStore((s) => s.stickToGround);

    if (!selected) return null;

    const bool = (v) => (v ? 'ON' : 'OFF');
    const lodStr = (v) => `LOD ${v}`;
    const staticReco = recommendStatic(objPath);
    const lodReco = recommendLOD(objPath);
    const bigReco = recommendBig(objPath);
    const structReco = recommendStruct(objPath);

    const staticRecoText = recoLine(staticReco, bool);
    const lodRecoText = recoLine(lodReco, lodStr);
    const bigRecoText = recoLine(bigReco, bool);
    const structRecoText = recoLine(structReco, bool);

    return (
        <GlassPanel
            id="object-editor"
            title={t('mapEditor.object.title')}
            onClose={() => objectAPI?.deselectObject()}
            style={{ position: 'absolute', top: 50, right: 10, width: 220, zIndex: 100 }}
        >
            {/* ── Info ── */}
            <p className="obj-id" style={{ fontSize: 11, color: '#aaa', margin: '0 0 2px', lineHeight: 1.4 }}>
                {t('mapEditor.object.id')}: <b>{objID}</b> | {t('mapEditor.object.uid')}: <b>{uid}</b> |{' '}
                {t('mapEditor.object.short0')}: <b>{short0}</b> | {t('mapEditor.object.region')}: <b>{regionKey}</b>
            </p>
            <p style={{ fontSize: 11, color: '#999', margin: '4px 0 0', wordBreak: 'break-all', lineHeight: 1.4 }}>
                {extraInfo}
            </p>

            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <label
                    style={{
                        fontSize: 12,
                        color: '#aaa',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                    }}
                >
                    <input
                        type="checkbox"
                        checked={isStatic}
                        style={{ accentColor: '#e8c547', cursor: 'pointer' }}
                        onChange={(e) => objectAPI?.setStatic(e.target.checked)}
                    />{' '}
                    {t('mapEditor.object.static')}
                    <InfoIcon text={STATIC_INFO} reco={staticRecoText} />
                </label>
                <label
                    style={{
                        fontSize: 12,
                        color: '#aaa',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                    }}
                >
                    <input
                        type="checkbox"
                        checked={isBig}
                        style={{ accentColor: '#e8c547', cursor: 'pointer' }}
                        onChange={(e) => objectAPI?.setBig(e.target.checked)}
                    />{' '}
                    {t('mapEditor.object.big')}
                    <InfoIcon text={BIG_INFO} reco={bigRecoText} />
                </label>
                <label
                    style={{
                        fontSize: 12,
                        color: '#aaa',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                    }}
                >
                    <input
                        type="checkbox"
                        checked={isStruct}
                        style={{ accentColor: '#e8c547', cursor: 'pointer' }}
                        onChange={(e) => objectAPI?.setStruct(e.target.checked)}
                    />{' '}
                    {t('mapEditor.object.struct')}
                    <InfoIcon text={STRUCT_INFO} reco={structRecoText} />
                </label>
            </div>
            {isStruct && (
                <div style={{ marginTop: 4, fontSize: 11, color: '#ff8a65', lineHeight: 1.35 }}>
                    ⚠ The game client will not draw this object from the map (skip flag); its navmesh still
                    blocks. Only right for structures the server spawns itself.
                </div>
            )}

            {/* ── LOD ── */}
            <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12, color: '#aaa', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    LOD
                    <InfoIcon text={LOD_INFO} reco={lodRecoText} />
                </span>
                <select
                    value={lodGroup ?? 2}
                    onChange={(e) => objectAPI?.setLodGroup(Number(e.target.value))}
                    style={{
                        flex: 1,
                        padding: '3px 6px',
                        fontSize: 11,
                        background: 'rgba(0,0,0,0.25)',
                        border: '1px solid rgba(255,255,255,0.08)',
                        borderRadius: 4,
                        color: '#e0e0e8',
                        outline: 'none',
                        cursor: 'pointer',
                        // Dark native popup: otherwise the light option text is
                        // drawn on the OS's white list (unreadable on Windows).
                        colorScheme: 'dark',
                    }}
                >
                    <option value={0}>0 (unused)</option>
                    <option value={1}>1 (unused)</option>
                    <option value={2}>2 (default)</option>
                    <option value={3}>3</option>
                </select>
            </div>

            {/* ── Position ── */}
            <div style={{ marginTop: 10 }}>
                <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.object.position')}</p>
                {[
                    { axis: 'X', value: posX, min: sliderXMin, max: sliderXMax, color: '#e85347' },
                    { axis: 'Y', value: posY, min: sliderYMin, max: sliderYMax, color: '#47e853' },
                    { axis: 'Z', value: posZ, min: sliderZMin, max: sliderZMax, color: '#4787e8' },
                ].map(({ axis, value, min, max, color }) => (
                    <div key={axis}>
                        <div className="editor-row">
                            <label>{axis}</label>
                            <input
                                type="number"
                                step={1}
                                value={value}
                                onChange={(e) => objectAPI?.setPosition(axis.toLowerCase(), parseFloat(e.target.value))}
                            />
                        </div>
                        <input
                            type="range"
                            min={min}
                            max={max}
                            step={1}
                            value={value}
                            style={{ width: '100%', margin: '2px 0 4px', accentColor: color, cursor: 'pointer' }}
                            onChange={(e) => objectAPI?.setPosition(axis.toLowerCase(), parseFloat(e.target.value))}
                        />
                    </div>
                ))}
            </div>

            {/* ── Rotation ── */}
            <div style={{ marginTop: 10 }}>
                <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.object.rotation')}</p>
                <div className="editor-row">
                    <label>Y</label>
                    <input
                        type="number"
                        step={1}
                        min={-360}
                        max={360}
                        value={rotYaw}
                        onChange={(e) => objectAPI?.setRotation(parseFloat(e.target.value))}
                    />
                    <span style={{ fontSize: 11, color: '#666' }}>&deg;</span>
                </div>
                <input
                    type="range"
                    min={-360}
                    max={360}
                    step={1}
                    value={rotYaw}
                    style={{ width: '100%', marginTop: 4, accentColor: '#e8c547', cursor: 'pointer' }}
                    onChange={(e) => objectAPI?.setRotation(parseFloat(e.target.value))}
                />
                <div style={{ display: 'flex', gap: 4, marginTop: 5 }}>
                    {[-90, -45, 45, 90].map((deg) => (
                        <button
                            key={deg}
                            className="btn-secondary"
                            style={{ flex: 1, margin: 0, fontSize: 11, padding: '4px 0' }}
                            onClick={() => objectAPI?.rotateBy(deg)}
                        >
                            {deg > 0 ? '+' : ''}
                            {deg}&deg;
                        </button>
                    ))}
                </div>
            </div>

            {/* ── Gizmo ── */}
            <div style={{ marginTop: 10 }}>
                <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.object.gizmo')}</p>
                <div className="camera-toggle" style={{ marginBottom: 6 }}>
                    {GIZMO_MODES.map((m) => (
                        <button
                            key={m.key}
                            className={`btn-toggle ${gizmoMode === m.key ? 'active' : ''}`}
                            onClick={() => objectAPI?.setGizmoMode(m.key)}
                        >
                            {t(m.labelKey)}
                        </button>
                    ))}
                </div>
            </div>

            {/* ── Quick Actions ── */}
            <div className="obj-editor-actions" style={{ marginTop: 10 }}>
                <button className="btn-secondary" style={{ flex: 1 }} onClick={() => objectAPI?.stickToGround()}>
                    {t('mapEditor.object.snapToGround')}
                </button>
                <button className="btn-secondary" style={{ flex: 1 }} onClick={() => objectAPI?.resetPosition()}>
                    {t('mapEditor.object.resetPosition')}
                </button>
            </div>

            {/* ── Actions ── */}
            <div className="obj-editor-actions">
                <button className="btn-secondary" onClick={() => objectAPI?.cloneObject()}>
                    {t('mapEditor.object.clone')}
                </button>
                <button className="btn-secondary" onClick={() => objectAPI?.changeObject()}>
                    {t('mapEditor.object.change')}
                </button>
            </div>

            <div className="editor-shortcuts">
                <p>{t('mapEditor.object.shortcutsLine1')}</p>
                <p>{t('mapEditor.object.shortcutsLine2')}</p>
                <p>{t('mapEditor.object.shortcutsLine3')}</p>
            </div>

            <button className="btn-danger" onClick={() => objectAPI?.showDeleteConfirm()}>
                {t('mapEditor.object.deleteObject')}
            </button>
        </GlassPanel>
    );
}
