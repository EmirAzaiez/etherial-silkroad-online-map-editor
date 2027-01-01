import { create } from 'zustand';

const DEFAULT_STATE = {
    loaded: false,
    loadStatus: '',
    loadStatusColor: '#666',
    teleports: [],
    links: [],
    visibleCount: 0,
    selectedTeleport: null,
    editFields: null,
    placing: false,
    search: '',
    showLinks: true,
    showInactive: true,
    linkSourceTeleportId: null,
    linkBidirectional: true,
    linkFee: 0,
    dirtyCount: 0,
};

function buildEditFields(teleport: any) {
    if (!teleport) return null;
    return {
        codeName: teleport.codeName || '',
        assocRefObjCodeName: teleport.assocRefObjCodeName || 'xxx',
        zoneName: teleport.zoneName || 'xxx',
        service: Number(teleport.service ?? 1),
        genWorldID: Number(teleport.genWorldID ?? 1),
        genRegionID: Number(teleport.genRegionID ?? 0),
        genPosX: Number(teleport.genPosX ?? 0),
        genPosY: Number(teleport.genPosY ?? 0),
        genPosZ: Number(teleport.genPosZ ?? 0),
        genAreaRadius: Number(teleport.genAreaRadius ?? 30),
        canBeResurrectPos: !!teleport.canBeResurrectPos,
        canGotoResurrectPos: !!teleport.canGotoResurrectPos,
        bindInteractionMask: Number(teleport.bindInteractionMask ?? 1),
        fixedService: Number(teleport.fixedService ?? 0),
    };
}

/**
 * Reselecting the same gate (visual refresh after a camera pan, a drag, a
 * save) keeps what the user typed: a field that differs from the previous
 * record is a pending edit and wins over the new record, unless the caller
 * names it in `overwrite` (a drag owns the position fields). Another gate
 * starts from its own values.
 */
function mergeEditFields(state: any, teleport: any, overwrite: string[] = []) {
    const fresh: any = buildEditFields(teleport);
    const prev = state.selectedTeleport;
    if (!fresh || !prev || !state.editFields || prev.id !== teleport.id) return fresh;
    const base: any = buildEditFields(prev);
    const merged: any = { ...fresh };
    for (const key of Object.keys(fresh)) {
        if (overwrite.includes(key)) continue;
        if (state.editFields[key] !== base[key]) merged[key] = state.editFields[key];
    }
    return merged;
}

export const useTeleportStore = create<any>((set) => ({
    ...DEFAULT_STATE,
    setLoaded: (loaded: boolean) => set({ loaded }),
    setLoadStatus: (loadStatus: string, loadStatusColor = '#666') => set({ loadStatus, loadStatusColor }),
    setTeleports: (teleports: any[]) => set({ teleports }),
    setLinks: (links: any[]) => set({ links }),
    setVisibleCount: (visibleCount: number) => set({ visibleCount }),
    /**
     * `overwrite` names fields the new record wins on even if they were typed
     * (a drag's position); `reset` rebuilds them all (after a save, whose
     * normalised values replace what was typed).
     */
    setSelectedTeleport: (selectedTeleport: any, options: { overwrite?: string[]; reset?: boolean } = {}) =>
        set((state: any) => ({
            selectedTeleport,
            editFields: options.reset
                ? buildEditFields(selectedTeleport)
                : mergeEditFields(state, selectedTeleport, options.overwrite),
        })),
    setEditField: (field: string, value: any) =>
        set((state: any) => ({
            editFields: state.editFields ? { ...state.editFields, [field]: value } : null,
        })),
    setPlacing: (placing: boolean) => set({ placing }),
    setSearch: (search: string) => set({ search }),
    setShowLinks: (showLinks: boolean) => set({ showLinks }),
    setShowInactive: (showInactive: boolean) => set({ showInactive }),
    setLinkSourceTeleportId: (linkSourceTeleportId: number | null) => set({ linkSourceTeleportId }),
    setLinkBidirectional: (linkBidirectional: boolean) => set({ linkBidirectional }),
    setLinkFee: (linkFee: number) => set({ linkFee }),
    setDirtyCount: (dirtyCount: number) => set({ dirtyCount }),
    reset: () => set({ ...DEFAULT_STATE }),
}));
