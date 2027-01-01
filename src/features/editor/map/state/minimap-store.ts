import { create } from 'zustand';

export type MinimapLayerKey = 'mfo' | 'm' | 'o2' | 'textures';

export type MinimapLayers = {
    mfo: boolean;
    m: boolean;
    o2: boolean;
    textures: boolean;
};

export type MinimapTooltipState = {
    visible: boolean;
    text: string;
    x: number;
    y: number;
};

type MinimapState = {
    panelCanvas: HTMLCanvasElement | null;
    modalCanvas: HTMLCanvasElement | null;
    layers: MinimapLayers;
    panelVisible: boolean;
    modalOpen: boolean;
    modalZoomLabel: string;
    tooltip: MinimapTooltipState;
    setPanelCanvas: (canvas: HTMLCanvasElement | null) => void;
    setModalCanvas: (canvas: HTMLCanvasElement | null) => void;
    setPanelVisible: (visible: boolean) => void;
    togglePanelVisible: () => void;
    setLayer: (layer: MinimapLayerKey, checked: boolean) => void;
    setModalOpen: (open: boolean) => void;
    setModalZoomLabel: (label: string) => void;
    setTooltip: (tooltip: Partial<MinimapTooltipState>) => void;
    hideTooltip: () => void;
    reset: () => void;
};

const defaultLayers = (): MinimapLayers => ({
    mfo: true,
    m: false,
    o2: false,
    textures: true,
});

const defaultTooltip = (): MinimapTooltipState => ({
    visible: false,
    text: '',
    x: 0,
    y: 0,
});

export const useMinimapStore = create<MinimapState>((set) => ({
    panelCanvas: null,
    modalCanvas: null,
    layers: defaultLayers(),
    panelVisible: true,
    modalOpen: false,
    modalZoomLabel: '1.0x',
    tooltip: defaultTooltip(),
    setPanelCanvas: (panelCanvas) =>
        set((state) => (state.panelCanvas === panelCanvas ? state : { panelCanvas })),
    setModalCanvas: (modalCanvas) =>
        set((state) => (state.modalCanvas === modalCanvas ? state : { modalCanvas })),
    setPanelVisible: (panelVisible) =>
        set((state) => (state.panelVisible === panelVisible ? state : { panelVisible })),
    togglePanelVisible: () =>
        set((state) => ({
            panelVisible: !state.panelVisible,
        })),
    setLayer: (layer, checked) =>
        set((state) =>
            state.layers[layer] === checked
                ? state
                : {
                      layers: { ...state.layers, [layer]: checked },
                  },
        ),
    setModalOpen: (modalOpen) => set((state) => (state.modalOpen === modalOpen ? state : { modalOpen })),
    setModalZoomLabel: (modalZoomLabel) =>
        set((state) => (state.modalZoomLabel === modalZoomLabel ? state : { modalZoomLabel })),
    setTooltip: (tooltip) =>
        set((state) => {
            const nextTooltip = { ...state.tooltip, ...tooltip };
            return nextTooltip.visible === state.tooltip.visible &&
                nextTooltip.text === state.tooltip.text &&
                nextTooltip.x === state.tooltip.x &&
                nextTooltip.y === state.tooltip.y
                ? state
                : { tooltip: nextTooltip };
        }),
    hideTooltip: () =>
        set((state) =>
            state.tooltip.visible
                ? {
                      tooltip: { ...state.tooltip, visible: false },
                  }
                : state,
        ),
    reset: () =>
        set({
            modalCanvas: null,
            layers: defaultLayers(),
            panelVisible: true,
            modalOpen: false,
            modalZoomLabel: '1.0x',
            tooltip: defaultTooltip(),
        }),
}));
