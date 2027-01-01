'use client';

import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useComposeStore } from '@/features/editor/map/state/compose-store';
import { useComposePresetsStore } from '@/features/editor/map/state/compose-presets-store';
import { useComposeBiomesStore } from '@/features/editor/map/state/compose-biomes-store';
import { useT } from '@/shared/i18n/i18n';
import ComposeObjectPickerModal from './ComposeObjectPickerModal';

// Small (i) icon with a portal-based tooltip. The bubble is rendered into
// document.body so no parent overflow:hidden / scroll container can clip it,
// and it appears immediately on hover (no 700ms native delay).
function InfoTip({ text }) {
    const iconRef = useRef(null);
    const [pos, setPos] = useState(null); // { left, top } or null

    if (!text) return null;

    const onEnter = () => {
        const rect = iconRef.current?.getBoundingClientRect();
        if (!rect) return;
        // Place the bubble to the left of the icon so it stays inside the
        // viewport on a right-side panel. Anchor by the icon's right edge.
        setPos({ right: window.innerWidth - rect.left + 6, top: rect.top + rect.height / 2 });
    };
    const onLeave = () => setPos(null);

    return (
        <>
            <span
                ref={iconRef}
                onMouseEnter={onEnter}
                onMouseLeave={onLeave}
                aria-label={text}
                style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 13,
                    height: 13,
                    marginLeft: 4,
                    borderRadius: '50%',
                    background: '#2a3a5a',
                    color: '#cdd',
                    fontSize: 9,
                    fontWeight: 700,
                    fontStyle: 'italic',
                    fontFamily: 'serif',
                    cursor: 'help',
                    userSelect: 'none',
                    flex: '0 0 auto',
                }}
            >
                i
            </span>
            {pos &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        role="tooltip"
                        style={{
                            position: 'fixed',
                            right: pos.right,
                            top: pos.top,
                            transform: 'translateY(-50%)',
                            maxWidth: 280,
                            padding: '6px 10px',
                            background: 'rgba(18, 22, 34, 0.98)',
                            border: '1px solid #3a5a8a',
                            borderRadius: 5,
                            color: '#e0e6f0',
                            fontSize: 11,
                            lineHeight: 1.4,
                            boxShadow: '0 4px 14px rgba(0,0,0,0.5)',
                            zIndex: 10000,
                            pointerEvents: 'none',
                            whiteSpace: 'normal',
                        }}
                    >
                        {text}
                    </div>,
                    document.body,
                )}
        </>
    );
}

function Slider({ label, info, min, max, step = 1, value, onChange, suffix, display }) {
    return (
        <div className="load-controls" style={{ marginBottom: 4 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ flex: '0 0 90px', fontSize: 11, display: 'flex', alignItems: 'center' }}>
                    {label}
                    <InfoTip text={info} />
                </span>
                <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    onChange={(e) => onChange(Number(e.target.value))}
                    style={{ flex: 1, minWidth: 0 }}
                />
                <span style={{ flex: '0 0 50px', textAlign: 'right', fontSize: 11, color: '#cdd' }}>
                    {display != null ? display : `${value}${suffix || ''}`}
                </span>
            </label>
        </div>
    );
}

function shortName(path) {
    if (!path) return '';
    return (path.split('/').pop() || path).replace(/\.[^.]+$/, '');
}

export default function ComposeToolsSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const loader = useEditorStore((s) => s.loader);
    const composeAPI = toolAPIs.compose;

    // Compose store
    const picks = useComposeStore((s) => s.picks);
    const profileKey = useComposeStore((s) => s.profileKey);
    const density = useComposeStore((s) => s.density);
    const spacing = useComposeStore((s) => s.spacing);
    const maxSlopeDeg = useComposeStore((s) => s.maxSlopeDeg);
    const clusterStrength = useComposeStore((s) => s.clusterStrength);
    const yawJitter = useComposeStore((s) => s.yawJitter);
    const polygonPoints = useComposeStore((s) => s.polygonPoints);
    const avoidExisting = useComposeStore((s) => s.avoidExisting);
    const avoidExistingRadius = useComposeStore((s) => s.avoidExistingRadius);
    const seed = useComposeStore((s) => s.seed);
    const activePresetId = useComposeStore((s) => s.activePresetId);
    const activeBiomeId = useComposeStore((s) => s.activeBiomeId);
    const loadBiomePicks = useComposeStore((s) => s.loadBiomePicks);
    const setActiveBiomeId = useComposeStore((s) => s.setActiveBiomeId);
    const snapshotPicksFull = useComposeStore((s) => s.snapshotPicks);
    const preview = useComposeStore((s) => s.preview);
    const busy = useComposeStore((s) => s.busy);
    const setParam = useComposeStore((s) => s.setParam);
    const applyPresetParams = useComposeStore((s) => s.applyPresetParams);
    const applyPresetPicks = useComposeStore((s) => s.applyPresetPicks);
    const setActivePresetId = useComposeStore((s) => s.setActivePresetId);
    const snapshotForPreset = useComposeStore((s) => s.snapshotForPreset);
    const snapshotPicks = useComposeStore((s) => s.snapshotPicks);

    // Presets store
    const builtin = useComposePresetsStore((s) => s.builtin);
    const userPresets = useComposePresetsStore((s) => s.user);
    const saveAsNew = useComposePresetsStore((s) => s.saveAsNew);
    const deletePreset = useComposePresetsStore((s) => s.delete);

    // Biomes store (object-bundle library, independent from scatter params)
    const builtinBiomes = useComposeBiomesStore((s) => s.builtin);
    const userBiomes = useComposeBiomesStore((s) => s.user);
    const saveBiomeAsNew = useComposeBiomesStore((s) => s.saveAsNew);
    const deleteBiome = useComposeBiomesStore((s) => s.delete);
    const findBiome = useComposeBiomesStore((s) => s.findById);

    const [pickerOpen, setPickerOpen] = useState(false);

    const onPickConfirm = useCallback(
        (objID) => {
            composeAPI?.selectObject?.(objID);
        },
        [composeAPI],
    );

    const onPresetChange = useCallback(
        (e) => {
            const id = e.target.value;
            if (!id) {
                setActivePresetId(null);
                return;
            }
            const preset =
                builtin.find((p) => p.id === id) || userPresets.find((p) => p.id === id);
            if (!preset) return;
            applyPresetParams(preset.params);
            if (preset.picks && preset.picks.length > 0) {
                const ifoMap = loader?.objectLoader?.objectInfoMap;
                applyPresetPicks(preset.picks, (objID) => ifoMap?.get(objID)?.path || '');
            }
            setActivePresetId(id);
        },
        [builtin, userPresets, applyPresetParams, applyPresetPicks, setActivePresetId, loader],
    );

    const onSavePreset = useCallback(() => {
        const name = window.prompt('Preset name:', 'My preset');
        if (!name) return;
        const params = snapshotForPreset();
        const presetPicks = snapshotPicks();
        const id = saveAsNew({ name, description: '', params, picks: presetPicks });
        setActivePresetId(id);
    }, [snapshotForPreset, snapshotPicks, saveAsNew, setActivePresetId]);

    const onBiomeChange = useCallback(
        (e) => {
            const id = e.target.value;
            if (!id) {
                setActiveBiomeId(null);
                return;
            }
            const biome = findBiome(id);
            if (!biome) return;
            const ifoMap = loader?.objectLoader?.objectInfoMap;
            loadBiomePicks(biome.picks || [], (objID) => ifoMap?.get(objID)?.path || '');
            setActiveBiomeId(id);
        },
        [findBiome, loadBiomePicks, setActiveBiomeId, loader],
    );

    const onSaveBiome = useCallback(() => {
        if (picks.length === 0) return;
        const name = window.prompt('Biome name:', 'My biome');
        if (!name) return;
        const id = saveBiomeAsNew({ name, description: '', picks: snapshotPicksFull() });
        setActiveBiomeId(id);
    }, [picks.length, saveBiomeAsNew, snapshotPicksFull, setActiveBiomeId]);

    const onDeleteBiome = useCallback(() => {
        if (!activeBiomeId || activeBiomeId.startsWith('builtin-biome:')) return;
        if (!window.confirm('Delete this biome?')) return;
        deleteBiome(activeBiomeId);
        setActiveBiomeId(null);
    }, [activeBiomeId, deleteBiome, setActiveBiomeId]);

    const isUserBiome = activeBiomeId && !activeBiomeId.startsWith('builtin-biome:');

    const onDeletePreset = useCallback(() => {
        if (!activePresetId || activePresetId.startsWith('builtin:')) return;
        if (!window.confirm('Delete this preset?')) return;
        deletePreset(activePresetId);
        setActivePresetId(null);
    }, [activePresetId, deletePreset, setActivePresetId]);

    const onRandomizeSeed = useCallback(() => {
        setParam('seed', Math.floor(Math.random() * 0x7fffffff));
    }, [setParam]);

    const isUserPreset = activePresetId && !activePresetId.startsWith('builtin:');
    const hasPicks = picks.length > 0;
    const hasPolygon = polygonPoints.length >= 3;
    const canRun = hasPicks && hasPolygon && !busy;

    return (
        <div id="compose-tools-section" className="ctx-section">
            <h3>{t('mapEditor.compose.title') || 'Compose'}</h3>

            {/* ── Object picks list = Biome ─────────────────── */}
            <div style={{ marginBottom: 8 }}>
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 4,
                    }}
                >
                    <p style={{ fontSize: 10, color: '#888', margin: 0 }}>
                        {t('mapEditor.compose.biome') || 'Biome'} ({picks.length})
                    </p>
                    {hasPicks && (
                        <button
                            type="button"
                            onClick={() => composeAPI?.clearPicks?.()}
                            title={t('mapEditor.compose.clearAll') || 'Clear all'}
                            style={{
                                padding: '0 4px',
                                background: 'transparent',
                                border: '1px solid #3a4a6a',
                                borderRadius: 3,
                                color: '#9aa',
                                cursor: 'pointer',
                                fontSize: 10,
                            }}
                        >
                            ✕ {t('mapEditor.compose.clearAll') || 'Clear'}
                        </button>
                    )}
                </div>

                {/* Biome library selector */}
                <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
                    <select
                        value={activeBiomeId || ''}
                        onChange={onBiomeChange}
                        title={t('mapEditor.compose.selectBiome') || 'Load a saved biome'}
                        style={{
                            flex: 1,
                            minWidth: 0,
                            maxWidth: '100%',
                            padding: '4px',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            color: '#cdd',
                            fontSize: 11,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        <option value="">— {t('mapEditor.compose.selectBiome') || 'Select a biome…'} —</option>
                        {builtinBiomes.length > 0 && (
                            <optgroup label="Built-in">
                                {builtinBiomes.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </optgroup>
                        )}
                        {userBiomes.length > 0 && (
                            <optgroup label="Your biomes">
                                {userBiomes.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </optgroup>
                        )}
                    </select>
                    <button
                        type="button"
                        onClick={onSaveBiome}
                        disabled={!hasPicks}
                        title={t('mapEditor.compose.saveBiome') || 'Create biome from current selection'}
                        style={{
                            padding: '4px 8px',
                            background: hasPicks ? '#2a6a3a' : '#1a2030',
                            border: `1px solid ${hasPicks ? '#3a8a4a' : '#2a3a5a'}`,
                            borderRadius: 3,
                            color: '#fff',
                            cursor: hasPicks ? 'pointer' : 'not-allowed',
                            fontSize: 11,
                            opacity: hasPicks ? 1 : 0.5,
                        }}
                    >
                        +
                    </button>
                    {isUserBiome && (
                        <button
                            type="button"
                            onClick={onDeleteBiome}
                            title={t('mapEditor.compose.deleteBiome') || 'Delete biome'}
                            style={{
                                padding: '4px 8px',
                                background: '#6a2a2a',
                                border: '1px solid #8a3a3a',
                                borderRadius: 3,
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: 11,
                            }}
                        >
                            ✕
                        </button>
                    )}
                </div>

                {hasPicks && (
                    <div
                        style={{
                            maxHeight: 140,
                            overflowY: 'auto',
                            background: '#0e1320',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            marginBottom: 4,
                        }}
                    >
                        {picks.map((p) => {
                            const totalWeight = picks.reduce((sum, q) => sum + Math.max(0, q.weight || 0), 0);
                            const w = Math.max(0, p.weight || 0);
                            const rawPct = totalWeight > 0 ? (w / totalWeight) * 100 : 0;
                            const pct = w > 0 ? Math.max(1, Math.round(rawPct)) : 0;
                            const setW = (w) =>
                                composeAPI?.setPickWeight?.(p.objID, Math.max(0, Math.round(w)));
                            return (
                                <div
                                    key={p.objID}
                                    style={{
                                        padding: '6px 8px',
                                        borderBottom: '1px solid #1a2030',
                                    }}
                                >
                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 6,
                                            marginBottom: 4,
                                        }}
                                    >
                                        <div
                                            style={{
                                                flex: 1,
                                                minWidth: 0,
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                                color: '#cdd',
                                                fontSize: 11,
                                            }}
                                            title={p.path}
                                        >
                                            <b>#{p.objID}</b> {shortName(p.path)}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => composeAPI?.removePick?.(p.objID)}
                                            title={t('mapEditor.compose.removePick') || 'Remove'}
                                            style={{
                                                padding: '1px 6px',
                                                background: 'transparent',
                                                border: '1px solid #6a3a3a',
                                                borderRadius: 2,
                                                color: '#caa',
                                                cursor: 'pointer',
                                                fontSize: 11,
                                            }}
                                        >
                                            ✕
                                        </button>
                                    </div>
                                    {picks.length > 1 && (
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: 4,
                                                fontSize: 10,
                                                color: '#9aa',
                                            }}
                                            title={
                                                t('mapEditor.compose.weightHint') ||
                                                'Relative weight: higher = picked more often. 0 disables.'
                                            }
                                        >
                                            <span style={{ flex: '0 0 44px' }}>
                                                {t('mapEditor.compose.weight') || 'Weight'}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setW((p.weight || 0) - 1)}
                                                disabled={(p.weight || 0) <= 0}
                                                style={{
                                                    width: 20,
                                                    padding: 0,
                                                    background: '#1a2030',
                                                    border: '1px solid #2a3a5a',
                                                    borderRadius: 2,
                                                    color: '#cdd',
                                                    cursor: (p.weight || 0) <= 0 ? 'not-allowed' : 'pointer',
                                                    fontSize: 11,
                                                    opacity: (p.weight || 0) <= 0 ? 0.4 : 1,
                                                }}
                                            >
                                                −
                                            </button>
                                            <input
                                                type="number"
                                                min={0}
                                                step={1}
                                                value={Math.round(p.weight || 0)}
                                                onChange={(e) => setW(Number(e.target.value) || 0)}
                                                style={{
                                                    width: 40,
                                                    padding: '1px 4px',
                                                    background: '#1a2030',
                                                    border: '1px solid #2a3a5a',
                                                    borderRadius: 2,
                                                    color: '#cdd',
                                                    fontSize: 11,
                                                    textAlign: 'center',
                                                }}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setW((p.weight || 0) + 1)}
                                                style={{
                                                    width: 20,
                                                    padding: 0,
                                                    background: '#1a2030',
                                                    border: '1px solid #2a3a5a',
                                                    borderRadius: 2,
                                                    color: '#cdd',
                                                    cursor: 'pointer',
                                                    fontSize: 11,
                                                }}
                                            >
                                                +
                                            </button>
                                            <span style={{ flex: 1, textAlign: 'right', color: '#e8c547' }}>
                                                {pct}%
                                            </span>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}

                <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    style={{
                        width: '100%',
                        padding: '6px 8px',
                        background: hasPicks ? '#1a2030' : '#2a4a6a',
                        border: `1px solid ${hasPicks ? '#2a3a5a' : '#3a5a8a'}`,
                        borderRadius: 3,
                        fontSize: 11,
                        color: hasPicks ? '#cdd' : '#fff',
                        cursor: 'pointer',
                    }}
                >
                    + {hasPicks
                        ? t('mapEditor.compose.addMoreObject') || 'Add another object'
                        : t('mapEditor.compose.pickObject') || 'Pick an object…'}
                </button>
                {hasPicks && (
                    <div style={{ fontSize: 10, color: '#e8c547', marginTop: 2 }}>
                        {t('mapEditor.compose.profile') || 'Profile'}: {profileKey}
                    </div>
                )}
            </div>

            <ComposeObjectPickerModal
                open={pickerOpen}
                onClose={() => setPickerOpen(false)}
                onConfirm={onPickConfirm}
            />

            {/* ── Presets ───────────────────────────────────── */}
            <div style={{ marginBottom: 8 }}>
                <p style={{ fontSize: 10, color: '#888', margin: '0 0 4px' }}>
                    {t('mapEditor.compose.preset') || 'Preset'}
                </p>
                <div style={{ display: 'flex', gap: 4 }}>
                    <select
                        value={activePresetId || ''}
                        onChange={onPresetChange}
                        style={{
                            flex: 1,
                            minWidth: 0,
                            maxWidth: '100%',
                            padding: '4px',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            color: '#cdd',
                            fontSize: 11,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        <option value="">— Custom —</option>
                        <optgroup label="Built-in">
                            {builtin.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                        </optgroup>
                        {userPresets.length > 0 && (
                            <optgroup label="User">
                                {userPresets.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </optgroup>
                        )}
                    </select>
                    <button
                        onClick={onSavePreset}
                        title={t('mapEditor.compose.savePreset') || 'Save current as preset'}
                        style={{
                            padding: '4px 8px',
                            background: '#2a6a3a',
                            border: '1px solid #3a8a4a',
                            borderRadius: 3,
                            color: '#fff',
                            cursor: 'pointer',
                            fontSize: 11,
                        }}
                    >
                        +
                    </button>
                    {isUserPreset && (
                        <button
                            onClick={onDeletePreset}
                            title={t('mapEditor.compose.deletePreset') || 'Delete preset'}
                            style={{
                                padding: '4px 8px',
                                background: '#6a2a2a',
                                border: '1px solid #8a3a3a',
                                borderRadius: 3,
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: 11,
                            }}
                        >
                            ✕
                        </button>
                    )}
                </div>
            </div>

            {/* ── Scatter parameters ────────────────────────── */}
            <Slider
                label={t('mapEditor.compose.density') || 'Density'}
                info="Target number of placements per region. Higher = more objects placed."
                min={1}
                max={500}
                value={density}
                onChange={(v) => setParam('density', v)}
            />
            <Slider
                label={t('mapEditor.compose.spacing') || 'Spacing'}
                info="Minimum distance (world units) between two placements. Higher = more spread out; lower = denser but risks overlap."
                min={1}
                max={100}
                value={spacing}
                onChange={(v) => setParam('spacing', v)}
            />
            <Slider
                label={t('mapEditor.compose.maxSlope') || 'Max slope'}
                info="Skip terrain steeper than this angle (objects won't be placed on cliffs). 90° = no filter, place anywhere."
                min={0}
                max={90}
                value={maxSlopeDeg}
                onChange={(v) => setParam('maxSlopeDeg', v)}
                suffix="°"
            />
            <Slider
                label={t('mapEditor.compose.cluster') || 'Cluster'}
                info="0 = uniform spread (even Poisson distribution). 1 = tight clusters (groups of objects around random seed points). Intermediate values mix both."
                min={0}
                max={1}
                step={0.05}
                value={clusterStrength}
                onChange={(v) => setParam('clusterStrength', v)}
            />
            <Slider
                label={t('mapEditor.compose.yawJitter') || 'Yaw jitter'}
                info="Random rotation (yaw) applied to each placement. 0° = all aligned the same way. 360° = fully random rotation per object."
                min={0}
                max={360}
                value={yawJitter}
                onChange={(v) => setParam('yawJitter', v)}
                suffix="°"
            />

            {/* ── Polygon area ──────────────────────────────── */}
            <div
                style={{
                    borderTop: '1px solid rgba(255,255,255,0.06)',
                    paddingTop: 6,
                    marginTop: 6,
                    marginBottom: 6,
                }}
            >
                <p style={{ fontSize: 10, color: '#e8c547', margin: '0 0 4px', textTransform: 'uppercase' }}>
                    Polygon area
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <span style={{ flex: 1, fontSize: 11, color: '#9aa' }}>
                        {polygonPoints.length === 0
                            ? 'Click on the terrain to drop polygon points'
                            : polygonPoints.length < 3
                                ? `${polygonPoints.length} point${polygonPoints.length === 1 ? '' : 's'} — need ≥3 to close`
                                : `${polygonPoints.length} points — area closed`}
                    </span>
                    <InfoTip text="The polygon defines the area where objects will scatter. Click on the terrain (left-click) to drop a point. The polygon closes automatically once you have ≥3 points (last → first edge is shown dashed). Preview/Apply only place inside the polygon." />
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                    <button
                        type="button"
                        onClick={() => composeAPI?.removeLastPolygonPoint?.()}
                        disabled={busy || polygonPoints.length === 0}
                        style={{
                            flex: 1,
                            fontSize: 11,
                            padding: '4px 6px',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            color: polygonPoints.length === 0 ? '#556' : '#cdd',
                            cursor: polygonPoints.length === 0 ? 'not-allowed' : 'pointer',
                        }}
                    >
                        Undo last point
                    </button>
                    <button
                        type="button"
                        onClick={() => composeAPI?.clearPolygon?.()}
                        disabled={busy || polygonPoints.length === 0}
                        style={{
                            flex: 1,
                            fontSize: 11,
                            padding: '4px 6px',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            color: polygonPoints.length === 0 ? '#556' : '#cdd',
                            cursor: polygonPoints.length === 0 ? 'not-allowed' : 'pointer',
                        }}
                    >
                        Clear polygon
                    </button>
                </div>
            </div>

            {/* ── Collision avoidance ───────────────────────── */}
            <div className="load-controls" style={{ marginBottom: 4 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                    <input
                        type="checkbox"
                        checked={avoidExisting}
                        onChange={(e) => setParam('avoidExisting', e.target.checked)}
                    />
                    <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                        {t('mapEditor.compose.avoidExisting') || 'Avoid existing objects'}
                        <InfoTip text="When enabled, new placements that fall within the Avoid radius of an existing object in the region will be skipped — prevents the new scatter from overlapping trees, rocks, etc. that were already placed." />
                    </span>
                </label>
            </div>
            {avoidExisting && (
                <Slider
                    label={t('mapEditor.compose.avoidRadius') || 'Avoid radius'}
                    info="Minimum distance (world units) a new placement must keep from any existing object. Higher = more breathing room around things already on the map. Only used when Avoid existing is on."
                    min={1}
                    max={50}
                    value={avoidExistingRadius}
                    onChange={(v) => setParam('avoidExistingRadius', v)}
                />
            )}

            {/* ── Seed ──────────────────────────────────────── */}
            <div className="load-controls" style={{ marginBottom: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ flex: '0 0 90px', fontSize: 11, display: 'flex', alignItems: 'center' }}>
                        {t('mapEditor.compose.seed') || 'Seed'}
                        <InfoTip text="Random seed for the placement algorithm. Same seed + same parameters = same result (reproducible). Use the ↻ button to roll a new seed if you don't like the current layout." />
                    </span>
                    <input
                        type="number"
                        value={seed}
                        onChange={(e) => setParam('seed', Number(e.target.value) | 0)}
                        style={{
                            flex: 1,
                            padding: '2px 4px',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            color: '#cdd',
                            fontSize: 11,
                        }}
                    />
                    <button
                        onClick={onRandomizeSeed}
                        title={t('mapEditor.compose.randomizeSeed') || 'Randomize'}
                        style={{
                            padding: '2px 6px',
                            background: '#2a3a5a',
                            border: '1px solid #4a5a7a',
                            borderRadius: 3,
                            color: '#cdd',
                            cursor: 'pointer',
                            fontSize: 11,
                        }}
                    >
                        ↻
                    </button>
                </label>
            </div>

            {/* ── Actions ───────────────────────────────────── */}
            <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                <button
                    disabled={!canRun}
                    onClick={() => composeAPI?.preview?.()}
                    style={{
                        flex: 1,
                        padding: '6px 0',
                        background: canRun ? '#2a4a6a' : '#1a2030',
                        border: '1px solid #3a5a8a',
                        borderRadius: 3,
                        color: '#fff',
                        cursor: canRun ? 'pointer' : 'not-allowed',
                        fontSize: 11,
                        opacity: canRun ? 1 : 0.5,
                    }}
                >
                    {t('mapEditor.compose.preview') || 'Preview'}
                </button>
                <button
                    disabled={!canRun || !preview}
                    onClick={() => composeAPI?.apply?.()}
                    style={{
                        flex: 1,
                        padding: '6px 0',
                        background: canRun && preview ? '#2a6a3a' : '#1a2030',
                        border: '1px solid #3a8a4a',
                        borderRadius: 3,
                        color: '#fff',
                        cursor: canRun && preview ? 'pointer' : 'not-allowed',
                        fontSize: 11,
                        opacity: canRun && preview ? 1 : 0.5,
                    }}
                >
                    {t('mapEditor.compose.apply') || 'Apply'}
                </button>
            </div>
            {preview && (
                <button
                    onClick={() => composeAPI?.clearPreview?.()}
                    style={{
                        width: '100%',
                        marginTop: 4,
                        padding: '3px 0',
                        background: 'transparent',
                        border: '1px solid #3a4a6a',
                        borderRadius: 3,
                        color: '#aac',
                        cursor: 'pointer',
                        fontSize: 10,
                    }}
                >
                    {t('mapEditor.compose.clearPreview') || 'Clear preview'}
                </button>
            )}

            {/* ── Status line ───────────────────────────────── */}
            <p className="hint" style={{ marginTop: 8, fontSize: 10 }}>
                {busy
                    ? t('mapEditor.compose.busy') || 'Working…'
                    : preview
                      ? `${preview.positions.length} placement(s) across ${preview.regionsTouched.length} region(s)` +
                        (preview.skipped ? ` (${preview.skipped} skipped)` : '')
                      : !hasPicks
                        ? t('mapEditor.compose.hintPickObject') ||
                          'Pick at least one object, then draw a polygon on the terrain.'
                        : !hasPolygon
                          ? 'Click on the terrain to drop polygon points (need ≥3 to close the area).'
                          : t('mapEditor.compose.hintReady') || 'Preview to validate, then Apply to place.'}
            </p>
        </div>
    );
}
