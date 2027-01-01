'use client';

import { useEffect, useState } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { VERSION } from '@/shared/version';
import { useModalStore } from '@/features/editor/shared/state/modal-store';

function getDirtyInfo(count) {
    if (count === 0) return null;
    if (count < 3) return { color: '#8bc34a', label: `${count} unsaved region${count > 1 ? 's' : ''} — Consider saving` };
    if (count < 5) return { color: '#ff9800', label: `${count} unsaved regions — You should save soon` };
    return { color: '#f44336', label: `${count} unsaved regions — Save now or risk losing everything!` };
}

/**
 * Fixed bottom status bar — replaces the imperative #status-bar from panel.js.
 */
export default function StatusBar({ legacyBindings = false }) {
    const statusText = useEditorStore((s) => s.statusText);
    const fpsCount = useEditorStore((s) => s.fpsCount);
    const loader = useEditorStore((s) => s.loader);
    const openModal = useModalStore((s) => s.openModal);
    const [dirtyCount, setDirtyCount] = useState(0);

    useEffect(() => {
        if (!loader) return;
        const id = setInterval(() => {
            const count = loader.getDirtyRegionCount?.() ?? 0;
            setDirtyCount(count);
        }, 2000);
        return () => clearInterval(id);
    }, [loader]);

    const handleCreditsClick = legacyBindings ? undefined : () => openModal('credits');
    const handleVersionClick = legacyBindings ? undefined : () => openModal('changelog');
    const dirtyInfo = getDirtyInfo(dirtyCount);

    return (
        <div id="status-bar">
            <span id="status-text">{statusText || 'Ready - Open a Map folder to begin'}</span>
            {dirtyInfo && (
                <span style={{
                    color: dirtyInfo.color,
                    fontWeight: dirtyCount >= 5 ? 700 : 500,
                    fontSize: 11,
                    animation: dirtyCount >= 5 ? 'pulse-dirty 1.5s ease-in-out infinite' : undefined,
                }}>
                    {dirtyInfo.label}
                </span>
            )}
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span id="editor-credit" style={{ cursor: 'pointer' }} onClick={handleCreditsClick}>
                    Ethereal Editor by Emir
                </span>
                <span id="version-tag" onClick={handleVersionClick}>
                    v{VERSION}
                </span>
            </span>
            <span id="status-right" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span id="fps-counter">{fpsCount > 0 ? `${fpsCount} FPS` : ''}</span>
            </span>
        </div>
    );
}
