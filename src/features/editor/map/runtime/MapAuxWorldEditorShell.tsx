'use client';

import { type CSSProperties } from 'react';
import { useWorldEditorStore } from '@/features/editor/map/state/world-editor-store';
import {
    WorldEditorCreateDialog,
    WorldEditorExportDialog,
    WorldEditorFlipDialog,
    WorldEditorHeader,
    WorldEditorImportDialog,
    WorldEditorLoaderOverlay,
    WorldEditorPopupMenu,
    WorldEditorRotateDialog,
} from '@/features/editor/map/runtime/MapAuxWorldEditorShellSections';
import { closeButtonStyle, type ShellProps } from '@/features/editor/map/runtime/map-aux-editor-shell-shared';

const worldFrameStyle: CSSProperties = {
    background: '#1a1a2e',
    border: '1px solid #3a3a4a',
    borderRadius: 8,
    padding: 0,
    width: '98vw',
    height: '96vh',
    display: 'flex',
    flexDirection: 'column',
    boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
    overflow: 'hidden',
    position: 'relative',
};

export function WorldEditorShell({ rootRef, canvasRef }: ShellProps) {
    const actions = useWorldEditorStore((s) => s.actions);

    return (
        <div ref={rootRef} id="world-editor-modal">
            <div style={worldFrameStyle}>
                <button
                    id="we-btn-close"
                    style={{ ...closeButtonStyle, position: 'absolute', top: 8, right: 12, zIndex: 10 }}
                    onClick={() => actions.close?.()}
                    disabled={!actions.close}
                >
                    &times;
                </button>
                <WorldEditorHeader />
                <div style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
                    <canvas
                        ref={canvasRef}
                        id="we-canvas"
                        style={{ display: 'block', width: '100%', height: '100%' }}
                    />
                </div>
                <WorldEditorLoaderOverlay />
                <WorldEditorPopupMenu />
                <WorldEditorCreateDialog />
                <WorldEditorExportDialog />
                <WorldEditorImportDialog />
                <WorldEditorFlipDialog />
                <WorldEditorRotateDialog />
            </div>
        </div>
    );
}
