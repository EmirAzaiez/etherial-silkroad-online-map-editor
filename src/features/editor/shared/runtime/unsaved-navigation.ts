import { useEditorStore } from '@/features/editor/shared/state/editor-store';

export function getUnsavedNavigationPrompt() {
    return useEditorStore.getState().getUnsavedNavigationPrompt?.() || null;
}

export function confirmUnsavedNavigation() {
    if (typeof window === 'undefined') return true;
    const prompt = getUnsavedNavigationPrompt();
    if (!prompt) return true;
    return window.confirm(prompt);
}
