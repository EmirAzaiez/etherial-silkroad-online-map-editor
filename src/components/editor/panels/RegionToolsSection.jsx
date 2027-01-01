'use client';

import { useEffect, useRef } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useRegionToolStore } from '@/features/editor/map/state/region-tool-store';
import { useModalStore } from '@/features/editor/shared/state/modal-store';

// Press-and-hold button: fires `onTick` once on press, waits 400ms, then
// auto-repeats every 70ms until release. Clears on pointer leave/cancel.
function HoldButton({ children, onTick, style, className }) {
    const delayRef = useRef(null);
    const intervalRef = useRef(null);
    const tickRef = useRef(onTick);
    tickRef.current = onTick;

    const stop = () => {
        if (delayRef.current) {
            clearTimeout(delayRef.current);
            delayRef.current = null;
        }
        if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
        }
    };

    useEffect(() => stop, []);

    const start = (e) => {
        e.preventDefault();
        stop();
        tickRef.current?.();
        delayRef.current = setTimeout(() => {
            intervalRef.current = setInterval(() => tickRef.current?.(), 70);
        }, 400);
    };

    return (
        <button
            type="button"
            className={className}
            style={style}
            onPointerDown={start}
            onPointerUp={stop}
            onPointerLeave={stop}
            onPointerCancel={stop}
        >
            {children}
        </button>
    );
}

/**
 * Region-scope tools — acts on the cell currently under the camera.
 */
export default function RegionToolsSection() {
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const regionX = useMapRuntimeStore((s) => s.debugInfo.regionX);
    const regionY = useMapRuntimeStore((s) => s.debugInfo.regionY);
    const climate = useMapRuntimeStore((s) => s.debugInfo.climate);
    const music = useMapRuntimeStore((s) => s.debugInfo.music);
    const envProfile = useMapRuntimeStore((s) => s.debugInfo.envProfile);
    const boundsVisible = useRegionToolStore((s) => s.boundsVisible);
    const heightPreview = useRegionToolStore((s) => s.heightPreview);
    const openModal = useModalStore((s) => s.openModal);
    const regionAPI = toolAPIs.region;

    const hasRegion = regionX != null && regionY != null;
    const regionID = hasRegion ? (regionY << 8) | regionX : null;

    const sectionStyle = {
        borderTop: '1px solid rgba(255,255,255,0.06)',
        paddingTop: 6,
        marginTop: 6,
    };
    const titleStyle = {
        fontSize: 10,
        color: '#e8c547',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        marginBottom: 4,
    };
    const rowStyle = { display: 'flex', gap: 4, marginBottom: 4 };
    const btnStyle = { flex: 1, padding: '3px 6px', fontSize: 11 };
    const kv = { fontSize: 11, color: '#ccc', lineHeight: 1.4 };
    const dim = { color: '#888' };

    const onBeginRaiseLower = () => regionAPI?.beginHeightPreview();
    const onPreviewDelta = (next) => {
        const clamped = Math.max(-2000, Math.min(2000, Number(next) || 0));
        regionAPI?.setHeightDelta(clamped);
    };
    const onStepDelta = (step) => onPreviewDelta((heightPreview?.delta ?? 0) + step);
    const onCommitRaiseLower = () => regionAPI?.commitHeightPreview();
    const onCancelRaiseLower = () => regionAPI?.cancelHeightPreview();

    const onFlatten = () => regionAPI && openModal('region-flatten');
    const onFillWater = () => regionAPI && openModal('region-fill-water');
    const onRemoveWater = () => regionAPI && openModal('region-remove-water');

    const onPaintFloor = () => regionAPI && openModal('region-paint-floor');

    const onClearObjects = () => {
        if (!regionAPI) return;
        if (!window.confirm('Delete every object whose home is this region? Cross-region LOD copies will also be purged.')) return;
        regionAPI.clearObjects();
    };

    const onEditClimate = () => regionAPI && openModal('region-climate');
    const onEditEnv = () => regionAPI && openModal('region-env');
    const onEditMusic = () => regionAPI && openModal('region-music');
    const onRotate = () => regionAPI && openModal('region-rotate');
    const onFlip = () => regionAPI && openModal('region-flip');

    const disabled = !hasRegion || !regionAPI;

    return (
        <div id="region-tools-section" className="ctx-section" style={{ fontSize: 11 }}>
            <div style={titleStyle}>Current region</div>
            <div style={kv}>
                {hasRegion ? (
                    <>
                        <span style={dim}>XY</span> {regionX}, {regionY}{' '}
                        <span style={dim}>· ID</span> {regionID}
                    </>
                ) : (
                    <span style={dim}>Move into a loaded region…</span>
                )}
            </div>
            <label
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    marginTop: 4,
                    fontSize: 11,
                    color: '#ccc',
                    cursor: 'pointer',
                }}
            >
                <input
                    type="checkbox"
                    checked={boundsVisible}
                    onChange={(e) => regionAPI?.setBoundsVisible(e.target.checked)}
                />
                Show region bounds
            </label>

            <div style={sectionStyle}>
                <div style={titleStyle}>Terrain</div>
                {heightPreview ? (
                    <div
                        style={{
                            border: '1px solid rgba(232,197,71,0.35)',
                            borderRadius: 3,
                            padding: 6,
                            marginBottom: 4,
                            background: 'rgba(232,197,71,0.04)',
                        }}
                    >
                        <div style={{ ...kv, marginBottom: 4 }}>
                            <span style={dim}>Raise/Lower</span>{' '}
                            <b style={{ color: '#e8c547' }}>
                                {heightPreview.delta > 0 ? '+' : ''}
                                {heightPreview.delta.toFixed(1)}
                            </b>{' '}
                            <span style={dim}>
                                · ({heightPreview.rx},{heightPreview.ry})
                            </span>
                        </div>
                        <input
                            type="range"
                            min={-2000}
                            max={2000}
                            step={1}
                            value={heightPreview.delta}
                            onChange={(e) => onPreviewDelta(e.target.value)}
                            style={{ width: '100%' }}
                        />
                        <div style={{ ...rowStyle, marginTop: 4 }}>
                            <HoldButton className="btn-secondary" style={btnStyle} onTick={() => onStepDelta(-10)}>
                                −10
                            </HoldButton>
                            <HoldButton className="btn-secondary" style={btnStyle} onTick={() => onStepDelta(-1)}>
                                −1
                            </HoldButton>
                            <button className="btn-secondary" style={btnStyle} onClick={() => onPreviewDelta(0)}>
                                0
                            </button>
                            <HoldButton className="btn-secondary" style={btnStyle} onTick={() => onStepDelta(1)}>
                                +1
                            </HoldButton>
                            <HoldButton className="btn-secondary" style={btnStyle} onTick={() => onStepDelta(10)}>
                                +10
                            </HoldButton>
                        </div>
                        <div style={rowStyle}>
                            <input
                                type="number"
                                value={heightPreview.delta}
                                step={1}
                                onChange={(e) => onPreviewDelta(e.target.value)}
                                style={{
                                    flex: 1,
                                    padding: '4px 8px',
                                    fontSize: 11,
                                    background: 'rgba(0,0,0,0.25)',
                                    border: '1px solid rgba(255,255,255,0.08)',
                                    borderRadius: 6,
                                    color: '#e0e0e8',
                                    outline: 'none',
                                }}
                            />
                        </div>
                        <div style={rowStyle}>
                            <button
                                className="btn-primary"
                                style={btnStyle}
                                onClick={onCommitRaiseLower}
                                disabled={heightPreview.delta === 0}
                            >
                                Save
                            </button>
                            <button className="btn-secondary" style={btnStyle} onClick={onCancelRaiseLower}>
                                Cancel
                            </button>
                        </div>
                        <div style={{ ...kv, ...dim, marginTop: 2 }}>
                            Lifts terrain, water and objects of this region. Leaving the tool discards changes.
                        </div>
                    </div>
                ) : (
                    <div style={rowStyle}>
                        <button
                            className="btn-secondary"
                            style={btnStyle}
                            disabled={disabled}
                            onClick={onBeginRaiseLower}
                        >
                            Raise/Lower…
                        </button>
                        <button className="btn-secondary" style={btnStyle} disabled={disabled} onClick={onFlatten}>
                            Flatten…
                        </button>
                    </div>
                )}
                <div style={rowStyle}>
                    <button className="btn-secondary" style={btnStyle} disabled={disabled} onClick={onFillWater}>
                        Fill with water…
                    </button>
                    <button className="btn-secondary" style={btnStyle} disabled={disabled} onClick={onRemoveWater}>
                        Remove water…
                    </button>
                </div>
            </div>

            <div style={sectionStyle}>
                <div style={titleStyle}>Paint floor</div>
                <button
                    className="btn-secondary"
                    style={{ width: '100%', padding: '3px 6px', fontSize: 11 }}
                    disabled={disabled}
                    onClick={onPaintFloor}
                >
                    Fill with texture…
                </button>
            </div>

            <div style={sectionStyle}>
                <div style={titleStyle}>Transform</div>
                <div style={rowStyle}>
                    <button className="btn-secondary" style={btnStyle} disabled={disabled} onClick={onRotate}>
                        Rotate…
                    </button>
                    <button className="btn-secondary" style={btnStyle} disabled={disabled} onClick={onFlip}>
                        Flip…
                    </button>
                </div>
                <div style={{ ...kv, ...dim, marginTop: 2 }}>
                    Shadows follow the terrain; the minimap is not updated (World editor → Generate minimap).
                </div>
            </div>

            <div style={sectionStyle}>
                <div style={titleStyle}>Objects</div>
                <button
                    className="btn-secondary"
                    style={{ width: '100%', padding: '3px 6px', fontSize: 11 }}
                    disabled={disabled}
                    onClick={onClearObjects}
                >
                    Clear all objects…
                </button>
            </div>

            <div style={sectionStyle}>
                <div style={titleStyle}>Metadata</div>
                <div style={kv}>
                    <div>
                        <span style={dim}>Climate</span> {climate ?? '—'}
                    </div>
                    <div>
                        <span style={dim}>Music</span> {music || '—'}
                    </div>
                    <div>
                        <span style={dim}>Env</span> {envProfile || '—'}
                    </div>
                </div>
                <div style={{ ...rowStyle, marginTop: 4 }}>
                    <button className="btn-secondary" style={btnStyle} disabled={disabled} onClick={onEditClimate}>
                        Climate…
                    </button>
                    <button className="btn-secondary" style={btnStyle} disabled={disabled} onClick={onEditEnv}>
                        Env…
                    </button>
                    <button className="btn-secondary" style={btnStyle} disabled={disabled} onClick={onEditMusic}>
                        Music…
                    </button>
                </div>
                <div style={{ ...kv, ...dim, marginTop: 4 }}>
                    Music is per zone — changing it affects every region in the zone.
                </div>
            </div>
        </div>
    );
}
