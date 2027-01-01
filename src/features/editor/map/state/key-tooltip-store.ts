import { create } from 'zustand';

type KeyTooltipState = {
    pressedKeys: Record<string, boolean>;
    pressKey: (key: string, code: string) => void;
    releaseKey: (key: string, code: string) => void;
    reset: () => void;
};

export const useKeyTooltipStore = create<KeyTooltipState>((set) => ({
    pressedKeys: {},
    pressKey: (key, code) =>
        set((state) => ({
            pressedKeys: {
                ...state.pressedKeys,
                ...(key ? { [key.toLowerCase()]: true } : {}),
                ...(code ? { [code]: true } : {}),
            },
        })),
    releaseKey: (key, code) =>
        set((state) => {
            const next = { ...state.pressedKeys };
            if (key) delete next[key.toLowerCase()];
            if (code) delete next[code];
            return { pressedKeys: next };
        }),
    reset: () => set({ pressedKeys: {} }),
}));
