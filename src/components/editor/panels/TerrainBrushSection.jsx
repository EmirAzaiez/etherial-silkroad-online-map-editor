'use client';

import { useCallback } from 'react';
import TextureThumbCanvas from '@/components/editor/shared/TextureThumbCanvas';
import TexturePickerGrid from '@/components/editor/shared/TexturePickerGrid';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useTerrainStore } from '@/features/editor/map/state/terrain-store';
import { useT } from '@/shared/i18n/i18n';

const BRUSH_MODES = [
    { key: 'raise', labelKey: 'mapEditor.terrain.modes.raise' },
    { key: 'lower', labelKey: 'mapEditor.terrain.modes.lower' },
    { key: 'equalize', labelKey: 'mapEditor.terrain.modes.equalize' },
    { key: 'smooth', labelKey: 'mapEditor.terrain.modes.smooth' },
    { key: 'texture', labelKey: 'mapEditor.terrain.modes.texture' },
];

/**
 * Terrain brush section — mode toggle, slider groups per mode, texture grid and texture actions.
 */
export default function TerrainBrushSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const objectsHidden = useEditorStore((s) => s.objectsHidden);
    const terrainAPI = toolAPIs.terrain;

    const brushAction = useTerrainStore((s) => s.brushAction);
    const heightRadius = useTerrainStore((s) => s.heightRadius);
    const heightStrength = useTerrainStore((s) => s.heightStrength);
    const eqRadius = useTerrainStore((s) => s.eqRadius);
    const eqTargetHeight = useTerrainStore((s) => s.eqTargetHeight);
    const smoothRadius = useTerrainStore((s) => s.smoothRadius);
    const smoothStrength = useTerrainStore((s) => s.smoothStrength);
    const texRadius = useTerrainStore((s) => s.texRadius);
    const activeTextureID = useTerrainStore((s) => s.activeTextureID);
    const texGridEntries = useTerrainStore((s) => s.texGridEntries);
    const texGridFilter = useTerrainStore((s) => s.texGridFilter);
    const activeTexLabel = useTerrainStore((s) => s.activeTexLabel);

    const setBrushAction = useTerrainStore((s) => s.setBrushAction);
    const setHeightRadius = useTerrainStore((s) => s.setHeightRadius);
    const setHeightStrength = useTerrainStore((s) => s.setHeightStrength);
    const setEqRadius = useTerrainStore((s) => s.setEqRadius);
    const setEqTargetHeight = useTerrainStore((s) => s.setEqTargetHeight);
    const setSmoothRadius = useTerrainStore((s) => s.setSmoothRadius);
    const setSmoothStrength = useTerrainStore((s) => s.setSmoothStrength);
    const setTexRadius = useTerrainStore((s) => s.setTexRadius);

    // Notify tool when mode changes
    const switchMode = useCallback(
        (mode) => {
            setBrushAction(mode);
            terrainAPI?.onBrushModeChange(mode);
        },
        [setBrushAction, terrainAPI],
    );

    const isHeight = brushAction === 'raise' || brushAction === 'lower';

    return (
        <div id="terrain-brush-section" className="ctx-section">
            <h3>{t('mapEditor.terrain.title')}</h3>
            <div className="camera-toggle" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                {BRUSH_MODES.map((m) => (
                    <button
                        key={m.key}
                        id={`btn-brush-${m.key}`}
                        className={`btn-toggle ${brushAction === m.key ? 'active' : ''}`}
                        style={m.hidden ? { display: 'none' } : undefined}
                        onClick={() => switchMode(m.key)}
                    >
                        {t(m.labelKey)}
                    </button>
                ))}
            </div>

            {/* ── Height brush tools (raise/lower) ── */}
            {isHeight && (
                <div id="height-brush-tools">
                    <div className="load-controls">
                        <label>
                            {t('mapEditor.terrain.radius')}:{' '}
                            <input
                                type="range"
                                id="brush-radius"
                                min={1}
                                max={20}
                                value={heightRadius}
                                onChange={(e) => setHeightRadius(Number(e.target.value))}
                            />
                            <span id="brush-radius-value">{heightRadius}</span>
                        </label>
                    </div>
                    <div className="load-controls">
                        <label>
                            {t('mapEditor.terrain.strength')}:{' '}
                            <input
                                type="range"
                                id="brush-strength"
                                min={1}
                                max={1000}
                                value={heightStrength}
                                onChange={(e) => setHeightStrength(Number(e.target.value))}
                            />
                            <span id="brush-strength-value">{heightStrength}</span>
                        </label>
                    </div>
                </div>
            )}

            {/* ── Smooth brush tools ── */}
            {brushAction === 'smooth' && (
                <div id="smooth-brush-tools">
                    <div className="load-controls">
                        <label>
                            {t('mapEditor.terrain.radius')}:{' '}
                            <input
                                type="range"
                                id="smooth-brush-radius"
                                min={1}
                                max={20}
                                value={smoothRadius}
                                onChange={(e) => setSmoothRadius(Number(e.target.value))}
                            />
                            <span id="smooth-brush-radius-value">{smoothRadius}</span>
                        </label>
                    </div>
                    <div className="load-controls">
                        <label>
                            {t('mapEditor.terrain.intensity')}:{' '}
                            <input
                                type="range"
                                id="smooth-brush-strength"
                                min={1}
                                max={100}
                                value={smoothStrength}
                                onChange={(e) => setSmoothStrength(Number(e.target.value))}
                            />
                            <span id="smooth-brush-strength-value">{smoothStrength}</span>
                        </label>
                    </div>
                </div>
            )}

            {/* ── Equalize brush tools ── */}
            {brushAction === 'equalize' && (
                <div id="equalize-brush-tools">
                    <div className="load-controls">
                        <label>
                            {t('mapEditor.terrain.radius')}:{' '}
                            <input
                                type="range"
                                id="eq-brush-radius"
                                min={1}
                                max={20}
                                value={eqRadius}
                                onChange={(e) => setEqRadius(Number(e.target.value))}
                            />
                            <span id="eq-brush-radius-value">{eqRadius}</span>
                        </label>
                    </div>
                    <div className="load-controls">
                        <label>
                            {t('mapEditor.terrain.targetHeight')}:{' '}
                            <input
                                type="number"
                                id="eq-target-height"
                                step={1}
                                value={eqTargetHeight}
                                style={{ width: 80 }}
                                onChange={(e) => setEqTargetHeight(Number(e.target.value))}
                            />
                        </label>
                    </div>
                    <p className="hint">{t('mapEditor.terrain.middleClickPickHeight')}</p>
                </div>
            )}

            {/* ── Texture brush tools ── */}
            {brushAction === 'texture' && (
                <div id="texture-brush-tools">
                    <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.terrain.activeTexture')}</p>
                    <div id="texture-active" className="texture-active-slot" style={{ marginBottom: 8 }}>
                        <TextureThumbCanvas textureId={activeTextureID} size={48} />
                        <span id="texture-active-label">{activeTexLabel}</span>
                        <button
                            id="btn-edit-grass"
                            style={{
                                marginLeft: 6,
                                padding: '2px 6px',
                                background: '#2a3a5a',
                                border: '1px solid #4a5a7a',
                                borderRadius: 3,
                                color: '#aac',
                                cursor: 'pointer',
                                fontSize: 10,
                            }}
                            title={t('mapEditor.terrain.editGrass')}
                            onClick={() => terrainAPI?.showGrassEditor()}
                        >
                            {t('mapEditor.terrain.grass')}
                        </button>
                    </div>
                    <div style={{ marginBottom: 8 }}>
                        <TexturePickerGrid
                            entries={texGridEntries}
                            filter={texGridFilter}
                            selectedId={activeTextureID}
                            onFilterChange={(v) => terrainAPI?.filterTexGrid(v)}
                            onSelect={(id) => terrainAPI?.selectTexture?.(id)}
                        />
                    </div>
                    <button
                        id="btn-add-texture"
                        style={{
                            width: '100%',
                            padding: '5px 0',
                            marginBottom: 8,
                            background: '#2a6a3a',
                            border: '1px solid #3a8a4a',
                            borderRadius: 4,
                            color: '#fff',
                            cursor: 'pointer',
                            fontSize: 11,
                        }}
                        onClick={() => terrainAPI?.showAddTextureModal()}
                    >
                        {t('mapEditor.terrain.addTexture')}
                    </button>
                    <div className="load-controls">
                        <label>
                            {t('mapEditor.terrain.radius')}:{' '}
                            <input
                                type="range"
                                id="tex-brush-radius"
                                min={1}
                                max={20}
                                value={texRadius}
                                onChange={(e) => setTexRadius(Number(e.target.value))}
                            />
                            <span id="tex-brush-radius-value">{texRadius}</span>
                        </label>
                    </div>
                </div>
            )}

            <p
                className="hint"
                id="terrain-hint"
                dangerouslySetInnerHTML={{ __html: t(`mapEditor.terrain.hints.${brushAction}`) }}
            />
            <button
                id="btn-hide-objects"
                className={`btn-toggle ${objectsHidden ? 'active' : ''}`}
                style={{ width: '100%', marginTop: 10 }}
                onClick={() => terrainAPI?.toggleObjectsHidden()}
            >
                {objectsHidden ? t('mapEditor.terrain.showObjects') : t('mapEditor.terrain.hideObjects')}
            </button>
        </div>
    );
}
