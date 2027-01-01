'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import ModalOverlay from '../shared/ModalOverlay';
import { useMapRuntimeModalStore } from '@/features/editor/map/state/map-runtime-modal-store';
import { DEFAULT_REGION_LOAD_RADIUS } from '@/shared/game/engine/constants';
import { joinPath, listDir, readBinary } from '@/shared/game/engine/fs';
import { parseDDJ } from '@/shared/game/parsers/ddj';
import { useT } from '@/shared/i18n/i18n';

const STARTUP_CONFIG_STORAGE_KEY = 'sro-startup-config';
const STARTUP_CONFIG_VERSION = 2;
const LEGACY_DEFAULT_REGION_LOAD_RADIUS = 3;

function clampRadius(value) {
    if (!Number.isFinite(value)) return DEFAULT_REGION_LOAD_RADIUS;
    return Math.max(1, Math.min(8, Math.round(value)));
}

function loadSavedStartupConfig() {
    try {
        const saved = JSON.parse(localStorage.getItem(STARTUP_CONFIG_STORAGE_KEY) || 'null');
        if (!saved || typeof saved !== 'object') return null;

        const version = Number.isFinite(saved.version) ? saved.version : 1;
        const migrated = {
            ...saved,
            radius:
                version < STARTUP_CONFIG_VERSION && clampRadius(saved.radius) === LEGACY_DEFAULT_REGION_LOAD_RADIUS
                    ? DEFAULT_REGION_LOAD_RADIUS
                    : clampRadius(saved.radius),
            version: STARTUP_CONFIG_VERSION,
        };

        return migrated;
    } catch {
        return null;
    }
}

function buildBounds(mapInfo) {
    let minX = 255;
    let maxX = 0;
    let minY = 127;
    let maxY = 0;
    const mfoRegions = [];

    if (mapInfo) {
        for (const region of mapInfo.regions) {
            if (region.isDungeon) continue;
            mfoRegions.push(region);
            if (region.x < minX) minX = region.x;
            if (region.x > maxX) maxX = region.x;
            if (region.y < minY) minY = region.y;
            if (region.y > maxY) maxY = region.y;
        }
    }

    return {
        mfoRegions,
        minX,
        maxX,
        minY,
        maxY,
        rangeX: maxX - minX + 1,
        rangeY: maxY - minY + 1,
    };
}

export default function MapStartupConfigModal() {
    const t = useT();
    const request = useMapRuntimeModalStore((s) => s.startupConfigRequest);
    const confirmStartupConfig = useMapRuntimeModalStore((s) => s.confirmStartupConfig);
    const cancelStartupConfig = useMapRuntimeModalStore((s) => s.cancelStartupConfig);

    const canvasRef = useRef(null);
    const compositeRef = useRef(null);

    const bounds = useMemo(() => (request?.mapInfo ? buildBounds(request.mapInfo) : null), [request]);

    const saved = useMemo(() => loadSavedStartupConfig(), [request]);
    const [x, setX] = useState(saved?.x ?? 167);
    const [y, setY] = useState(saved?.y ?? 97);
    const [radius, setRadius] = useState(saved?.radius ?? DEFAULT_REGION_LOAD_RADIUS);
    const [hoverCoord, setHoverCoord] = useState('');
    const [previewVersion, setPreviewVersion] = useState(0);

    useEffect(() => {
        const nextSaved = loadSavedStartupConfig();
        setX(nextSaved?.x ?? 167);
        setY(nextSaved?.y ?? 97);
        setRadius(nextSaved?.radius ?? DEFAULT_REGION_LOAD_RADIUS);
        setHoverCoord('');
        setPreviewVersion((version) => version + 1);
    }, [request]);

    useEffect(() => {
        if (!request || !bounds) return undefined;

        let disposed = false;
        let nextBitmap = null;

        (async () => {
            try {
                const dirPath = joinPath(request.loader.rootDirPath, 'Media', 'minimap');
                const entries = await listDir(dirPath);
                const files = [];

                for (const entry of entries) {
                    if (!entry.isFile || !entry.name.endsWith('.ddj')) continue;
                    const match = entry.name.match(/^(\d+)x(\d+)\.ddj$/);
                    if (match) {
                        files.push({
                            rx: parseInt(match[1], 10),
                            ry: parseInt(match[2], 10),
                            name: entry.name,
                        });
                    }
                }

                if (files.length === 0) return;

                const tileSize = 4;
                const compCanvas = document.createElement('canvas');
                compCanvas.width = bounds.rangeX * tileSize;
                compCanvas.height = bounds.rangeY * tileSize;
                const compCtx = compCanvas.getContext('2d');

                const batchSize = 40;
                for (let i = 0; i < files.length; i += batchSize) {
                    const chunk = files.slice(i, i + batchSize);
                    const results = await Promise.allSettled(
                        chunk.map(async ({ rx, ry, name }) => {
                            const buffer = await readBinary(joinPath(dirPath, name));
                            const { width, height, rgba } = parseDDJ(buffer);
                            const imageData = new ImageData(
                                new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength),
                                width,
                                height,
                            );
                            const bitmap = await createImageBitmap(imageData);
                            return { rx, ry, bitmap };
                        }),
                    );

                    for (const result of results) {
                        if (result.status !== 'fulfilled') continue;
                        const { rx, ry, bitmap } = result.value;
                        compCtx.drawImage(
                            bitmap,
                            (rx - bounds.minX) * tileSize,
                            (bounds.maxY - ry) * tileSize,
                            tileSize,
                            tileSize,
                        );
                        bitmap.close();
                    }
                }

                nextBitmap = await createImageBitmap(compCanvas);
                if (disposed) {
                    nextBitmap.close();
                    return;
                }

                if (compositeRef.current?.close) compositeRef.current.close();
                compositeRef.current = nextBitmap;
                setPreviewVersion((version) => version + 1);
            } catch {
                // Ignore preview loading failures; the MFO overlay is still enough to operate.
            }
        })();

        return () => {
            disposed = true;
            if (nextBitmap?.close) nextBitmap.close();
        };
    }, [request, bounds]);

    useEffect(() => {
        if (!request || !bounds || !canvasRef.current) return;

        const canvas = canvasRef.current;
        const scale = 3;
        canvas.width = bounds.rangeX * scale;
        canvas.height = bounds.rangeY * scale;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#0a0a14';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        if (compositeRef.current) {
            ctx.drawImage(compositeRef.current, 0, 0, canvas.width, canvas.height);
        }

        ctx.fillStyle = 'rgba(45, 90, 39, 0.4)';
        for (const region of bounds.mfoRegions) {
            ctx.fillRect((region.x - bounds.minX) * scale, (bounds.maxY - region.y) * scale, scale, scale);
        }

        const rx1 = x - radius;
        const ry1 = y - radius;
        const rx2 = x + radius;
        const ry2 = y + radius;
        const px = (rx1 - bounds.minX) * scale;
        const py = (bounds.maxY - ry2) * scale;
        const pw = (rx2 - rx1 + 1) * scale;
        const ph = (ry2 - ry1 + 1) * scale;

        ctx.strokeStyle = '#e8c547';
        ctx.lineWidth = 2;
        ctx.strokeRect(px, py, pw, ph);

        const cx = (x - bounds.minX) * scale + scale / 2;
        const cy = (bounds.maxY - y) * scale + scale / 2;
        ctx.strokeStyle = '#ff4444';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx - 5, cy);
        ctx.lineTo(cx + 5, cy);
        ctx.moveTo(cx, cy - 5);
        ctx.lineTo(cx, cy + 5);
        ctx.stroke();
    }, [request, bounds, x, y, radius, previewVersion]);

    useEffect(
        () => () => {
            if (compositeRef.current?.close) {
                compositeRef.current.close();
                compositeRef.current = null;
            }
        },
        [],
    );

    if (!request || !bounds) return null;

    const scale = 3;

    const handleConfirm = () => {
        localStorage.setItem(
            STARTUP_CONFIG_STORAGE_KEY,
            JSON.stringify({ x, y, radius, version: STARTUP_CONFIG_VERSION }),
        );
        confirmStartupConfig({ x, y, radius });
    };

    const handleCanvasClick = (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const px = (event.clientX - rect.left) * (event.currentTarget.width / rect.width);
        const py = (event.clientY - rect.top) * (event.currentTarget.height / rect.height);
        const nextX = Math.floor(px / scale) + bounds.minX;
        const nextY = bounds.maxY - Math.floor(py / scale);

        if (nextX >= 0 && nextX <= 255 && nextY >= 0 && nextY <= 127) {
            setX(nextX);
            setY(nextY);
        }
    };

    const handleCanvasMove = (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const px = (event.clientX - rect.left) * (event.currentTarget.width / rect.width);
        const py = (event.clientY - rect.top) * (event.currentTarget.height / rect.height);
        const nextX = Math.floor(px / scale) + bounds.minX;
        const nextY = bounds.maxY - Math.floor(py / scale);

        if (nextX >= bounds.minX && nextX <= bounds.maxX && nextY >= bounds.minY && nextY <= bounds.maxY) {
            setHoverCoord(`(${nextX}, ${nextY})`);
        } else {
            setHoverCoord('');
        }
    };

    return (
        <ModalOverlay onClose={() => cancelStartupConfig()}>
            <div className="startup-box startup-box-map">
                <h2>{t('mapEditor.startup.loadConfiguration')}</h2>
                <div className="startup-map-wrap">
                    <canvas
                        ref={canvasRef}
                        id="startup-map-canvas"
                        onClick={handleCanvasClick}
                        onMouseMove={handleCanvasMove}
                        onMouseLeave={() => setHoverCoord('')}
                    />
                    <div id="startup-map-coord" className="startup-map-coord">
                        {hoverCoord}
                    </div>
                </div>
                <div className="startup-controls">
                    <div className="startup-row">
                        <label>
                            {t('mapEditor.startup.regionX')}:{' '}
                            <input
                                type="number"
                                id="startup-x"
                                min="0"
                                max="255"
                                value={x}
                                onChange={(e) => setX(parseInt(e.target.value || '0', 10))}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleConfirm();
                                }}
                            />
                        </label>
                        <label>
                            {t('mapEditor.startup.regionY')}:{' '}
                            <input
                                type="number"
                                id="startup-y"
                                min="0"
                                max="127"
                                value={y}
                                onChange={(e) => setY(parseInt(e.target.value || '0', 10))}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleConfirm();
                                }}
                            />
                        </label>
                    </div>
                    <label>
                        {t('mapEditor.startup.loadRadius')}:{' '}
                        <input
                            type="range"
                            id="startup-radius"
                            min="1"
                            max="8"
                            value={radius}
                            style={{ verticalAlign: 'middle' }}
                            onChange={(e) => setRadius(parseInt(e.target.value, 10))}
                        />
                        <span id="startup-radius-value">{radius}</span>
                    </label>
                    <div className="startup-actions">
                        <button id="btn-startup-go" className="btn-primary" onClick={handleConfirm}>
                            {t('mapEditor.startup.load')}
                        </button>
                    </div>
                </div>
            </div>
        </ModalOverlay>
    );
}
