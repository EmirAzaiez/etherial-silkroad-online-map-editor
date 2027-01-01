'use client';

import { useCallback } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useShadowStore } from '@/features/editor/map/state/shadow-store';
import { useT } from '@/shared/i18n/i18n';

const BRUSH_MODES = [
    { key: 'paint', labelKey: 'mapEditor.shadow.modes.paint' },
    { key: 'erase', labelKey: 'mapEditor.shadow.modes.erase' },
    { key: 'smooth', labelKey: 'mapEditor.shadow.modes.smooth' },
    { key: 'fill', labelKey: 'mapEditor.shadow.modes.fill' },
];

export default function ShadowBrushSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const shadowAPI = toolAPIs.shadow;

    const brushAction = useShadowStore((s) => s.brushAction);
    const radius = useShadowStore((s) => s.radius);
    const strength = useShadowStore((s) => s.strength);
    const fillValue = useShadowStore((s) => s.fillValue);

    const setBrushAction = useShadowStore((s) => s.setBrushAction);
    const setRadius = useShadowStore((s) => s.setRadius);
    const setStrength = useShadowStore((s) => s.setStrength);
    const setFillValue = useShadowStore((s) => s.setFillValue);

    const switchMode = useCallback(
        (mode) => {
            setBrushAction(mode);
            shadowAPI?.onBrushModeChange(mode);
        },
        [setBrushAction, shadowAPI],
    );

    const showRadius = brushAction !== 'fill';
    const showStrength = brushAction === 'paint' || brushAction === 'erase' || brushAction === 'smooth';
    const strengthLabel =
        brushAction === 'smooth' ? t('mapEditor.shadow.intensity') : t('mapEditor.shadow.strength');

    return (
        <div id="shadow-brush-section" className="ctx-section">
            <h3>{t('mapEditor.shadow.title')}</h3>
            <div className="camera-toggle" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                {BRUSH_MODES.map((m) => (
                    <button
                        key={m.key}
                        id={`btn-shadow-${m.key}`}
                        className={`btn-toggle ${brushAction === m.key ? 'active' : ''}`}
                        onClick={() => switchMode(m.key)}
                    >
                        {t(m.labelKey)}
                    </button>
                ))}
            </div>

            {showRadius && (
                <div className="load-controls">
                    <label>
                        {t('mapEditor.shadow.radius')}:{' '}
                        <input
                            type="range"
                            id="shadow-brush-radius"
                            min={1}
                            max={20}
                            value={radius}
                            onChange={(e) => setRadius(Number(e.target.value))}
                        />
                        <span id="shadow-brush-radius-value">{radius}</span>
                    </label>
                </div>
            )}

            {showStrength && (
                <div className="load-controls">
                    <label>
                        {strengthLabel}:{' '}
                        <input
                            type="range"
                            id="shadow-brush-strength"
                            min={1}
                            max={100}
                            value={strength}
                            onChange={(e) => setStrength(Number(e.target.value))}
                        />
                        <span id="shadow-brush-strength-value">{strength}</span>
                    </label>
                </div>
            )}

            {brushAction === 'fill' && (
                <div className="camera-toggle" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                    <button
                        className={`btn-toggle ${fillValue === 'shadow' ? 'active' : ''}`}
                        onClick={() => setFillValue('shadow')}
                    >
                        {t('mapEditor.shadow.fillShadow')}
                    </button>
                    <button
                        className={`btn-toggle ${fillValue === 'lit' ? 'active' : ''}`}
                        onClick={() => setFillValue('lit')}
                    >
                        {t('mapEditor.shadow.fillLit')}
                    </button>
                </div>
            )}

            <p
                className="hint"
                id="shadow-hint"
                dangerouslySetInnerHTML={{ __html: t(`mapEditor.shadow.hints.${brushAction}`) }}
            />
        </div>
    );
}
