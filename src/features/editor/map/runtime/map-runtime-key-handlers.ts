// @ts-nocheck
import { useKeyTooltipStore } from '@/features/editor/map/state/key-tooltip-store';

export function createMapRuntimeKeyHandlers({ toolManager }) {
    const shouldIgnoreEventTarget = (target) => {
        if (!target) return false;
        if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return true;
        return Boolean(target.isContentEditable);
    };

    const handleGlobalKeyDown = (event) => {
        if (shouldIgnoreEventTarget(event.target)) return;
        useKeyTooltipStore.getState().pressKey(event.key, event.code);
        toolManager.handleKeyDown(event);
    };

    const handleGlobalKeyUp = (event) => {
        toolManager.handleKeyUp(event);
        useKeyTooltipStore.getState().releaseKey(event.key, event.code);
    };

    return {
        handleGlobalKeyDown,
        handleGlobalKeyUp,
    };
}
