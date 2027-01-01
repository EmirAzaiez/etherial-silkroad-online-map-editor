export type ProjectLoader = any;

export type ProjectStateSnapshot = {
    loader: ProjectLoader;
    mapLoaded: boolean;
    rootDirName: string | null;
};

export type ProjectStoreState = ProjectStateSnapshot & {
    setLoader: (loader: ProjectLoader) => void;
    setMapLoaded: (loaded: boolean) => void;
    setRootDirName: (name: string | null) => void;
    resetProjectState: () => void;
};
