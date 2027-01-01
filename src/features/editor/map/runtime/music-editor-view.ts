// @ts-nocheck
export function musicEditorRegionToPixelX(editor, rx) {
    return (rx - editor._minX) * editor._scale;
}

export function musicEditorRegionToPixelY(editor, rz) {
    return (editor._maxZ - rz) * editor._scale;
}

export function musicEditorCanvasToRegion(editor, event) {
    const rect = editor._canvas.getBoundingClientRect();
    let px = (event.clientX - rect.left) * (editor._canvas.width / rect.width);
    let py = (event.clientY - rect.top) * (editor._canvas.height / rect.height);
    px = (px - editor._panX) / editor._zoom;
    py = (py - editor._panY) / editor._zoom;
    return {
        x: Math.floor(px / editor._scale) + editor._minX,
        z: editor._maxZ - Math.floor(py / editor._scale),
    };
}

export function getMusicEditorCursor(editor) {
    if (editor._spaceHeld) return editor._dragging ? 'grabbing' : 'grab';
    if (editor._eraseMode || editor._selectedZone !== null) return 'crosshair';
    return 'default';
}

export function fitMusicEditorToView(editor) {
    const rangeX = editor._maxX - editor._minX + 1;
    const rangeZ = editor._maxZ - editor._minZ + 1;
    const scale = editor._scale;
    const fitX = editor._canvas.width / (rangeX * scale);
    const fitY = editor._canvas.height / (rangeZ * scale);
    editor._minZoom = Math.min(fitX, fitY);
    editor._zoom = editor._minZoom;
    editor._panX = (editor._canvas.width - rangeX * scale * editor._zoom) / 2;
    editor._panY = (editor._canvas.height - rangeZ * scale * editor._zoom) / 2;
    editor._setZoomText();
}

export function computeMusicEditorCentroids(editor) {
    const sums = new Map();
    for (const [id, idx] of editor._regionToZone) {
        const x = id & 0xff;
        const z = (id >> 8) & 0xff;
        let sum = sums.get(idx);
        if (!sum) {
            sum = { sx: 0, sz: 0, n: 0 };
            sums.set(idx, sum);
        }
        sum.sx += x;
        sum.sz += z;
        sum.n += 1;
    }

    const result = new Map();
    for (const [idx, sum] of sums) {
        result.set(idx, { x: Math.round(sum.sx / sum.n), z: Math.round(sum.sz / sum.n) });
    }
    return result;
}

export function drawMusicEditor(editor) {
    const ctx = editor._ctx;
    if (!ctx) return;
    const scale = editor._scale;

    ctx.fillStyle = '#0e0e1a';
    ctx.fillRect(0, 0, editor._canvas.width, editor._canvas.height);

    ctx.save();
    ctx.translate(editor._panX, editor._panY);
    ctx.scale(editor._zoom, editor._zoom);

    if (editor._compositeImage) {
        const totalW = (editor._maxX - editor._minX + 1) * scale;
        const totalH = (editor._maxZ - editor._minZ + 1) * scale;
        ctx.drawImage(editor._compositeImage, 0, 0, totalW, totalH);
    }

    const gap = editor._zoom * scale >= 8 ? 1 : 0;

    ctx.globalAlpha = 0.55;
    for (const regionID of editor._mfoSet) {
        const rx = regionID & 0xff;
        const rz = (regionID >> 8) & 0xff;
        const px = editor._regionToPixelX(rx);
        const py = editor._regionToPixelY(rz);

        const zoneIdx = editor._regionToZone.get(regionID);
        ctx.fillStyle = zoneIdx !== undefined ? editor._zoneColors.get(zoneIdx) || '#555' : '#1c1c2e';
        ctx.fillRect(px, py, scale - gap, scale - gap);
    }
    ctx.globalAlpha = 1;

    if (editor._selectedZone !== null && editor._zoom * scale >= 4) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5 / editor._zoom;
        for (const [regionID, idx] of editor._regionToZone) {
            if (idx !== editor._selectedZone) continue;
            const rx = regionID & 0xff;
            const rz = (regionID >> 8) & 0xff;
            ctx.strokeRect(
                editor._regionToPixelX(rx) + 0.5 / editor._zoom,
                editor._regionToPixelY(rz) + 0.5 / editor._zoom,
                scale - gap - 1 / editor._zoom,
                scale - gap - 1 / editor._zoom,
            );
        }
    }

    if (editor._zoom * scale >= 12) {
        ctx.font = `bold ${Math.max(9, 11 / editor._zoom)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        const centroids = editor._computeCentroids();
        for (const [idx, pos] of centroids) {
            const zone = editor._zones[idx];
            const music = editor._getZoneMusic(zone);
            const label = music || zone.folder || zone.name;
            const px = editor._regionToPixelX(pos.x) + scale / 2;
            const py = editor._regionToPixelY(pos.z) + scale / 2;
            ctx.shadowColor = 'rgba(0,0,0,0.8)';
            ctx.shadowBlur = 3;
            ctx.fillText(label, px, py);
        }
        ctx.shadowBlur = 0;
    }

    ctx.restore();
}
