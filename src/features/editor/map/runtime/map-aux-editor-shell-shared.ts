import type { CSSProperties, RefObject } from 'react';

export type ShellProps = {
    rootRef: RefObject<HTMLDivElement | null>;
    canvasRef?: RefObject<HTMLCanvasElement | null>;
};

export const closeButtonStyle: CSSProperties = {
    background: 'none',
    border: 'none',
    color: '#888',
    fontSize: 22,
    cursor: 'pointer',
    padding: '2px 6px',
    lineHeight: 1,
    borderRadius: 4,
    transition: 'color 0.15s,background 0.15s',
};
