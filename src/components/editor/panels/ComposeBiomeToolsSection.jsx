'use client';

import { useCallback, useRef } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useComposeBiomeStore } from '@/features/editor/map/state/compose-biome-store';
import { useTextureBiomesStore } from '@/features/editor/map/state/texture-biomes-store';
import { useT } from '@/shared/i18n/i18n';

// One stratum of a biome (flat / slope / cliff, or "Mixed" for legacy biomes).
// Bars are normalised within the layer so each stratum reads independently —
// otherwise tiny cliff palettes would always show 0% next to large flat ones,
// hiding the actual texture distribution at slope time.
function LayerBlock({ label, hint, color, entries }) {
    const total = entries.reduce((sum, t) => sum + Math.max(0, t.weight || 0), 0);
    return (
        <div style={{ marginBottom: 4 }}>
            <div
                style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    padding: '4px 4px 2px',
                    borderTop: '1px solid rgba(255,255,255,0.04)',
                }}
            >
                <span style={{ fontSize: 10, color, textTransform: 'uppercase', fontWeight: 600 }}>
                    {label}
                </span>
                <span style={{ fontSize: 9, color: '#778' }}>{hint}</span>
            </div>
            {entries.length === 0 ? (
                <div style={{ fontSize: 10, color: '#556', padding: '2px 4px', fontStyle: 'italic' }}>
                    (no textures — falls back to neighbouring stratum)
                </div>
            ) : (
                entries.map((tx) => {
                    const w = Math.max(0, tx.weight || 0);
                    const pct = total > 0 ? Math.round((w / total) * 100) : 0;
                    return (
                        <div
                            key={tx.id}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '1px 4px',
                                fontSize: 11,
                                color: '#cdd',
                            }}
                        >
                            <span style={{ flex: '0 0 50px' }}>#{tx.id}</span>
                            <span
                                style={{
                                    flex: 1,
                                    height: 4,
                                    background: '#1a2030',
                                    borderRadius: 2,
                                    overflow: 'hidden',
                                }}
                            >
                                <span
                                    style={{
                                        display: 'block',
                                        height: '100%',
                                        width: `${pct}%`,
                                        background: color,
                                    }}
                                />
                            </span>
                            <span style={{ flex: '0 0 36px', textAlign: 'right', color }}>{pct}%</span>
                        </div>
                    );
                })
            )}
        </div>
    );
}

// Compose Biome panel. Mirrors the polygon/preview UX of Compose Objects but
// with a single "active biome" instead of a pick list — the biome IS the
// authoring palette, and the user populates it via the external extraction
// script (Import JSON) rather than picking textures by ID manually.
export default function ComposeBiomeToolsSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const biomeAPI = toolAPIs.biome;

    // Runtime state
    const activeBiomeId = useComposeBiomeStore((s) => s.activeBiomeId);
    const polygonPoints = useComposeBiomeStore((s) => s.polygonPoints);
    const seed = useComposeBiomeStore((s) => s.seed);
    const preview = useComposeBiomeStore((s) => s.preview);
    const busy = useComposeBiomeStore((s) => s.busy);
    const setActiveBiomeId = useComposeBiomeStore((s) => s.setActiveBiomeId);
    const setSeed = useComposeBiomeStore((s) => s.setSeed);

    // Library
    const builtin = useTextureBiomesStore((s) => s.builtin);
    const userBiomes = useTextureBiomesStore((s) => s.user);
    const findBiome = useTextureBiomesStore((s) => s.findById);
    const deleteBiome = useTextureBiomesStore((s) => s.delete);
    const exportUser = useTextureBiomesStore((s) => s.exportUser);
    const importUser = useTextureBiomesStore((s) => s.importUser);

    const fileInputRef = useRef(null);

    const onBiomeChange = useCallback(
        (e) => setActiveBiomeId(e.target.value || null),
        [setActiveBiomeId],
    );

    const onDeleteBiome = useCallback(() => {
        if (!activeBiomeId || activeBiomeId.startsWith('builtin-texture-biome:')) return;
        if (!window.confirm('Delete this biome?')) return;
        deleteBiome(activeBiomeId);
        setActiveBiomeId(null);
    }, [activeBiomeId, deleteBiome, setActiveBiomeId]);

    const onExport = useCallback(() => {
        const json = exportUser();
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'texture-biomes.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }, [exportUser]);

    const onImportFile = useCallback(
        (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                const text = String(reader.result || '');
                const count = importUser(text);
                if (count > 0) window.alert(`Imported ${count} biome${count === 1 ? '' : 's'}.`);
                else window.alert('No valid biomes found in file.');
            };
            reader.readAsText(file);
        },
        [importUser],
    );

    const onRandomizeSeed = useCallback(
        () => setSeed(Math.floor(Math.random() * 0x7fffffff)),
        [setSeed],
    );

    const activeBiome = activeBiomeId ? findBiome(activeBiomeId) : null;
    const isUserBiome = activeBiomeId && !activeBiomeId.startsWith('builtin-texture-biome:');
    const hasPolygon = polygonPoints.length >= 3;

    // Normalise the active biome to a {flat, slope, cliff} view regardless of
    // its on-disk format. Legacy biomes (flat `textures` array) are shown as a
    // single "Mixed" stratum so the user still sees what they have.
    const biomeLayers = (() => {
        if (!activeBiome) return null;
        if (activeBiome.layers) {
            return {
                flat: activeBiome.layers.flat || [],
                slope: activeBiome.layers.slope || [],
                cliff: activeBiome.layers.cliff || [],
                legacy: false,
            };
        }
        return {
            mixed: activeBiome.textures || [],
            legacy: true,
        };
    })();
    const biomeHasAnyTexture = biomeLayers
        ? biomeLayers.legacy
            ? biomeLayers.mixed.length > 0
            : biomeLayers.flat.length + biomeLayers.slope.length + biomeLayers.cliff.length > 0
        : false;
    const hasBiome = !!activeBiome && biomeHasAnyTexture;
    const canRun = hasBiome && hasPolygon && !busy;

    return (
        <div id="compose-biome-tools-section" className="ctx-section">
            <h3>{t('mapEditor.biome.title') || 'Compose Biome'}</h3>

            {/* ── Biome selector ─────────────────────────── */}
            <div style={{ marginBottom: 8 }}>
                <p style={{ fontSize: 10, color: '#888', margin: '0 0 4px' }}>
                    {t('mapEditor.biome.palette') || 'Texture biome'}
                </p>
                <div style={{ display: 'flex', gap: 4 }}>
                    <select
                        value={activeBiomeId || ''}
                        onChange={onBiomeChange}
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
                        <option value="">— Select a biome… —</option>
                        {builtin.length > 0 && (
                            <optgroup label="Built-in">
                                {builtin.map((b) => (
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
                    {isUserBiome && (
                        <button
                            type="button"
                            onClick={onDeleteBiome}
                            title="Delete biome"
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

                {/* Biome contents preview (read-only, stratified by slope) */}
                {activeBiome && biomeLayers && (
                    <div
                        style={{
                            marginTop: 6,
                            maxHeight: 220,
                            overflowY: 'auto',
                            background: '#0e1320',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            padding: 4,
                        }}
                    >
                        {activeBiome.description && (
                            <div
                                style={{
                                    fontSize: 10,
                                    color: '#9aa',
                                    fontStyle: 'italic',
                                    margin: '2px 4px 6px',
                                }}
                            >
                                {activeBiome.description}
                            </div>
                        )}
                        {biomeLayers.legacy ? (
                            <LayerBlock
                                label="Mixed (legacy)"
                                hint="Imported in pre-slope format — same palette painted everywhere"
                                color="#9aa"
                                entries={biomeLayers.mixed}
                            />
                        ) : (
                            <>
                                <LayerBlock
                                    label="Flat"
                                    hint="< 15° — ground textures (plains, plateaus)"
                                    color="#6ad88f"
                                    entries={biomeLayers.flat}
                                />
                                <LayerBlock
                                    label="Slope"
                                    hint="15° – 40° — transition textures"
                                    color="#e8c547"
                                    entries={biomeLayers.slope}
                                />
                                <LayerBlock
                                    label="Cliff"
                                    hint="≥ 40° — rock / cliff textures"
                                    color="#d88f6a"
                                    entries={biomeLayers.cliff}
                                />
                            </>
                        )}
                    </div>
                )}

                {/* Import / Export */}
                <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/json,.json"
                        onChange={onImportFile}
                        style={{ display: 'none' }}
                    />
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        title="Import biomes from a JSON file (extraction script output)"
                        style={{
                            flex: 1,
                            padding: '4px 6px',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            color: '#cdd',
                            cursor: 'pointer',
                            fontSize: 11,
                        }}
                    >
                        Import JSON…
                    </button>
                    <button
                        type="button"
                        onClick={onExport}
                        disabled={userBiomes.length === 0}
                        title="Export user biomes to a JSON file"
                        style={{
                            flex: 1,
                            padding: '4px 6px',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            borderRadius: 3,
                            color: userBiomes.length === 0 ? '#556' : '#cdd',
                            cursor: userBiomes.length === 0 ? 'not-allowed' : 'pointer',
                            fontSize: 11,
                        }}
                    >
                        Export JSON
                    </button>
                </div>
            </div>

            {/* ── Polygon area ───────────────────────────── */}
            <div
                style={{
                    borderTop: '1px solid rgba(255,255,255,0.06)',
                    paddingTop: 6,
                    marginTop: 6,
                    marginBottom: 6,
                }}
            >
                <p
                    style={{
                        fontSize: 10,
                        color: '#e8c547',
                        margin: '0 0 4px',
                        textTransform: 'uppercase',
                    }}
                >
                    Polygon area
                </p>
                <div style={{ fontSize: 11, color: '#9aa', marginBottom: 6 }}>
                    {polygonPoints.length === 0
                        ? 'Click on the terrain to drop polygon points'
                        : polygonPoints.length < 3
                            ? `${polygonPoints.length} point${polygonPoints.length === 1 ? '' : 's'} — need ≥3 to close`
                            : `${polygonPoints.length} points — area closed`}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                    <button
                        type="button"
                        onClick={() => biomeAPI?.removeLastPolygonPoint?.()}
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
                        onClick={() => biomeAPI?.clearPolygon?.()}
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

            {/* ── Seed ────────────────────────────────────── */}
            <div className="load-controls" style={{ marginBottom: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ flex: '0 0 90px', fontSize: 11 }}>
                        {t('mapEditor.biome.seed') || 'Seed'}
                    </span>
                    <input
                        type="number"
                        value={seed}
                        onChange={(e) => setSeed(Number(e.target.value) || 0)}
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
                        type="button"
                        onClick={onRandomizeSeed}
                        title="Randomize"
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

            {/* ── Actions ─────────────────────────────────── */}
            <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                <button
                    disabled={!canRun}
                    onClick={() => biomeAPI?.apply?.()}
                    style={{
                        flex: 1,
                        padding: '6px 0',
                        background: canRun ? '#2a6a3a' : '#1a2030',
                        border: '1px solid #3a8a4a',
                        borderRadius: 3,
                        color: '#fff',
                        cursor: canRun ? 'pointer' : 'not-allowed',
                        fontSize: 11,
                        opacity: canRun ? 1 : 0.5,
                    }}
                >
                    {t('mapEditor.biome.apply') || 'Apply'}
                </button>
            </div>

            <p className="hint" style={{ marginTop: 8, fontSize: 10 }}>
                {busy
                    ? 'Working…'
                    : !hasBiome
                      ? 'Pick a texture biome, then draw a polygon on the terrain.'
                      : !hasPolygon
                        ? 'Click on the terrain to drop polygon points (need ≥3 to close the area).'
                        : 'Apply to paint the polygon. Use Ctrl-Z to undo.'}
            </p>
        </div>
    );
}
