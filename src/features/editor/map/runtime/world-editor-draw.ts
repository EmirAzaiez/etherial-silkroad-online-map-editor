export function drawWorldEditor(editor) {
    const ctx = editor._ctx;
    if (!ctx) return;

    const scale = editor._scale;
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, editor._canvas.width, editor._canvas.height);

    ctx.save();
    ctx.translate(editor._panX, editor._panY);
    ctx.scale(editor._zoom, editor._zoom);

    const composite = editor._minimap?._compositeImage ?? editor.compositeImage;
    if (composite) {
        ctx.drawImage(composite, 0, 0, editor.rangeX * scale, editor.rangeY * scale);
    }

    if (editor._layers.m && editor.fileData.m) {
        ctx.fillStyle = 'rgba(74, 122, 170, 0.4)';
        for (const key of editor.fileData.m) {
            const [rx, ry] = key.split(',').map(Number);
            ctx.fillRect(editor._regionToPixelX(rx), editor._regionToPixelY(ry), scale, scale);
        }
    }

    if (editor._layers.o2 && editor.fileData.o2) {
        ctx.fillStyle = 'rgba(170, 106, 74, 0.4)';
        for (const key of editor.fileData.o2) {
            const [rx, ry] = key.split(',').map(Number);
            ctx.fillRect(editor._regionToPixelX(rx), editor._regionToPixelY(ry), scale, scale);
        }
    }

    if (editor._layers.memory) {
        drawMemorySet(editor, ctx, editor.memoryData.loaded, 'rgba(180, 130, 220, 0.5)', scale);
        drawMemorySet(editor, ctx, editor.memoryData.preserved, 'rgba(220, 180, 130, 0.35)', scale);
    }

    if (editor._layers.mfo) {
        ctx.fillStyle = 'rgba(45, 90, 39, 0.45)';
        for (let ry = 0; ry <= 127; ry++) {
            for (let rx = 0; rx <= 255; rx++) {
                if (editor.mapInfo.hasRegion(rx, ry)) {
                    ctx.fillRect(editor._regionToPixelX(rx), editor._regionToPixelY(ry), scale, scale);
                }
            }
        }
    }

    if (editor._layers.boundary) {
        const bx = editor._regionToPixelX(editor.minX);
        const by = editor._regionToPixelY(editor.maxY);
        const bw = editor.mapInfo.mapWidth * scale;
        const bh = editor.mapInfo.mapHeight * scale;
        ctx.strokeStyle = '#ff4444';
        ctx.lineWidth = 2 / editor._zoom;
        ctx.strokeRect(bx, by, bw, bh);
    }

    if (editor._selection) {
        const { x1, y1, x2, y2 } = editor._selection;
        const px = editor._regionToPixelX(x1);
        const py = editor._regionToPixelY(y2);
        const pw = (x2 - x1 + 1) * scale;
        const ph = (y2 - y1 + 1) * scale;
        ctx.fillStyle = 'rgba(70, 130, 220, 0.2)';
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = '#4682dc';
        ctx.lineWidth = 1.5 / editor._zoom;
        ctx.strokeRect(px, py, pw, ph);
    }

    if (editor._pasteMode && editor._pasteGhost && editor._clipboard) {
        const { x1, y1, x2, y2 } = editor._clipboard;
        const ghostWidth = x2 - x1 + 1;
        const ghostHeight = y2 - y1 + 1;
        const ghostX = editor._pasteGhost.rx - Math.floor(ghostWidth / 2);
        const ghostY = editor._pasteGhost.ry - Math.floor(ghostHeight / 2);
        const px = editor._regionToPixelX(ghostX);
        const py = editor._regionToPixelY(ghostY + ghostHeight - 1);
        ctx.fillStyle = 'rgba(100, 200, 100, 0.15)';
        ctx.fillRect(px, py, ghostWidth * scale, ghostHeight * scale);
        ctx.setLineDash([4 / editor._zoom, 4 / editor._zoom]);
        ctx.strokeStyle = '#66cc66';
        ctx.lineWidth = 1.5 / editor._zoom;
        ctx.strokeRect(px, py, ghostWidth * scale, ghostHeight * scale);
        ctx.setLineDash([]);
    }

    ctx.restore();
}

function drawMemorySet(editor, ctx, entries, color, scale) {
    if (!entries) return;
    ctx.fillStyle = color;
    for (const key of entries) {
        const [rx, ry] = key.split(',').map(Number);
        ctx.fillRect(editor._regionToPixelX(rx), editor._regionToPixelY(ry), scale, scale);
    }
}
