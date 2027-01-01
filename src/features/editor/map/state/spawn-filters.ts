// What the spawn editor draws, and what it hides.
//
// A live world has tens of thousands of nests; dropping all of them into the 3D
// scene at once makes the map unreadable and the frame rate miserable. The
// filter is therefore a first-class part of the tool, not a nicety — and it
// lives here, as one pure predicate, so the panel and the renderer can never
// disagree about what "visible" means.

export type SpawnType = 'monster' | 'npc' | 'pet';

export type SpawnFilters = {
    /** Free text over codeName, objName and the nest id. */
    query: string;
    /** Per-kind master switches. */
    types: Record<SpawnType, boolean>;
    /** Inclusive level window; null = open-ended. */
    levelMin: number | null;
    levelMax: number | null;
    /** Only nests whose tactics make them attack on sight. */
    aggressiveOnly: boolean;
    /** Isolate a single hive / tactics group; null = no restriction. */
    hiveId: number | null;
    tacticsId: number | null;
    /**
     * Isolate specific mobs by codeName. null = everything (the common case);
     * an empty array means the user unchecked all of them and expects an empty
     * map, so null and [] are deliberately NOT the same thing.
     */
    codeNames: string[] | null;
    /** Render options — not part of the predicate. */
    hideZones: boolean;
    hideModels: boolean;
};

export const DEFAULT_SPAWN_FILTERS: SpawnFilters = {
    query: '',
    types: { monster: true, npc: true, pet: true },
    levelMin: null,
    levelMax: null,
    aggressiveOnly: false,
    hiveId: null,
    tacticsId: null,
    codeNames: null,
    hideZones: false,
    hideModels: false,
};

/** True when at least one filter is narrowing the map. */
export function isSpawnFilterActive(f: SpawnFilters): boolean {
    return (
        f.query.trim() !== '' ||
        !f.types.monster ||
        !f.types.npc ||
        !f.types.pet ||
        f.levelMin != null ||
        f.levelMax != null ||
        f.aggressiveOnly ||
        f.hiveId != null ||
        f.tacticsId != null ||
        f.codeNames != null
    );
}

/**
 * Does this nest survive the filter?
 *
 * Region visibility is NOT checked here — that is the loader's business and
 * changes as the user flies around; this is purely about the nest's own data.
 */
export function nestMatchesFilters(nest: any, f: SpawnFilters): boolean {
    const type = nest.spawnType as SpawnType;
    if (type in f.types && !f.types[type]) return false;

    if (f.codeNames && !f.codeNames.includes(nest.codeName)) return false;
    if (f.hiveId != null && Number(nest.dwHiveID) !== f.hiveId) return false;
    if (f.tacticsId != null && Number(nest.dwTacticsID) !== f.tacticsId) return false;
    if (f.aggressiveOnly && !Number(nest.aggressType)) return false;

    // Level 0 means "not a character" (most NPCs) — a level window is a request
    // for monsters in that band, so unleveled nests drop out rather than pile up
    // at the bottom of every range.
    const level = Number(nest.level) || 0;
    if (f.levelMin != null && level < f.levelMin) return false;
    if (f.levelMax != null && level > f.levelMax) return false;

    const q = f.query.trim().toLowerCase();
    if (q) {
        const hay = `${nest.codeName ?? ''} ${nest.objName ?? ''} ${nest.dwNestID ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
    }
    return true;
}

export type SpawnIndexEntry = {
    codeName: string;
    objName: string;
    spawnType: SpawnType;
    level: number;
    /** Nests of this mob in the whole world. */
    count: number;
};

/** Build the per-mob breakdown the filter panel checkboxes are drawn from. */
export function buildSpawnIndex(nests: any[]): SpawnIndexEntry[] {
    const byCode = new Map<string, SpawnIndexEntry>();
    for (const nest of nests) {
        const codeName = String(nest.codeName ?? '');
        if (!codeName) continue;
        const hit = byCode.get(codeName);
        if (hit) {
            hit.count += 1;
            continue;
        }
        byCode.set(codeName, {
            codeName,
            objName: String(nest.objName ?? ''),
            spawnType: (nest.spawnType ?? 'monster') as SpawnType,
            level: Number(nest.level) || 0,
            count: 1,
        });
    }
    return [...byCode.values()].sort((a, b) => b.count - a.count || a.codeName.localeCompare(b.codeName));
}
