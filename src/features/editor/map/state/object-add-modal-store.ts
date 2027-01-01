import { create } from 'zustand';

export type ObjectAddEntry = {
    objID: number;
    name: string;
    path: string;
    selected: boolean;
};

export type ObjectAddFolderOption = {
    name: string;
    count: number;
};

type ObjectAddModalState = {
    title: string;
    importLabel: string;
    searchText: string;
    collisionOnly: boolean;
    collisionScanRunning: boolean;
    collisionScanDone: boolean;
    countText: string;
    folderFilter: string[];
    folderOptions: ObjectAddFolderOption[];
    entries: ObjectAddEntry[];
    selectedObjID: number | null;
    infoText: string;
    infoTone: 'default' | 'error';
    importDisabled: boolean;
    refCharVisible: boolean;
    scale: number;
    setUiState: (
        next: Partial<
            Pick<
                ObjectAddModalState,
                | 'title'
                | 'importLabel'
                | 'searchText'
                | 'collisionOnly'
                | 'collisionScanRunning'
                | 'collisionScanDone'
                | 'countText'
                | 'folderFilter'
                | 'folderOptions'
                | 'entries'
                | 'selectedObjID'
                | 'infoText'
                | 'infoTone'
                | 'importDisabled'
                | 'refCharVisible'
                | 'scale'
            >
        >,
    ) => void;
    reset: (
        overrides?: Partial<
            Pick<
                ObjectAddModalState,
                | 'title'
                | 'importLabel'
                | 'collisionOnly'
                | 'collisionScanRunning'
                | 'collisionScanDone'
                | 'refCharVisible'
                | 'scale'
            >
        >,
    ) => void;
};

const defaultState = () => ({
    title: 'Add Object',
    importLabel: 'Import',
    searchText: '',
    collisionOnly: false,
    collisionScanRunning: false,
    collisionScanDone: false,
    countText: '0 objects',
    folderFilter: [] as string[],
    folderOptions: [] as ObjectAddFolderOption[],
    entries: [] as ObjectAddEntry[],
    selectedObjID: null as number | null,
    infoText: 'Select an object to preview',
    infoTone: 'default' as const,
    importDisabled: true,
    refCharVisible: true,
    scale: 1,
});

export const useObjectAddModalStore = create<ObjectAddModalState>((set) => ({
    ...defaultState(),
    setUiState: (next) => set(next),
    reset: (overrides = {}) => set({ ...defaultState(), ...overrides }),
}));
