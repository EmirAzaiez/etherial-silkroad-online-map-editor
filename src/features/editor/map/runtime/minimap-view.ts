// @ts-nocheck
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';

export function clampMinimapPanelPan(minimap) {
    const width = minimap.canvas.width;
    const height = minimap.canvas.height;
    const mapWidth = minimap.rangeX * minimap.scale * minimap._panelZoom;
    const mapHeight = minimap.rangeY * minimap.scale * minimap._panelZoom;
    minimap._panelPanX = Math.max(width - mapWidth, Math.min(0, minimap._panelPanX));
    minimap._panelPanY = Math.max(height - mapHeight, Math.min(0, minimap._panelPanY));
}

export function minimapCanvasToRegion(minimap, canvas, event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    let px = (event.clientX - rect.left) * scaleX;
    let py = (event.clientY - rect.top) * scaleY;

    if (canvas === minimap._modalCanvas) {
        px = (px - minimap._modalPanX) / minimap._modalZoom;
        py = (py - minimap._modalPanY) / minimap._modalZoom;
    } else if (canvas === minimap.canvas) {
        px = (px - minimap._panelPanX) / minimap._panelZoom;
        py = (py - minimap._panelPanY) / minimap._panelZoom;
    }

    const scale = canvas === minimap._modalCanvas ? minimap._modalScale : minimap.scale;
    const rx = Math.floor(px / scale) + minimap.minX;
    const ry = minimap.maxY - Math.floor(py / scale);
    return { rx, ry };
}

export function minimapRegionToPixelX(minimap, regionX, scale) {
    return (regionX - minimap.minX) * scale;
}

export function minimapRegionToPixelY(minimap, regionY, scale) {
    return (minimap.maxY - regionY) * scale;
}

export function showMinimapTooltip(minimap, canvas, event) {
    const { rx, ry } = minimap._canvasToRegion(canvas, event);
    if (rx < 0 || rx > 255 || ry < 0 || ry > 127) {
        useMinimapStore.getState().hideTooltip();
        return;
    }

    const parts = [`(${rx}, ${ry})`];
    if (minimap.mapInfo.hasRegion(rx, ry)) parts.push('MFO');
    const key = `${rx},${ry}`;
    if (minimap.fileData.m?.has(key)) parts.push('.m');
    if (minimap.fileData.o2?.has(key)) parts.push('.o2');
    useMinimapStore.getState().setTooltip({
        visible: true,
        text: parts.join(' | '),
        x: event.clientX + 12,
        y: event.clientY - 8,
    });
}

export function drawMinimapToContext(minimap, ctx, scale, panX = 0, panY = 0, zoom = 1) {
    const width = ctx.canvas.width;
    const height = ctx.canvas.height;

    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(panX, panY);
    ctx.scale(zoom, zoom);

    if (minimap.layers.textures && minimap._compositeImage) {
        const totalW = minimap.rangeX * scale;
        const totalH = minimap.rangeY * scale;
        ctx.drawImage(minimap._compositeImage, 0, 0, totalW, totalH);
    }

    if (minimap.layers.mfo) {
        ctx.fillStyle = minimap.layers.textures ? 'rgba(45,90,39,0.4)' : '#2d5a27';
        for (let ry = minimap.minY; ry <= minimap.maxY; ry += 1) {
            for (let rx = minimap.minX; rx <= minimap.maxX; rx += 1) {
                if (minimap.mapInfo.hasRegion(rx, ry)) {
                    ctx.fillRect(minimap._regionToPixelX(rx, scale), minimap._regionToPixelY(ry, scale), scale, scale);
                }
            }
        }
    }

    const fileLayers = [
        { key: 'm', color: minimap.layers.textures ? 'rgba(74,122,170,0.4)' : '#4a7aaa' },
        { key: 'o2', color: minimap.layers.textures ? 'rgba(170,106,74,0.4)' : '#aa6a4a' },
    ];
    for (const { key, color } of fileLayers) {
        if (!minimap.layers[key] || !minimap.fileData[key]) continue;
        ctx.fillStyle = color;
        for (const fileKey of minimap.fileData[key]) {
            const [rx, ry] = fileKey.split(',').map(Number);
            ctx.fillRect(minimap._regionToPixelX(rx, scale), minimap._regionToPixelY(ry, scale), scale, scale);
        }
    }

    if (minimap.loadedRegions) {
        for (const key of minimap.loadedRegions) {
            const [rx, ry] = key.split(',').map(Number);
            const mfoActive = minimap.mapInfo.hasRegion(rx, ry);
            ctx.fillStyle = mfoActive ? 'rgba(74,158,63,0.5)' : 'rgba(138,110,63,0.5)';
            ctx.fillRect(minimap._regionToPixelX(rx, scale), minimap._regionToPixelY(ry, scale), scale, scale);
        }
    }

    if (minimap.cameraRegion) {
        const cx = minimap._regionToPixelX(minimap.cameraRegion.x, scale) + scale / 2;
        const cy = minimap._regionToPixelY(minimap.cameraRegion.y, scale) + scale / 2;
        const radius = Math.max(scale * 0.8, 3);

        ctx.beginPath();
        ctx.arc(cx, cy, radius + 1, 0, Math.PI * 2);
        ctx.fillStyle = '#ff4444';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
    }

    ctx.restore();
}

export function drawMinimap(minimap) {
    drawMinimapToContext(
        minimap,
        minimap.ctx,
        minimap.scale,
        minimap._panelPanX,
        minimap._panelPanY,
        minimap._panelZoom,
    );
    if (minimap._modal && minimap._modalCtx) {
        drawMinimapToContext(
            minimap,
            minimap._modalCtx,
            minimap._modalScale,
            minimap._modalPanX,
            minimap._modalPanY,
            minimap._modalZoom,
        );
    }
}

export function setMinimapCameraRegion(minimap, x, y) {
    if (minimap.cameraRegion && minimap.cameraRegion.x === x && minimap.cameraRegion.y === y) return;
    minimap.cameraRegion = { x, y };
    minimap.draw();
}

export function setMinimapLoadedRegions(minimap, keys) {
    minimap.loadedRegions = keys;
    minimap.draw();
}
