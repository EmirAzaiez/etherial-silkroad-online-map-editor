'use client';

import { useEffect, useCallback } from 'react';
import { useModalStore } from '@/features/editor/shared/state/modal-store';

/**
 * Reusable modal backdrop with escape and click-outside-to-close.
 */
export default function ModalOverlay({ children, onClose }) {
    const closeModal = useModalStore((s) => s.closeModal);
    const handleClose = onClose || closeModal;

    const handleKeyDown = useCallback(
        (e) => {
            if (e.key === 'Escape') handleClose();
        },
        [handleClose],
    );

    useEffect(() => {
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleKeyDown]);

    return (
        <div
            id="startup-modal"
            style={{
                position: 'absolute',
                inset: 0,
                zIndex: 9999,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(0,0,0,0.6)',
            }}
            onClick={(e) => {
                if (e.target === e.currentTarget) handleClose();
            }}
        >
            {children}
        </div>
    );
}
