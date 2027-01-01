'use client';

import { useEffect, useRef } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';

function drawPlaceholder(ctx, size) {
    ctx.fillStyle = '#1e1e2e';
    ctx.fillRect(0, 0, size, size);
}

export default function TextureThumbCanvas({ textureId, size = 32, className, title }) {
    const canvasRef = useRef(null);
    const loader = useEditorStore((s) => s.loader);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;

        const ctx = canvas.getContext('2d');
        drawPlaceholder(ctx, size);

        if (!loader || !loader.tile2dTable || textureId === undefined || textureId === null) {
            return undefined;
        }

        const entry = loader.tile2dTable[textureId];
        if (!entry) return undefined;

        let cancelled = false;
        const cached = loader._textureCanvasCache?.get(entry.filename);

        if (cached) {
            ctx.drawImage(cached, 0, 0, size, size);
            return undefined;
        }

        loader._loadTileTexture?.(entry.filename).then((loaded) => {
            if (cancelled || !loaded || !canvasRef.current) return;
            const currentCtx = canvasRef.current.getContext('2d');
            drawPlaceholder(currentCtx, size);
            currentCtx.drawImage(loaded, 0, 0, size, size);
        });

        return () => {
            cancelled = true;
        };
    }, [loader, size, textureId]);

    return <canvas ref={canvasRef} width={size} height={size} className={className} title={title} />;
}
