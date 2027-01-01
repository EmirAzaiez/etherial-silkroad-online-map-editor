'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import ModalOverlay from '@/components/editor/shared/ModalOverlay';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';
import { useT } from '@/shared/i18n/i18n';

const MINIMAP_PANEL_POSITION_KEY = 'sro-minimap-panel-position';

function formatTimeLabel(value) {
    const hours = value * 24;
    const h = Math.floor(hours) % 24;
    const m = Math.floor((hours % 1) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function loadMinimapPanelPosition() {
    try {
        return JSON.parse(localStorage.getItem(MINIMAP_PANEL_POSITION_KEY) || 'null');
    } catch {
        return null;
    }
}

function saveMinimapPanelPosition(position) {
    try {
        localStorage.setItem(MINIMAP_PANEL_POSITION_KEY, JSON.stringify(position));
    } catch {
        // Ignore storage failures.
    }
}

function MinimapLayerToggle({ id, label, checked, onChange, accent }) {
    return (
        <label>
            <input type="checkbox" id={id} checked={checked} onChange={onChange} />{' '}
            {accent ? <span style={{ color: accent }}>&#9608;</span> : null} {label}
        </label>
    );
}

function MinimapPanel() {
    const t = useT();
    const pathname = usePathname();
    const editorActive = useEditorStore((s) => s.editorActive);
    const activeWorkspace = useEditorStore((s) => s.activeWorkspace);
    const loadRadius = useMapRuntimeStore((s) => s.loadRadius);
    const timeOfDay = useMapRuntimeStore((s) => s.timeOfDay);
    const runtimeActions = useMapRuntimeStore((s) => s.runtimeActions);
    const setLoadRadius = useMapRuntimeStore((s) => s.setLoadRadius);
    const setTimeOfDay = useMapRuntimeStore((s) => s.setTimeOfDay);
    const layers = useMinimapStore((s) => s.layers);
    const objectsHidden = useEditorStore((s) => s.objectsHidden);
    const waterHidden = useEditorStore((s) => s.waterHidden);
    const panelVisible = useMinimapStore((s) => s.panelVisible);
    const setPanelVisible = useMinimapStore((s) => s.setPanelVisible);
    const setPanelCanvas = useMinimapStore((s) => s.setPanelCanvas);
    const visible = editorActive && activeWorkspace === 'map' && panelVisible;
    const isSpawnEditor = pathname?.startsWith('/editor/spawn');
    const panelRef = useRef(null);
    const headerRef = useRef(null);
    const panelCanvasRef = useRef(null);

    useEffect(() => {
        setPanelCanvas(panelCanvasRef.current);
        return () => setPanelCanvas(null);
    }, [setPanelCanvas]);

    useEffect(() => {
        const panel = panelRef.current;
        const header = headerRef.current;
        if (!panel || !header) return undefined;

        const saved = loadMinimapPanelPosition();
        if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
            panel.style.left = `${saved.x}px`;
            panel.style.top = `${saved.y}px`;
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
        }

        let dragging = false;
        let offsetX = 0;
        let offsetY = 0;

        const onMouseDown = (event) => {
            if (event.button !== 0) return;
            if (event.target.closest('button, input, label, select, textarea, a')) return;

            const rect = panel.getBoundingClientRect();
            dragging = true;
            offsetX = event.clientX - rect.left;
            offsetY = event.clientY - rect.top;
            panel.style.transition = 'none';
            event.preventDefault();
        };

        const onMouseMove = (event) => {
            if (!dragging) return;

            const container = document.querySelector('#editor-container');
            const bounds = container
                ? container.getBoundingClientRect()
                : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

            let nextX = event.clientX - offsetX - bounds.left;
            let nextY = event.clientY - offsetY - bounds.top;
            nextX = Math.max(0, Math.min(nextX, bounds.width - panel.offsetWidth));
            nextY = Math.max(0, Math.min(nextY, bounds.height - panel.offsetHeight));

            panel.style.left = `${nextX}px`;
            panel.style.top = `${nextY}px`;
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
        };

        const onMouseUp = () => {
            if (!dragging) return;
            dragging = false;
            panel.style.transition = '';

            const rect = panel.getBoundingClientRect();
            const container = document.querySelector('#editor-container');
            const bounds = container ? container.getBoundingClientRect() : { left: 0, top: 0 };
            saveMinimapPanelPosition({
                x: Math.round(rect.left - bounds.left),
                y: Math.round(rect.top - bounds.top),
            });
        };

        header.addEventListener('mousedown', onMouseDown);
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);

        return () => {
            header.removeEventListener('mousedown', onMouseDown);
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, []);

    const handleLayerChange = (layer) => (event) => {
        runtimeActions.setMinimapLayer?.(layer, event.target.checked);
    };

    return (
        <div ref={panelRef} id="minimap-float" className="glass-panel" style={{ display: visible ? '' : 'none' }}>
            <div
                ref={headerRef}
                id="minimap-drag-handle"
                className="glass-panel-header"
                style={{ flexWrap: 'wrap', gap: 6 }}
            >
                <span className="glass-panel-title">{t('mapEditor.minimap.title')}</span>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button
                        id="btn-expand-worldmap"
                        className="btn-secondary"
                        style={{ padding: '2px 8px', fontSize: 11, margin: 0 }}
                        onClick={() => runtimeActions.openWorldMap?.()}
                    >
                        {t('mapEditor.minimap.expand')}
                    </button>
                    {!isSpawnEditor && (
                        <>
                            <button
                                id="btn-world-editor"
                                className="btn-secondary"
                                style={{ padding: '2px 8px', fontSize: 11, margin: 0 }}
                                onClick={() => runtimeActions.openWorldEditor?.()}
                            >
                                {t('mapEditor.minimap.worldEditor')}
                            </button>
                            <button
                                id="btn-refregion-editor"
                                className="btn-secondary"
                                style={{ padding: '2px 8px', fontSize: 11, margin: 0 }}
                                onClick={() => runtimeActions.openRefRegionEditor?.()}
                            >
                                {t('mapEditor.minimap.refRegion')}
                            </button>
                            <button
                                id="btn-regionsound-editor"
                                className="btn-secondary"
                                style={{ padding: '2px 8px', fontSize: 11, margin: 0, display: 'none' }}
                                onClick={() => runtimeActions.openRegionSoundEditor?.()}
                            >
                                {t('mapEditor.minimap.regionSound')}
                            </button>
                            <button
                                id="btn-music-editor"
                                className="btn-secondary"
                                style={{ padding: '2px 8px', fontSize: 11, margin: 0 }}
                                onClick={() => runtimeActions.openMusicEditor?.()}
                            >
                                {t('mapEditor.minimap.music')}
                            </button>
                        </>
                    )}
                    <button className="glass-panel-close" onClick={() => setPanelVisible(false)}>
                        &times;
                    </button>
                </div>
            </div>

            <div id="minimap-container" style={{ display: visible ? '' : 'none' }}>
                <div
                    id="minimap-filters"
                    style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', margin: '6px 0', fontSize: 11 }}
                >
                    <MinimapLayerToggle
                        id="minimap-show-mfo"
                        label="MFO"
                        checked={layers.mfo}
                        onChange={handleLayerChange('mfo')}
                        accent="#2d5a27"
                    />
                    <MinimapLayerToggle
                        id="minimap-show-m"
                        label=".m"
                        checked={layers.m}
                        onChange={handleLayerChange('m')}
                        accent="#4a7aaa"
                    />
                    <MinimapLayerToggle
                        id="minimap-show-o2"
                        label=".o2"
                        checked={layers.o2}
                        onChange={handleLayerChange('o2')}
                        accent="#aa6a4a"
                    />
                    <MinimapLayerToggle
                        id="minimap-show-textures"
                        label={t('mapEditor.minimap.textureLayer')}
                        checked={layers.textures}
                        onChange={handleLayerChange('textures')}
                    />
                </div>
                <div id="minimap-wrapper">
                    <canvas
                        ref={panelCanvasRef}
                        id="minimap"
                        style={{ display: 'block', width: '100%', height: 'auto', cursor: 'crosshair', aspectRatio: '2 / 1' }}
                    />
                </div>
                <div
                    style={{
                        marginTop: 8,
                        fontSize: 10,
                        color: 'rgba(203, 213, 225, 0.72)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                    }}
                >
                    <span>{t('mapEditor.minimap.leftClickJump')}</span>
                    <span>{t('mapEditor.minimap.dragPanZoom')}</span>
                </div>
                <div
                    id="minimap-load-radius"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        marginTop: 8,
                        fontSize: 11,
                        color: '#94A3B8',
                    }}
                >
                    <span>{t('mapEditor.minimap.loadRadius')}</span>
                    <input
                        type="range"
                        id="load-radius-slider"
                        min="1"
                        max="8"
                        value={loadRadius}
                        onChange={(event) => setLoadRadius(Number(event.target.value))}
                        style={{ flex: 1, accentColor: '#7bbbef' }}
                    />
                    <span id="load-radius-value" style={{ minWidth: 14, textAlign: 'center', color: '#cbd5e1' }}>
                        {loadRadius}
                    </span>
                </div>
                <div
                    id="minimap-time-slider"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        marginTop: 6,
                        fontSize: 11,
                        color: '#94A3B8',
                    }}
                >
                    <span style={{ minWidth: 28 }}>{t('mapEditor.minimap.time')}</span>
                    <input
                        type="range"
                        id="time-of-day-slider"
                        min="0"
                        max="100"
                        value={Math.round(timeOfDay * 100)}
                        onChange={(event) => {
                            const nextTime = Number(event.target.value) / 100;
                            setTimeOfDay(nextTime);
                            runtimeActions.setTimeOfDay?.(nextTime);
                        }}
                        style={{ flex: 1, accentColor: '#f0c040' }}
                    />
                    <span id="time-of-day-value" style={{ minWidth: 38, textAlign: 'center', color: '#cbd5e1' }}>
                        {formatTimeLabel(timeOfDay)}
                    </span>
                </div>
                <div
                    id="minimap-scene-layers"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        marginTop: 8,
                        fontSize: 11,
                        color: '#94A3B8',
                    }}
                >
                    <span style={{ minWidth: 36 }}>Layer</span>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', color: '#cbd5e1' }}>
                        <input
                            type="checkbox"
                            checked={!waterHidden}
                            onChange={(event) =>
                                runtimeActions.setSceneLayer?.('water', event.target.checked)
                            }
                        />
                        Water
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', color: '#cbd5e1' }}>
                        <input
                            type="checkbox"
                            checked={!objectsHidden}
                            onChange={(event) =>
                                runtimeActions.setSceneLayer?.('objects', event.target.checked)
                            }
                        />
                        Objects
                    </label>
                </div>
            </div>
        </div>
    );
}

function MinimapTooltip() {
    const tooltip = useMinimapStore((s) => s.tooltip);

    if (!tooltip.visible) return null;

    return (
        <div
            style={{
                position: 'fixed',
                pointerEvents: 'none',
                background: '#1a1a2e',
                color: '#ccc',
                fontSize: 11,
                padding: '2px 6px',
                border: '1px solid #3a3a4a',
                borderRadius: 3,
                zIndex: 99,
                left: tooltip.x,
                top: tooltip.y,
            }}
        >
            {tooltip.text}
        </div>
    );
}

function MinimapModal() {
    const t = useT();
    const pathname = usePathname();
    const editorActive = useEditorStore((s) => s.editorActive);
    const activeWorkspace = useEditorStore((s) => s.activeWorkspace);
    const runtimeActions = useMapRuntimeStore((s) => s.runtimeActions);
    const layers = useMinimapStore((s) => s.layers);
    const modalOpen = useMinimapStore((s) => s.modalOpen);
    const modalZoomLabel = useMinimapStore((s) => s.modalZoomLabel);
    const setModalCanvas = useMinimapStore((s) => s.setModalCanvas);
    const modalCanvasRef = useRef(null);
    const visible = editorActive && activeWorkspace === 'map';
    const isSpawnEditor = pathname?.startsWith('/editor/spawn');

    useEffect(() => {
        if (modalOpen) {
            setModalCanvas(modalCanvasRef.current);
        } else {
            setModalCanvas(null);
        }
        return () => setModalCanvas(null);
    }, [modalOpen, setModalCanvas]);

    const handleLayerChange = (layer) => (event) => {
        runtimeActions.setMinimapLayer?.(layer, event.target.checked);
    };

    if (!visible || !modalOpen) return null;

    return (
        <ModalOverlay onClose={() => runtimeActions.closeWorldMap?.()}>
            <div
                style={{
                    background: '#1a1a2e',
                    border: '1px solid #3a3a4a',
                    borderRadius: 8,
                    padding: 16,
                    width: '95vw',
                    height: '95vh',
                    display: 'flex',
                    flexDirection: 'column',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 10,
                        gap: 12,
                        flexWrap: 'wrap',
                    }}
                >
                    <h2 style={{ margin: 0, fontSize: 16, color: '#e0e0e0' }}>{t('mapEditor.minimap.title')}</h2>
                    <div
                        style={{
                            display: 'flex',
                            gap: 12,
                            fontSize: 12,
                            alignItems: 'center',
                            flexWrap: 'wrap',
                        }}
                    >
                        <MinimapLayerToggle
                            id="modal-show-textures"
                            label={t('mapEditor.minimap.textureLayer')}
                            checked={layers.textures}
                            onChange={handleLayerChange('textures')}
                        />
                        <MinimapLayerToggle
                            id="modal-show-mfo"
                            label="MFO"
                            checked={layers.mfo}
                            onChange={handleLayerChange('mfo')}
                            accent="#2d5a27"
                        />
                        <MinimapLayerToggle
                            id="modal-show-m"
                            label=".m"
                            checked={layers.m}
                            onChange={handleLayerChange('m')}
                            accent="#4a7aaa"
                        />
                        <MinimapLayerToggle
                            id="modal-show-o2"
                            label=".o2"
                            checked={layers.o2}
                            onChange={handleLayerChange('o2')}
                            accent="#aa6a4a"
                        />
                        <span id="modal-zoom-label" style={{ color: '#888', minWidth: 40 }}>
                            {modalZoomLabel}
                        </span>
                        {isSpawnEditor ? (
                            <span style={{ color: '#94A3B8', fontSize: 11 }}>{t('mapEditor.minimap.modalHint')}</span>
                        ) : null}
                        <button
                            id="btn-close-worldmap"
                            className="btn-secondary"
                            style={{ padding: '4px 12px', fontSize: 12 }}
                            onClick={() => runtimeActions.closeWorldMap?.()}
                        >
                            {t('common.close')}
                        </button>
                    </div>
                </div>
                <div style={{ overflow: 'hidden', flex: 1, position: 'relative' }}>
                    <canvas
                        ref={modalCanvasRef}
                        id="minimap-modal-canvas"
                        style={{ cursor: 'grab', display: 'block', width: '100%', height: '100%', imageRendering: 'pixelated' }}
                    />
                </div>
            </div>
        </ModalOverlay>
    );
}

export default function MinimapFloat() {
    return (
        <>
            <MinimapPanel />
            <MinimapTooltip />
            <MinimapModal />
        </>
    );
}
