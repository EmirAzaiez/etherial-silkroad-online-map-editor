'use client';

import { useEffect, useState } from 'react';
import ModalOverlay from '../shared/ModalOverlay';
import { useMapRuntimeModalStore } from '@/features/editor/map/state/map-runtime-modal-store';
import { useT } from '@/shared/i18n/i18n';

export default function MapImportHeightmapModal() {
    const t = useT();
    const request = useMapRuntimeModalStore((s) => s.importHeightmapRequest);
    const confirmImportHeightmap = useMapRuntimeModalStore((s) => s.confirmImportHeightmap);
    const cancelImportHeightmap = useMapRuntimeModalStore((s) => s.cancelImportHeightmap);

    const [file, setFile] = useState(null);
    const [sizeHint, setSizeHint] = useState('');
    const [minHeight, setMinHeight] = useState(0);
    const [maxHeight, setMaxHeight] = useState(500);
    const [textureID, setTextureID] = useState(1);
    const [startX, setStartX] = useState(167);
    const [startY, setStartY] = useState(97);

    useEffect(() => {
        setFile(null);
        setSizeHint('');
        setMinHeight(0);
        setMaxHeight(500);
        setTextureID(1);
        setStartX(request?.currentX ?? 167);
        setStartY(request?.currentY ?? 97);
    }, [request]);

    useEffect(() => {
        if (!file) {
            setSizeHint('');
            return undefined;
        }

        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const regX = Math.ceil(img.width / 96);
            const regY = Math.ceil(img.height / 96);
            setSizeHint(`${img.width}x${img.height}px -> ${regX}x${regY} region(s)`);
            URL.revokeObjectURL(url);
        };
        img.onerror = () => {
            setSizeHint('');
            URL.revokeObjectURL(url);
        };
        img.src = url;

        return () => URL.revokeObjectURL(url);
    }, [file]);

    if (!request) return null;

    const handleConfirm = () => {
        if (!file || Number.isNaN(startX) || Number.isNaN(startY)) return;
        confirmImportHeightmap({
            file,
            minHeight,
            maxHeight,
            textureID,
            startX,
            startY,
        });
    };

    return (
        <ModalOverlay onClose={() => cancelImportHeightmap()}>
            <div className="startup-box">
                <h2>{t('mapEditor.heightmap.title')}</h2>
                <p style={{ fontSize: 12, color: '#888', marginBottom: 10 }}>
                    {t('mapEditor.heightmap.description')}
                </p>

                <div style={{ marginBottom: 10 }}>
                    <label style={{ display: 'block', marginBottom: 4 }}>{t('mapEditor.heightmap.imageFile')}</label>
                    <input
                        type="file"
                        id="heightmap-file"
                        accept="image/*"
                        style={{ width: '100%', color: '#ccc' }}
                        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    />
                    <p id="heightmap-size-hint" style={{ fontSize: 11, color: '#666', marginTop: 4 }}>
                        {sizeHint}
                    </p>
                </div>

                <div className="startup-row">
                    <label>
                        {t('mapEditor.heightmap.minHeight')}:{' '}
                        <input
                            type="number"
                            id="heightmap-min"
                            step="10"
                            value={minHeight}
                            onChange={(e) => setMinHeight(parseFloat(e.target.value || '0'))}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleConfirm();
                                if (e.key === 'Escape') cancelImportHeightmap();
                            }}
                        />
                    </label>
                    <label>
                        {t('mapEditor.heightmap.maxHeight')}:{' '}
                        <input
                            type="number"
                            id="heightmap-max"
                            step="10"
                            value={maxHeight}
                            onChange={(e) => setMaxHeight(parseFloat(e.target.value || '0'))}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleConfirm();
                                if (e.key === 'Escape') cancelImportHeightmap();
                            }}
                        />
                    </label>
                </div>

                <div className="startup-row" style={{ marginTop: 8 }}>
                    <label>
                        {t('mapEditor.heightmap.textureId')}:{' '}
                        <input
                            type="number"
                            id="heightmap-texture"
                            min="0"
                            max="511"
                            value={textureID}
                            onChange={(e) => setTextureID(parseInt(e.target.value || '1', 10))}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleConfirm();
                                if (e.key === 'Escape') cancelImportHeightmap();
                            }}
                        />
                    </label>
                </div>

                <p style={{ fontSize: 12, color: '#ccc', marginBottom: 4, marginTop: 10 }}>
                    {t('mapEditor.heightmap.startRegion')}
                </p>
                <div className="startup-row">
                    <label>
                        X:{' '}
                        <input
                            type="number"
                            id="heightmap-start-x"
                            min="0"
                            max="255"
                            value={startX}
                            onChange={(e) => setStartX(parseInt(e.target.value || '0', 10))}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleConfirm();
                                if (e.key === 'Escape') cancelImportHeightmap();
                            }}
                        />
                    </label>
                    <label>
                        Y:{' '}
                        <input
                            type="number"
                            id="heightmap-start-y"
                            min="0"
                            max="127"
                            value={startY}
                            onChange={(e) => setStartY(parseInt(e.target.value || '0', 10))}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleConfirm();
                                if (e.key === 'Escape') cancelImportHeightmap();
                            }}
                        />
                    </label>
                </div>

                <div className="startup-actions" style={{ marginTop: 12 }}>
                        <button id="btn-heightmap-go" className="btn-primary" disabled={!file} onClick={handleConfirm}>
                        {t('mapEditor.heightmap.import')}
                    </button>
                    <button
                        id="btn-heightmap-cancel"
                        className="btn-secondary"
                        style={{ marginLeft: 8 }}
                        onClick={() => cancelImportHeightmap()}
                    >
                        {t('common.cancel')}
                    </button>
                </div>
            </div>
        </ModalOverlay>
    );
}
