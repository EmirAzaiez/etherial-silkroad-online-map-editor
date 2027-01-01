'use client';

import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useWaterStore } from '@/features/editor/map/state/water-store';
import { useT } from '@/shared/i18n/i18n';

/**
 * Water / Ice editor section inside the context panel.
 * Reads display state from water-store, calls tool methods via toolAPIs.
 */
function WaveBitToggle({ label, state, onToggle }) {
    const t = useT();
    // state: true = on, false = off, null = mixed
    const display = state === null ? t('mapEditor.water.mixed') : state ? t('mapEditor.water.on') : t('mapEditor.water.off');
    const nextOn = state === true ? false : true; // mixed → On, Off → On, On → Off
    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <button
                className={`btn-secondary ${state === true ? 'active' : ''}`}
                style={{ flex: 1, opacity: state === null ? 0.7 : 1 }}
                onClick={() => onToggle(nextOn)}
            >
                {label}: {display}
            </button>
        </div>
    );
}

export default function WaterModeSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const objectsHidden = useEditorStore((s) => s.objectsHidden);
    const selectionCount = useWaterStore((s) => s.selectionCount);
    const waterHeight = useWaterStore((s) => s.waterHeight);
    const waveBitA = useWaterStore((s) => s.waveBitA);
    const waveBitB = useWaterStore((s) => s.waveBitB);
    const brushSize = useWaterStore((s) => s.brushSize);
    const showHeightControl = useWaterStore((s) => s.showHeightControl);
    const setBrushSize = useWaterStore((s) => s.setBrushSize);
    const waterAPI = toolAPIs.water;

    return (
        <div id="water-mode-section" className="ctx-section">
            <h3>{t('mapEditor.water.title')}</h3>
            <p id="water-selection-count" style={{ fontSize: 12, color: '#e8c547', marginBottom: 8 }}>
                {selectionCount > 0
                    ? t(selectionCount === 1 ? 'mapEditor.water.blockSelected' : 'mapEditor.water.blocksSelected', {
                          count: selectionCount,
                      })
                    : t('mapEditor.water.noBlocksSelected')}
            </p>
            <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.water.applyToSelection')}</p>
            <div className="camera-toggle" style={{ marginBottom: 10 }}>
                <button
                    id="btn-apply-none"
                    className="btn-secondary"
                    style={{ flex: 1 }}
                    onClick={() => waterAPI?.applyWaterType(-1)}
                >
                    {t('mapEditor.water.none')}
                </button>
                <button
                    id="btn-apply-water"
                    className="btn-secondary"
                    style={{ flex: 1 }}
                    onClick={() => waterAPI?.applyWaterType(0)}
                >
                    {t('mapEditor.water.water')}
                </button>
                <button
                    id="btn-apply-ice"
                    className="btn-secondary"
                    style={{ flex: 1 }}
                    onClick={() => waterAPI?.applyWaterType(1)}
                >
                    {t('mapEditor.water.ice')}
                </button>
            </div>
            <button
                id="btn-apply-level"
                className="btn-secondary"
                style={{ width: '100%', marginBottom: 10 }}
                onClick={() => waterAPI?.levelWaterHeight()}
            >
                {t('mapEditor.water.levelHeights')}
            </button>
            {selectionCount > 0 && (
                <div style={{ marginBottom: 10 }}>
                    <p style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>{t('mapEditor.water.waveFlags')}</p>
                    <WaveBitToggle
                        label={t('mapEditor.water.waveA')}
                        state={waveBitA}
                        onToggle={(on) => waterAPI?.applyWaterWaveBit(1, on)}
                    />
                    <WaveBitToggle
                        label={t('mapEditor.water.waveB')}
                        state={waveBitB}
                        onToggle={(on) => waterAPI?.applyWaterWaveBit(2, on)}
                    />
                </div>
            )}
            {showHeightControl && (
                <div id="water-height-control" style={{ marginBottom: 10 }}>
                    <p style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>
                        {t('mapEditor.water.waterHeight')}:{' '}
                        <span id="water-height-value" style={{ color: '#e8c547' }}>
                            {waterHeight ?? '—'}
                        </span>
                    </p>
                    <input
                        type="range"
                        id="water-height-slider"
                        min={-500}
                        max={2000}
                        step={1}
                        value={waterHeight ?? 0}
                        onChange={(e) => waterAPI?.setWaterHeight(Number(e.target.value))}
                        style={{ width: '100%', accentColor: '#e8c547', cursor: 'pointer' }}
                    />
                    <div className="camera-toggle" style={{ marginTop: 4 }}>
                        <button className="btn-secondary" style={{ flex: 1 }} onClick={() => waterAPI?.adjustWaterHeight(-2)}>-2</button>
                        <button className="btn-secondary" style={{ flex: 1 }} onClick={() => waterAPI?.adjustWaterHeight(-1)}>-1</button>
                        <button className="btn-secondary" style={{ flex: 1 }} onClick={() => waterAPI?.adjustWaterHeight(1)}>+1</button>
                        <button className="btn-secondary" style={{ flex: 1 }} onClick={() => waterAPI?.adjustWaterHeight(2)}>+2</button>
                    </div>
                </div>
            )}
            <div className="load-controls">
                <label>
                    {t('mapEditor.water.brush')}:{' '}
                    <input
                        type="range"
                        id="water-brush-size"
                        min={1}
                        max={6}
                        value={brushSize}
                        onChange={(e) => setBrushSize(Number(e.target.value))}
                    />
                    <span id="water-brush-size-value">{brushSize}</span>
                </label>
            </div>
            <p className="hint" dangerouslySetInnerHTML={{ __html: t('mapEditor.water.hint') }} />
            <button
                id="btn-hide-objects-water"
                className={`btn-toggle ${objectsHidden ? 'active' : ''}`}
                style={{ width: '100%', marginTop: 10 }}
                onClick={() => waterAPI?.toggleObjectsHidden()}
            >
                {objectsHidden ? t('mapEditor.water.showObjects') : t('mapEditor.water.hideObjects')}
            </button>
        </div>
    );
}
