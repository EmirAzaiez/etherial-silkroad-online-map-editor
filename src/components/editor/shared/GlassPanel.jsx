'use client';

import { useRef, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'sro-panel-positions';

function loadPositions() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
        return {};
    }
}

function savePosition(id, x, y) {
    const positions = loadPositions();
    positions[id] = { x, y };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(positions));
}

/**
 * Reusable glass-panel container with optional drag support.
 * Replicates the existing CSS glass-panel pattern with localStorage-persisted positions.
 */
export default function GlassPanel({
    id,
    title,
    className = '',
    style,
    draggable = true,
    onClose,
    headerId,
    bodyId,
    children,
}) {
    const panelRef = useRef(null);
    const handleRef = useRef(null);

    useEffect(() => {
        if (!draggable || !panelRef.current) return;

        const el = panelRef.current;
        // Restore saved position
        const positions = loadPositions();
        const saved = positions[id];
        if (saved) {
            const container = el.parentElement?.getBoundingClientRect() || {
                width: window.innerWidth,
                height: window.innerHeight,
            };
            if (saved.x >= 0 && saved.x <= container.width - 50 && saved.y >= 0 && saved.y <= container.height - 50) {
                el.style.left = saved.x + 'px';
                el.style.top = saved.y + 'px';
                el.style.right = 'auto';
                el.style.bottom = 'auto';
            }
        }

        let dragging = false,
            offX = 0,
            offY = 0;

        function onMouseDown(e) {
            if (e.button !== 0) return;
            dragging = true;
            const rect = el.getBoundingClientRect();
            offX = e.clientX - rect.left;
            offY = e.clientY - rect.top;
            el.style.transition = 'none';
            e.preventDefault();
        }

        function onMouseMove(e) {
            if (!dragging) return;
            const container = document.querySelector('#editor-container');
            const cr = container
                ? container.getBoundingClientRect()
                : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
            let x = e.clientX - offX - cr.left;
            let y = e.clientY - offY - cr.top;
            x = Math.max(0, Math.min(x, cr.width - el.offsetWidth));
            y = Math.max(0, Math.min(y, cr.height - el.offsetHeight));
            el.style.left = x + 'px';
            el.style.top = y + 'px';
            el.style.right = 'auto';
            el.style.bottom = 'auto';
        }

        function onMouseUp() {
            if (dragging) {
                dragging = false;
                el.style.transition = '';
                const rect = el.getBoundingClientRect();
                const container = document.querySelector('#editor-container');
                const cr = container ? container.getBoundingClientRect() : { left: 0, top: 0 };
                savePosition(id, Math.round(rect.left - cr.left), Math.round(rect.top - cr.top));
            }
        }

        const handle = handleRef.current;
        if (handle) handle.addEventListener('mousedown', onMouseDown);
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);

        return () => {
            if (handle) handle.removeEventListener('mousedown', onMouseDown);
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, [id, draggable]);

    return (
        <div ref={panelRef} id={id} className={`glass-panel ${className}`} style={style}>
            {title && (
                <div ref={handleRef} id={headerId} className="glass-panel-header">
                    <span className="glass-panel-title">{title}</span>
                    {onClose && (
                        <button
                            className="glass-panel-close"
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={onClose}
                        >
                            &times;
                        </button>
                    )}
                </div>
            )}
            <div id={bodyId} className="glass-panel-body">
                {children}
            </div>
        </div>
    );
}
