'use client';

import { useMusicEditorStore } from '@/features/editor/map/state/music-editor-store';
import { MusicEditorModalHost, MusicEditorSidebar } from '@/features/editor/map/runtime/MapAuxMusicEditorShellSections';
import { closeButtonStyle, type ShellProps } from '@/features/editor/map/runtime/map-aux-editor-shell-shared';

export function MusicEditorShell({ rootRef, canvasRef }: ShellProps) {
    const coordText = useMusicEditorStore((s) => s.coordText);
    const zoomText = useMusicEditorStore((s) => s.zoomText);
    const statusText = useMusicEditorStore((s) => s.statusText);
    const actions = useMusicEditorStore((s) => s.actions);

    return (
        <div ref={rootRef} id="music-editor-modal">
            <div className="rse-layout">
                <div className="rse-main">
                    <div className="rse-header">
                        <span style={{ fontSize: 12, color: '#ccc', fontWeight: 600, marginRight: 8 }}>
                            Music Editor
                        </span>
                        <span style={{ fontSize: 11, color: '#888' }}>
                            Click=Assign zone | Right-click=Remove | Space=Pan
                        </span>
                        <span style={{ flex: 1 }} />
                        <span id="me-coord" style={{ color: '#888', fontSize: 11, minWidth: 70 }}>
                            {coordText}
                        </span>
                        <span id="me-zoom" style={{ color: '#888', fontSize: 11, minWidth: 35 }}>
                            {zoomText}
                        </span>
                        <button
                            id="me-save"
                            className="btn-save"
                            style={{ padding: '3px 12px', fontSize: 12 }}
                            onClick={() => actions.save?.()}
                            disabled={!actions.save}
                        >
                            Save
                        </button>
                        <span
                            id="me-status"
                            style={{
                                color: '#e8c547',
                                fontSize: 11,
                                maxWidth: 250,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {statusText}
                        </span>
                        <button
                            id="me-close"
                            style={closeButtonStyle}
                            onClick={() => actions.close?.()}
                            disabled={!actions.close}
                        >
                            &times;
                        </button>
                    </div>
                    <div className="rse-canvas-wrap">
                        <canvas
                            ref={canvasRef}
                            id="me-canvas"
                            style={{ display: 'block', width: '100%', height: '100%' }}
                        />
                    </div>
                </div>
                <div className="rse-sidebar">
                    <MusicEditorSidebar />
                </div>
                <MusicEditorModalHost />
            </div>
        </div>
    );
}
