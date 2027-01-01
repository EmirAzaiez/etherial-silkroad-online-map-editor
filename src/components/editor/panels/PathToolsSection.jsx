'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { usePathStore } from '@/features/editor/map/state/path-store';
import { usePathBiomesStore } from '@/features/editor/map/state/path-biomes-store';
import { useT } from '@/shared/i18n/i18n';
import PathBiomeEditorModal from './PathBiomeEditorModal';

function InfoTip({ text }) {
    const iconRef = useRef(null);
    const [pos, setPos] = useState(null);
    if (!text) return null;
    const onEnter = () => {
        const rect = iconRef.current?.getBoundingClientRect();
        if (!rect) return;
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
            {pos && typeof document !== 'undefined' && createPortal(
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

function Slider({ label, info, min, max, step = 1, value, onChange, display, suffix }) {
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

function BandRow({ label, info, ids, accent }) {
    const isEmpty = !ids || ids.length === 0;
    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, marginBottom: 2 }}>
            <span style={{ flex: '0 0 64px', color: '#8aa', display: 'flex', alignItems: 'center' }}>
                {label}
                <InfoTip text={info} />
            </span>
            <span
                style={{
                    flex: 1,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    color: isEmpty ? '#556' : accent,
                    fontStyle: isEmpty ? 'italic' : 'normal',
                }}
            >
                {isEmpty ? '—' : ids.join(', ')}
            </span>
        </div>
    );
}

export default function PathToolsSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const pathAPI = toolAPIs.path;

    const segments = usePathStore((s) => s.segments);
    const activeBiomeId = usePathStore((s) => s.activeBiomeId);
    const widthCellsOverride = usePathStore((s) => s.widthCellsOverride);
    const borderCellsOverride = usePathStore((s) => s.borderCellsOverride);
    const submainMixRate = usePathStore((s) => s.submainMixRate);
    const subborderRate = usePathStore((s) => s.subborderRate);
    const noiseAmount = usePathStore((s) => s.noiseAmount);
    const carveTerrain = usePathStore((s) => s.carveTerrain);
    const preview = usePathStore((s) => s.preview);
    const busy = usePathStore((s) => s.busy);

    const builtinBiomes = usePathBiomesStore((s) => s.builtin);
    const userBiomes = usePathBiomesStore((s) => s.user);
    const findBiome = usePathBiomesStore((s) => s.findById);
    const biome = activeBiomeId ? findBiome(activeBiomeId) : null;
    const isUserBiome = !!activeBiomeId && activeBiomeId.startsWith('user-path-biome:');

    const [modalOpen, setModalOpen] = useState(false);

    const effectiveWidth = widthCellsOverride ?? biome?.widthCells ?? 4;
    const effectiveBorder = borderCellsOverride ?? biome?.borderCells ?? 1;
    const maxBorder = Math.max(0, Math.floor(effectiveWidth / 2));

    const setActiveBiome = (id) => usePathStore.getState().setActiveBiomeId(id || null);
    const setWidth = (n) => usePathStore.getState().setWidthOverride(n);
    const setBorder = (n) => usePathStore.getState().setBorderOverride(n);
    const setSubmainRate = (n) => usePathStore.getState().setSubmainMixRate(n);
    const setSubborderRate = (n) => usePathStore.getState().setSubborderRate(n);
    const setNoise = (n) => usePathStore.getState().setNoiseAmount(n);
    const setCarve = (v) => usePathStore.getState().setCarveTerrain(v);

    const handleSaveNew = (data) => {
        const id = usePathBiomesStore.getState().saveAsNew(data);
        if (id) {
            setActiveBiome(id);
            setModalOpen(false);
        }
    };

    const handleDelete = () => {
        if (!isUserBiome) return;
        if (!confirm(`Delete biome "${biome.name}"?`)) return;
        usePathBiomesStore.getState().delete(activeBiomeId);
        setActiveBiome(null);
    };

    return (
        <div id="path-tools-section" className="ctx-section">
            <h3>{t('mapEditor.path.title') || 'Path'}</h3>

            <div className="load-controls" style={{ marginBottom: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ flex: '0 0 90px', fontSize: 11, display: 'flex', alignItems: 'center' }}>
                        Biome
                        <InfoTip text="Pre-configured road. Built-in biomes are sampled from real JMX biomes. Your saved biomes appear under 'My biomes' and can be deleted." />
                    </span>
                    <select
                        value={activeBiomeId || ''}
                        onChange={(e) => setActiveBiome(e.target.value)}
                        style={{
                            flex: 1,
                            minWidth: 0,
                            maxWidth: '100%',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            color: '#cdd',
                            fontSize: 11,
                            padding: '2px 4px',
                            borderRadius: 2,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                        }}
                    >
                        <option value="">— Select a biome —</option>
                        <optgroup label="Built-in">
                            {builtinBiomes.map((b) => (
                                <option key={b.id} value={b.id}>{b.name}</option>
                            ))}
                        </optgroup>
                        {userBiomes.length > 0 && (
                            <optgroup label="My biomes">
                                {userBiomes.map((b) => (
                                    <option key={b.id} value={b.id}>{b.name}</option>
                                ))}
                            </optgroup>
                        )}
                    </select>
                </label>
            </div>

            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                <button
                    type="button"
                    onClick={() => setModalOpen(true)}
                    title="Create a new biome from texture IDs"
                    style={{
                        flex: 1,
                        padding: '3px 6px',
                        background: '#1a2030',
                        border: '1px solid #3a5a8a',
                        color: '#cdd',
                        fontSize: 11,
                        borderRadius: 2,
                        cursor: 'pointer',
                    }}
                >
                    + New biome
                </button>
                <button
                    type="button"
                    onClick={handleDelete}
                    disabled={!isUserBiome}
                    title={isUserBiome ? 'Delete this biome' : 'Built-in biomes cannot be deleted'}
                    style={{
                        flex: 1,
                        padding: '3px 6px',
                        background: '#1a2030',
                        border: '1px solid #6a3a3a',
                        color: '#caa',
                        fontSize: 11,
                        borderRadius: 2,
                        cursor: isUserBiome ? 'pointer' : 'not-allowed',
                        opacity: isUserBiome ? 1 : 0.4,
                    }}
                >
                    Delete biome
                </button>
            </div>

            {biome?.description ? (
                <div style={{ fontSize: 10, color: '#8aa', marginBottom: 6, lineHeight: 1.3 }}>
                    {biome.description}
                </div>
            ) : null}

            {biome ? (
                <div
                    style={{
                        background: 'rgba(20, 26, 42, 0.7)',
                        border: '1px solid #2a3a5a',
                        borderRadius: 3,
                        padding: '4px 6px',
                        marginBottom: 8,
                    }}
                >
                    <BandRow label="Main" info="Dominant center textures." ids={biome.main} accent="#e8c547" />
                    <BandRow label="Submain" info="Stippled inside main." ids={biome.submain} accent="#6ad88f" />
                    <BandRow label="Border" info="Edge ring of the corridor." ids={biome.border} accent="#8ab4f8" />
                    <BandRow label="Subborder" info="Sparse outer ring." ids={biome.subborder} accent="#c4a3e8" />
                </div>
            ) : null}

            <Slider
                label="Width"
                info="Total corridor width in terrain cells (main + border combined). Subborder, if any, adds 1 extra cell on each side."
                min={1}
                max={12}
                value={effectiveWidth}
                onChange={setWidth}
                display={`${effectiveWidth} cell${effectiveWidth === 1 ? '' : 's'}`}
            />

            <Slider
                label="Wobble"
                info="Adds a smooth perpendicular meander so the road wanders instead of running in perfectly straight segments. 0% = straight polyline, 100% = strong wander (peak offset ≈ 1.5× the corridor half-width)."
                min={0}
                max={100}
                value={Math.round(noiseAmount * 100)}
                onChange={(n) => setNoise(n / 100)}
                display={`${Math.round(noiseAmount * 100)}%`}
            />

            <div className="load-controls" style={{ marginBottom: 4 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                    <input
                        type="checkbox"
                        checked={!!carveTerrain}
                        onChange={(e) => setCarve(e.target.checked)}
                    />
                    <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                        Carve terrain
                        <InfoTip text="On Apply, also lowers/raises vertex heights so the road sits IN the terrain instead of just being painted over hills and valleys. Heights inside the core band are blended toward the interpolated anchor Y; the border rings smoothstep back to the existing terrain. Recorded as a separate undo step from the texture paint." />
                    </span>
                </label>
            </div>

            {biome?.border && biome.border.length > 0 ? (
                <Slider
                    label="Border"
                    info="Thickness of the border ring on each side, in cells. The border eats into the main strip — a thicker border means less main visible."
                    min={0}
                    max={maxBorder}
                    value={Math.min(effectiveBorder, maxBorder)}
                    onChange={setBorder}
                    display={`${Math.min(effectiveBorder, maxBorder)} cell${effectiveBorder === 1 ? '' : 's'}`}
                />
            ) : null}

            {biome?.submain && biome.submain.length > 0 ? (
                <Slider
                    label="Submain mix"
                    info="How often submain textures replace main inside the road. 0% = pure main, 100% = pure submain."
                    min={0}
                    max={100}
                    value={Math.round(submainMixRate * 100)}
                    onChange={(n) => setSubmainRate(n / 100)}
                    display={`${Math.round(submainMixRate * 100)}%`}
                />
            ) : null}

            {biome?.subborder && biome.subborder.length > 0 ? (
                <Slider
                    label="Subborder"
                    info="Density of the outermost ring. 0% = invisible, 100% = a full extra cell of border."
                    min={0}
                    max={100}
                    value={Math.round(subborderRate * 100)}
                    onChange={(n) => setSubborderRate(n / 100)}
                    display={`${Math.round(subborderRate * 100)}%`}
                />
            ) : null}

            {(() => {
                const totalPoints = segments.reduce((sum, seg) => sum + seg.length, 0);
                const segmentCount = segments.filter((seg) => seg.length > 0).length;
                const currentSegLen = segments[segments.length - 1]?.length || 0;
                const isEmpty = totalPoints === 0;
                return (
                    <>
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                marginTop: 8,
                                marginBottom: 4,
                                fontSize: 11,
                                color: '#cdd',
                                flexWrap: 'wrap',
                            }}
                        >
                            <span style={{ flex: 1, minWidth: 100 }}>
                                <b style={{ color: '#e8c547' }}>{segmentCount}</b> segment{segmentCount === 1 ? '' : 's'},{' '}
                                <b style={{ color: '#e8c547' }}>{totalPoints}</b> point{totalPoints === 1 ? '' : 's'}
                            </span>
                            <button
                                type="button"
                                onClick={() => pathAPI?.finishSegment?.()}
                                disabled={currentSegLen === 0 || busy}
                                title="Finish the current segment (Enter). Next click starts a new polyline."
                                style={{
                                    padding: '2px 8px',
                                    background: '#1a2030',
                                    border: '1px solid #3a5a8a',
                                    color: '#8ab4f8',
                                    fontSize: 11,
                                    borderRadius: 2,
                                    cursor: currentSegLen === 0 ? 'not-allowed' : 'pointer',
                                    opacity: currentSegLen === 0 ? 0.4 : 1,
                                }}
                            >
                                Finish segment ⏎
                            </button>
                            <button
                                type="button"
                                onClick={() => pathAPI?.undoLastPoint?.()}
                                disabled={isEmpty || busy}
                                title="Remove the last point"
                                style={{
                                    padding: '2px 8px',
                                    background: '#1a2030',
                                    border: '1px solid #2a3a5a',
                                    color: '#cdd',
                                    fontSize: 11,
                                    borderRadius: 2,
                                    cursor: isEmpty ? 'not-allowed' : 'pointer',
                                    opacity: isEmpty ? 0.4 : 1,
                                }}
                            >
                                Undo last
                            </button>
                            <button
                                type="button"
                                onClick={() => pathAPI?.clearPoints?.()}
                                disabled={isEmpty || busy}
                                title="Clear all segments"
                                style={{
                                    padding: '2px 8px',
                                    background: '#1a2030',
                                    border: '1px solid #6a3a3a',
                                    color: '#caa',
                                    fontSize: 11,
                                    borderRadius: 2,
                                    cursor: isEmpty ? 'not-allowed' : 'pointer',
                                    opacity: isEmpty ? 0.4 : 1,
                                }}
                            >
                                Clear
                            </button>
                        </div>

                        <div style={{ fontSize: 10, color: '#8aa', marginBottom: 8, lineHeight: 1.3 }}>
                            Click on the terrain to drop points. Press <b style={{ color: '#cdd' }}>Enter</b> (or the button) to finish the current segment and start a new one elsewhere without losing your work. Apply paints all segments as one road.
                        </div>

                        <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
                            <button
                                type="button"
                                className="btn-primary"
                                onClick={() => pathAPI?.preview?.()}
                                disabled={!biome || isEmpty || busy}
                                style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}
                            >
                                Preview
                            </button>
                            <button
                                type="button"
                                className="btn-primary"
                                onClick={() => pathAPI?.apply?.()}
                                disabled={!biome || isEmpty || busy}
                                style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}
                            >
                                Apply
                            </button>
                        </div>
                    </>
                );
            })()}

            {preview ? (
                <div style={{ fontSize: 10, color: '#6ad88f', marginTop: 4 }}>
                    Preview: {preview.vertexCount} vertex/vertices · {preview.regionsTouched.length} region(s)
                    <button
                        type="button"
                        onClick={() => pathAPI?.clearPreview?.()}
                        style={{
                            marginLeft: 6,
                            padding: '0 6px',
                            background: 'transparent',
                            border: '1px solid #3a5a8a',
                            color: '#8aa',
                            fontSize: 10,
                            borderRadius: 2,
                            cursor: 'pointer',
                        }}
                    >
                        clear
                    </button>
                </div>
            ) : null}

            {modalOpen ? (
                <PathBiomeEditorModal
                    onClose={() => setModalOpen(false)}
                    onSave={handleSaveNew}
                />
            ) : null}
        </div>
    );
}
