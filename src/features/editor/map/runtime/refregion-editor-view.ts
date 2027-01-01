// @ts-nocheck
export function refRegionEditorRegionToPixelX(editor, rx) {
    return (rx - editor._minX) * editor._scale;
}

export function refRegionEditorRegionToPixelY(editor, rz) {
    return (editor._maxZ - rz) * editor._scale;
}

export function refRegionEditorCanvasToRegion(editor, event) {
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

export function getRefRegionEditorCursor(editor) {
    if (editor._spaceHeld) return editor._dragging ? 'grabbing' : 'grab';
    if (editor._mode === 'region') return 'pointer';
    if (editor._selected) return 'crosshair';
    return 'default';
}

export function fitRefRegionEditorToView(editor) {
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

export function zoomRefRegionEditorToContinent(editor, name) {
    if (!editor._canvas) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [id, assigned] of editor._assignments) {
        if (assigned !== name) continue;
        const rx = id & 0xff;
        const rz = (id >> 8) & 0xff;
        if (rx < minX) minX = rx;
        if (rx > maxX) maxX = rx;
        if (rz < minZ) minZ = rz;
        if (rz > maxZ) maxZ = rz;
    }
    if (!Number.isFinite(minX)) return;

    const scale = editor._scale;
    const padding = 2;
    const rangeX = (maxX - minX + 1) * padding;
    const rangeZ = (maxZ - minZ + 1) * padding;
    const fitX = editor._canvas.width / (rangeX * scale);
    const fitY = editor._canvas.height / (rangeZ * scale);
    const MAX_FOCUS_ZOOM = 4;
    editor._zoom = Math.max(editor._minZoom, Math.min(MAX_FOCUS_ZOOM, Math.min(fitX, fitY)));

    const centerXPix = ((minX + maxX) / 2 - editor._minX + 0.5) * scale;
    const centerZPix = (editor._maxZ - (minZ + maxZ) / 2 + 0.5) * scale;
    editor._panX = editor._canvas.width / 2 - centerXPix * editor._zoom;
    editor._panY = editor._canvas.height / 2 - centerZPix * editor._zoom;
    editor._setZoomText();
}

export function computeRefRegionEditorCentroids(editor) {
    const sums = new Map();
    for (const [id, name] of editor._assignments) {
        const x = id & 0xff;
        const z = (id >> 8) & 0xff;
        let sum = sums.get(name);
        if (!sum) {
            sum = { sx: 0, sz: 0, n: 0 };
            sums.set(name, sum);
        }
        sum.sx += x;
        sum.sz += z;
        sum.n += 1;
    }
    const result = new Map();
    for (const [name, sum] of sums) {
        result.set(name, { x: Math.round(sum.sx / sum.n), z: Math.round(sum.sz / sum.n) });
    }
    return result;
}

export function drawRefRegionEditor(editor) {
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

    for (const regionID of editor._mfoSet) {
        const rx = regionID & 0xff;
        const rz = (regionID >> 8) & 0xff;
        const px = editor._regionToPixelX(rx);
        const py = editor._regionToPixelY(rz);

        const continent = editor._assignments.get(regionID);
        if (continent) {
            const definition = editor._continents.get(continent);
            const isDisabled = definition && definition.assocServer === 0;
            ctx.fillStyle = definition ? definition.color : '#555';
            // assocServer === 0 → continent is unbound, render as faded grey overlay.
            ctx.globalAlpha = isDisabled ? 0.18 : 0.55;
        } else {
            ctx.fillStyle = '#1c1c2e';
            ctx.globalAlpha = 0.55;
        }
        ctx.fillRect(px, py, scale - gap, scale - gap);
    }
    ctx.globalAlpha = 1;

    // Diagonal hatch overlay on disabled continents (assocServer === 0) so it
    // reads clearly as "off" rather than just dimmed.
    ctx.save();
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
    ctx.lineWidth = Math.max(0.5, 1 / editor._zoom);
    for (const [regionID, name] of editor._assignments) {
        const definition = editor._continents.get(name);
        if (!definition || definition.assocServer !== 0) continue;
        const rx = regionID & 0xff;
        const rz = (regionID >> 8) & 0xff;
        const px = editor._regionToPixelX(rx);
        const py = editor._regionToPixelY(rz);
        const cell = scale - gap;
        ctx.beginPath();
        ctx.moveTo(px, py + cell);
        ctx.lineTo(px + cell, py);
        ctx.stroke();
    }
    ctx.restore();

    if (editor._selected && editor._zoom * scale >= 4) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5 / editor._zoom;
        for (const [regionID, name] of editor._assignments) {
            if (name !== editor._selected) continue;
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

    if (editor._selectedRegion != null && editor._zoom * scale >= 4) {
        const rx = editor._selectedRegion & 0xff;
        const rz = (editor._selectedRegion >> 8) & 0xff;
        ctx.strokeStyle = '#ffeb3b';
        ctx.lineWidth = 2 / editor._zoom;
        ctx.strokeRect(
            editor._regionToPixelX(rx) + 1 / editor._zoom,
            editor._regionToPixelY(rz) + 1 / editor._zoom,
            scale - gap - 2 / editor._zoom,
            scale - gap - 2 / editor._zoom,
        );
    }

    if (editor._zoom * scale >= 12) {
        ctx.font = `bold ${Math.max(9, 11 / editor._zoom)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        const centroids = editor._computeCentroids();
        for (const [name, pos] of centroids) {
            const px = editor._regionToPixelX(pos.x) + scale / 2;
            const py = editor._regionToPixelY(pos.z) + scale / 2;
            ctx.shadowColor = 'rgba(0,0,0,0.8)';
            ctx.shadowBlur = 3;
            ctx.fillText(name, px, py);
        }
        ctx.shadowBlur = 0;
    }

    ctx.restore();
}
