// @ts-nocheck
/**
 * nvm-regen.ts — NVM regeneration, run in this tab.
 *
 * The engine (src/shared/game/nvm/nvm-engine.js) takes the .m/.o2 buffers we
 * read off the user's disk plus the live object cache, and returns the .nvm
 * buffers. There is no session, no upload, no polling: the data never leaves
 * the machine that owns it, so the whole class of "the terrain saved but the
 * .nvm didn't" failures (truncated bodies, edge timeouts, dropped sessions,
 * one-heavy-run-at-a-time queuing) is gone with the transport.
 *
 * Used by both the normal save (target = writeSet) and the regen-all flow
 * (target = every .m on disk). Identical code path, only the input scope
 * differs.
 */
// readBinarySaved/fileExistsSaved: the save pass just wrote fresh .m/.o2 via
// writeBinary, which targets the output tree during "Save As" — read them back
// from the same tree (with source-project fallback for untouched ring regions),
// otherwise the engine runs on stale/missing inputs and produces 0 NVMs.
import { readBinarySaved, writeBinary, fileExistsSaved, joinPath, ensureDir, dirExistsForWrite } from '@/shared/game/engine/fs';
import { getObjectCache } from '@/shared/game/engine/object-cache';
import { assertEditorAccess } from '@/shared/auth/require-editor-access';
import { parseNVM } from '@/shared/game/parsers/serialize-nvm';

// ─── .o2 parsing (lightweight) ──────────────────────────────────────────────

function extractObjIDsFromO2(buf: ArrayBuffer): Set<number> {
    const ids = new Set<number>();
    const view = new DataView(buf);
    let off = 12;
    try {
        for (let gz = 0; gz < 6; gz++) {
            for (let gx = 0; gx < 6; gx++) {
                for (let lod = 0; lod < 4; lod++) {
                    const count = view.getUint16(off, true); off += 2;
                    for (let e = 0; e < count; e++) {
                        ids.add(view.getUint32(off, true));
                        off += 4 + 12 + 2 + 4 + 2 + 2 + 1 + 1 + 2;
                    }
                }
            }
        }
    } catch { /* truncated */ }
    return ids;
}

// ─── Region helpers ─────────────────────────────────────────────────────────

function regionKey(rx: number, ry: number) {
    return `${ry}/${rx}`;
}

/** "nv_5993.nvm" → "147,89" (regionID = ry<<8 | rx). Null if it doesn't parse. */
function nvmNameToRegionKey(name: string): string | null {
    const m = /^nv_([0-9a-fA-F]{4})\.nvm$/.exec(name);
    if (!m) return null;
    const regionID = parseInt(m[1], 16);
    return `${regionID & 0xFF},${(regionID >> 8) & 0xFF}`;
}

function computeLinkingRing(regions: Array<{ rx: number; ry: number }>): Array<{ rx: number; ry: number }> {
    const targetSet = new Set(regions.map(r => regionKey(r.rx, r.ry)));
    const seen = new Set<string>();
    const ring: Array<{ rx: number; ry: number }> = [];
    for (const { rx, ry } of regions) {
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
            const nrx = rx + dx, nry = ry + dy;
            if (nrx < 0 || nry < 0 || nrx > 0xFF || nry > 0xFF) continue;
            const k = regionKey(nrx, nry);
            if (targetSet.has(k) || seen.has(k)) continue;
            seen.add(k);
            ring.push({ rx: nrx, ry: nry });
        }
    }
    return ring;
}

function computeO2Ring(regions: Array<{ rx: number; ry: number }>, radius: number): Set<string> {
    const keys = new Set<string>();
    for (const { rx, ry } of regions) {
        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                if (rx + dx < 0 || ry + dy < 0 || rx + dx > 0xFF || ry + dy > 0xFF) continue;
                keys.add(regionKey(rx + dx, ry + dy));
            }
        }
    }
    return keys;
}

// ─── Public types ───────────────────────────────────────────────────────────

export interface ObjectCacheContext {
    rootDirPath: string;
    dataIndex: any;
    objectInfoMap: Map<number, any>;
}

export interface RegenOptions {
    mapDirPath: string;
    dataDirPath: string;
    rootDirPath?: string;
    /** Regions whose NVM should be (re)written. */
    regions: Array<{ rx: number; ry: number }>;
    /**
     * Optional MFO active filter. When provided, ring (linking) regions that
     * are inactive are excluded so target NVMs don't reference neighbors the
     * GS won't load.
     */
    isRegionActive?: ((rx: number, ry: number) => boolean) | null;
    objectCacheContext?: ObjectCacheContext;
    onProgress?: (pct: number, msg: string) => void;
}

export interface RegenResult {
    written: number;
    requested: number;
    errors?: string[];
    /** "rx,ry" keys whose .nvm actually landed on disk this pass. */
    writtenKeys?: string[];
    /** "rx,ry" keys that were requested but produced no .nvm. */
    missingKeys?: string[];
    /** Requested keys dropped before the run because no .m exists on disk. */
    skippedNoMesh?: string[];
    /** Bridges/platforms with no walkable connection to ground (diagnostic). */
    bridgeWarnings?: BridgeWarning[];
    /**
     * Object IDs (listed in object.ifo) whose collision files could not be read
     * this run — they are absent from the generated navmeshes, i.e. walk-through.
     */
    missingCollisionIDs?: number[];
    /**
     * SR_GameServer/Data/navmesh copy: 'written', 'absent' (no SR_GameServer
     * folder in the project — the game server keeps its old navmesh until the
     * files are copied by hand) or 'failed'.
     */
    gameServerMirror?: 'written' | 'absent' | 'failed';
}

/** A bridge/platform/stairs object the engine couldn't connect to walkable ground. */
export interface BridgeWarning {
    rx: number;
    ry: number;
    /** Object world position (region-local nav units) for map markers. */
    posX: number;
    posZ: number;
    /** 'islanded' = no walkable entry at all; 'one-sided' = connected on a single side. */
    reason: 'islanded' | 'one-sided';
    objID: number;
    uid: number;
    openCells: number;
    exits: number;
}

// ─── Core flow ──────────────────────────────────────────────────────────────

export async function regenNVMs(opts: RegenOptions): Promise<RegenResult> {
    const { mapDirPath, dataDirPath, regions, objectCacheContext, onProgress, rootDirPath, isRegionActive } = opts;
    if (regions.length === 0) {
        return { written: 0, requested: 0 };
    }

    onProgress?.(0, `Preparing ${regions.length} regions…`);

    // 1. Linking ring of a seed set (filter by .m presence + MFO active).
    const ringOf = async (seed: Array<{ rx: number; ry: number }>) => {
        const candidate = computeLinkingRing(seed);
        const activeFiltered = isRegionActive
            ? candidate.filter(({ rx, ry }) => isRegionActive(rx, ry))
            : candidate;
        const out: Array<{ rx: number; ry: number }> = [];
        await Promise.all(activeFiltered.map(async ({ rx, ry }) => {
            const exists = await fileExistsSaved(joinPath(mapDirPath, String(ry), `${rx}.m`));
            if (exists) out.push({ rx, ry });
        }));
        return out;
    };

    // A region with no .m on disk can never produce a .nvm. The caller's target
    // list is a geometric 3-ring expansion around the edits, so it routinely
    // reaches MFO-active coordinates that simply have no terrain file. Counting
    // those as write targets would report "NVM incomplete: 40/49" on every
    // single save near a map edge and drown the real failures in noise.
    const seedTargets: Array<{ rx: number; ry: number }> = [];
    const skippedNoMesh: string[] = [];
    await Promise.all(regions.map(async (r) => {
        const exists = await fileExistsSaved(joinPath(mapDirPath, String(r.ry), `${r.rx}.m`));
        if (exists) seedTargets.push(r);
        else skippedNoMesh.push(`${r.rx},${r.ry}`);
    }));
    if (seedTargets.length === 0) {
        return {
            written: 0,
            requested: 0,
            errors: [`None of the ${regions.length} requested region(s) have a .m file on disk — nothing to generate.`],
            skippedNoMesh,
        };
    }

    // Promote the immediate linking ring (+1) into the WRITTEN set so BOTH ends
    // of every cross-region bridge link are serialized from THIS snapshot.
    // The outer ring (+2) is not written: the game server keeps loading the
    // .nvm it has on disk for those regions, so the engine links against THAT
    // layout (diskLayouts) instead of a recomputation of it, and reports every
    // ring region whose on-disk global edges no longer match the regions we
    // rewrite (wrong cell index, or one past its cell list: GS GetCell throws).
    // Those are promoted into the written set and the engine runs again.
    const ring1 = await ringOf(seedTargets);
    const seenTargets = new Set(seedTargets.map(r => `${r.rx},${r.ry}`));
    const writeTargets = [...seedTargets];
    for (const r of ring1) {
        const k = `${r.rx},${r.ry}`;
        if (!seenTargets.has(k)) { seenTargets.add(k); writeTargets.push(r); }
    }

    const mFiles = new Map<string, ArrayBuffer>();
    const o2Files = new Map<string, ArrayBuffer>();
    const o2Attempted = new Set<string>();
    const allObjIDs = new Set<number>();
    const writeTargetKeys = new Set(writeTargets.map(r => regionKey(r.rx, r.ry)));
    const localErrors: string[] = [];
    const unreadableO2: string[] = [];
    const navmeshDirRead = joinPath(dataDirPath, 'navmesh');

    // "rx,ry" → layout of the CURRENT on-disk .nvm, or null when there is none
    // (or it cannot be parsed). Read once per run.
    const diskLayoutCache = new Map<string, any>();
    const loadDiskLayout = async (rx: number, ry: number) => {
        const k = `${rx},${ry}`;
        if (diskLayoutCache.has(k)) return diskLayoutCache.get(k);
        let layout = null;
        const name = `nv_${((ry << 8) | rx).toString(16).padStart(4, '0')}.nvm`;
        try {
            const p = joinPath(navmeshDirRead, name);
            if (await fileExistsSaved(p)) {
                const parsed = parseNVM(await readBinarySaved(p));
                layout = {
                    cells: parsed.cells.map((c) => ({ tx: c.tx, tz: c.tz, tw: c.tw, th: c.th })),
                    openCount: parsed.openCount,
                    globalEdges: parsed.globalEdges.map((e) => ({
                        minX: e.min.x, minZ: e.min.z, maxX: e.max.x, maxZ: e.max.z,
                        flag: e.flag,
                        cell0: e.cells[0] & 0xFFFF,
                        cell1: e.cells[1] & 0xFFFF,
                        region1: e.regions[1] & 0xFFFF,
                    })),
                };
            }
        } catch (err: any) {
            console.warn(`[NVM] could not read ${name} for neighbour linking:`, err?.message || err);
            layout = null;
        }
        diskLayoutCache.set(k, layout);
        return layout;
    };

    // Ring candidates: active, and either a .m (can be regenerated) or an
    // on-disk .nvm (the GS loads it, so its links must stay right).
    const ringWithDisk = async (seed: Array<{ rx: number; ry: number }>) => {
        const candidate = computeLinkingRing(seed);
        const activeFiltered = isRegionActive
            ? candidate.filter(({ rx, ry }) => isRegionActive(rx, ry))
            : candidate;
        const out: Array<{ rx: number; ry: number; hasMesh: boolean }> = [];
        await Promise.all(activeFiltered.map(async ({ rx, ry }) => {
            const hasMesh = await fileExistsSaved(joinPath(mapDirPath, String(ry), `${rx}.m`));
            const layout = await loadDiskLayout(rx, ry);
            if (hasMesh || layout) out.push({ rx, ry, hasMesh });
        }));
        return out;
    };

    const { generateNVMs } = await import('@/shared/game/nvm/nvm-engine');
    // The time quota is the one thing still arbitrated server-side.
    await assertEditorAccess('NVM regeneration');

    const MAX_STALE_PASSES = 4;
    // Stale-neighbour promotions plus failure exclusions, all passes together.
    const MAX_PASSES = MAX_STALE_PASSES + 6;
    let ringRegions: Array<{ rx: number; ry: number; hasMesh: boolean }> = [];
    let engineOut: any = null;
    const missingCollisionIDs: number[] = [];
    let miniCache: Record<string, any> = {};
    let staleRounds = 0;

    // Write targets that will NOT get a new .nvm, and why. The game server
    // keeps loading their previous .nvm, whose global edges index the cells of
    // the neighbours as they are on disk (CRTNavEdge::LinkCells -> GetCell, a
    // checked at(): a wrong index walks into the wrong cell, one past the end
    // throws). So an excluded region is taken out of the write set and the
    // engine runs again: it then becomes a ring region, its neighbours link
    // against its on-disk layout, and if that layout points at the old cells
    // of a neighbour we rewrite, that neighbour keeps its old .nvm too.
    const excluded = new Map<string, 'o2' | 'engine' | 'neighbour'>();
    const excludedEngineErrors = new Set<string>();
    const excludeTargets = (keys: Iterable<string>, reason: 'o2' | 'engine' | 'neighbour') => {
        let count = 0;
        for (const k of keys) {
            if (excluded.has(k)) continue;
            const i = writeTargets.findIndex(r => `${r.rx},${r.ry}` === k);
            if (i < 0) continue;
            const [r] = writeTargets.splice(i, 1);
            writeTargetKeys.delete(regionKey(r.rx, r.ry));
            excluded.set(k, reason);
            count += 1;
        }
        return count;
    };
    const neighbourKeys = (k: string) => {
        const [rx, ry] = k.split(',').map(Number);
        return [`${rx + 1},${ry}`, `${rx - 1},${ry}`, `${rx},${ry + 1}`, `${rx},${ry - 1}`];
    };

    for (let pass = 0; ; pass++) {
        if (writeTargets.length === 0) break;
        if (pass >= MAX_PASSES) {
            throw new Error(
                `NVM generation aborted: the regions that failed (${[...excluded.keys()].slice(0, 6).join(' ')}) ` +
                `could not be isolated from the ones being rewritten after ${MAX_PASSES} passes. No .nvm was ` +
                `written, so the game server keeps a consistent set. ` +
                [...excludedEngineErrors, ...localErrors].slice(0, 3).join(' | '),
            );
        }
        ringRegions = await ringWithDisk(writeTargets);
        const diskLayouts = new Map<string, any>();
        for (const r of ringRegions) {
            const layout = await loadDiskLayout(r.rx, r.ry);
            if (layout) diskLayouts.set(`${r.rx},${r.ry}`, layout);
        }
        // Only regions the engine actually recomputes need their sources.
        const computed = [
            ...writeTargets,
            ...ringRegions.filter(r => r.hasMesh && !diskLayouts.has(`${r.rx},${r.ry}`)),
        ];
        const o2KeySet = computeO2Ring(computed, 2);

        onProgress?.(2, `Reading ${computed.length} .m + ${o2KeySet.size} .o2 from disk…`);

        // A .m we cannot read is a .nvm we cannot generate. Record it for a
        // write target (it used to vanish without a word).
        await Promise.all(computed.map(async ({ rx, ry }) => {
            const key = regionKey(rx, ry);
            if (mFiles.has(key)) return;
            try {
                mFiles.set(key, await readBinarySaved(joinPath(mapDirPath, String(ry), `${rx}.m`)));
            } catch (err: any) {
                if (writeTargetKeys.has(key)) {
                    localErrors.push(`Region (${rx},${ry}): could not read ${ry}/${rx}.m — ${err?.message || err}`);
                }
            }
        }));

        // A missing .o2 is normal (region without objects). One that EXISTS but
        // cannot be read is not: treating it as missing produced navmeshes
        // without any of its objects — reported as a success, walked through.
        await Promise.all([...o2KeySet].map(async (key) => {
            if (o2Attempted.has(key)) return;
            o2Attempted.add(key);
            const [ryStr, rxStr] = key.split('/');
            const o2Path = joinPath(mapDirPath, ryStr, `${rxStr}.o2`);
            let lastErr: any = null;
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    const buf = await readBinarySaved(o2Path);
                    o2Files.set(key, buf);
                    for (const id of extractObjIDsFromO2(buf)) allObjIDs.add(id);
                    return;
                } catch (err: any) {
                    lastErr = err;
                }
            }
            if (await fileExistsSaved(o2Path).catch(() => false)) {
                unreadableO2.push(key);
                localErrors.push(`Could not read ${ryStr}/${rxStr}.o2 — ${lastErr?.message || lastErr}`);
            }
        }));

        // Every region whose ±2 object window touches an unreadable .o2 would
        // come out missing those objects: it keeps its previous .nvm. Take it
        // out before the engine runs, so its neighbours link against that file.
        if (unreadableO2.length > 0) {
            const blocked = new Set<string>();
            for (const key of unreadableO2) {
                const [ry, rx] = key.split('/').map(Number);
                for (let dy = -2; dy <= 2; dy++) {
                    for (let dx = -2; dx <= 2; dx++) blocked.add(`${rx + dx},${ry + dy}`);
                }
            }
            if (excludeTargets(blocked, 'o2') > 0) continue; // ring changed: redo the pass
        }

        onProgress?.(8, `Preparing object metadata for ${allObjIDs.size} object IDs…`);

        // Make sure missing object cache entries are loaded. The engine reads
        // the cache entries directly — an evicted entry used to silently punch
        // walkable holes through solid buildings.
        const cachedObjects = getObjectCache();
        const missingObjIDs = [...allObjIDs].filter((id) => !cachedObjects?.[id]);
        if (missingObjIDs.length > 0) {
            if (!objectCacheContext?.dataIndex || !objectCacheContext?.objectInfoMap) {
                throw new Error('Object metadata is not ready. Reload the project and try again.');
            }
            const { ensureObjectCache } = await import('@/shared/game/engine/object-cache');
            await ensureObjectCache(
                objectCacheContext.rootDirPath,
                objectCacheContext.dataIndex,
                objectCacheContext.objectInfoMap,
                (done, total, desc) => {
                    const ratio = total > 0 ? done / total : 1;
                    onProgress?.(8 + Math.round(ratio * 4), desc || 'Preparing object metadata…');
                },
                missingObjIDs,
            );
        }

        // Hand the engine the live cache entries for exactly the objects in
        // scope. An ID object.ifo DOES list but with no entry means its files
        // failed to read: that object is missing from these navmeshes.
        const liveCache = getObjectCache() || {};
        const objectInfoMap = objectCacheContext?.objectInfoMap;
        miniCache = {};
        missingCollisionIDs.length = 0;
        let unknownObjects = 0;
        for (const id of allObjIDs) {
            const entry = liveCache[id];
            if (entry) miniCache[id] = entry;
            else if (objectInfoMap && !objectInfoMap.has(id)) unknownObjects += 1;
            else missingCollisionIDs.push(id);
        }
        if (unknownObjects > 0) {
            console.warn(`[NVM] ${unknownObjects} object ID(s) in the .o2 files are not listed in object.ifo`);
        }

        onProgress?.(15, `Running engine on ${writeTargets.length} target + ${ringRegions.length} ring regions…`);
        const startedAt = Date.now();
        engineOut = await generateNVMs({
            regions: writeTargets,
            ringRegions,
            // The engine drops each .m once parsed: give it a copy so a second
            // pass still has them.
            mFiles: new Map(mFiles),
            o2Files,
            miniCache,
            diskLayouts,
            onProgress: (done, total, phase) => {
                // Phase 1 (process) spans 15→55, phase 2 (serialize) 55→80.
                const ratio = total > 0 ? done / total : 1;
                const pct = phase === 'process'
                    ? 15 + Math.round(ratio * 40)
                    : 55 + Math.round(ratio * 25);
                onProgress?.(
                    pct,
                    phase === 'process'
                        ? `Processing regions ${done}/${total}…`
                        : `Generating navmeshes ${done}/${total}…`,
                );
            },
        });
        console.log(
            `[NVM] engine pass ${pass + 1}: ${engineOut.results.size} navmesh(es) from ${writeTargets.length} target + ` +
            `${ringRegions.length} ring region(s) in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
        );

        const stale: any[] = Array.isArray(engineOut.staleNeighbors) ? engineOut.staleNeighbors : [];

        // Targets the engine produced nothing for keep their previous .nvm. If a
        // produced region borders one, it was linked against a layout that will
        // never reach the disk: exclude the failed ones and run again.
        const producedKeys = new Set<string>();
        for (const name of engineOut.results.keys()) {
            const k = nvmNameToRegionKey(name);
            if (k) producedKeys.add(k);
        }
        const failed = writeTargets.map(r => `${r.rx},${r.ry}`).filter(k => !producedKeys.has(k));
        // An excluded region whose on-disk edges point at the old cells of a
        // region we rewrite cannot be fixed by rewriting it: that region keeps
        // its old .nvm too.
        const pinned = stale.filter(s => excluded.has(s.key)).flatMap(s => s.towards || []);
        if (failed.length > 0 || pinned.length > 0) {
            if (failed.length > 0) {
                for (const e of Array.isArray(engineOut.errors) ? engineOut.errors : []) excludedEngineErrors.add(e);
            }
            const failedTouchProduced = failed.some(k => neighbourKeys(k).some(n => producedKeys.has(n)));
            excludeTargets(failed, 'engine');
            const newlyPinned = excludeTargets(pinned, 'neighbour');
            // Otherwise the failed regions border nothing we write: the run stands.
            if (failedTouchProduced || newlyPinned > 0) continue;
        }

        if (stale.length === 0) break;

        const hasMesh = new Map(ringRegions.map(r => [`${r.rx},${r.ry}`, r.hasMesh]));
        const fixable = stale.filter(s => hasMesh.get(s.key) && !excluded.has(s.key));
        const unfixable = stale.filter(s => !hasMesh.get(s.key) && !excluded.has(s.key));
        if (unfixable.length > 0 && (fixable.length === 0 || staleRounds >= MAX_STALE_PASSES - 1)) {
            const sample = unfixable.slice(0, 6)
                .map(s => `nv_${((s.ry << 8) | s.rx).toString(16).padStart(4, '0')}`).join(' ');
            localErrors.push(
                `${unfixable.length} neighbouring navmesh(es) still link to the regenerated regions with old cell ` +
                `indices and have no .m to rebuild them from (${sample}) — delete those .nvm files or disable ` +
                `the regions in mapinfo.mfo, otherwise the game server walks into the wrong cells there.`,
            );
        }
        if (fixable.length === 0) break;
        if (staleRounds >= MAX_STALE_PASSES - 1) {
            localErrors.push(
                `${fixable.length} neighbouring navmesh(es) are still out of sync after ${MAX_STALE_PASSES} passes ` +
                `(e.g. ${fixable.slice(0, 6).map(s => s.key).join(' ')}) — run a full NVM regeneration.`,
            );
            break;
        }
        console.log(`[NVM] ${fixable.length} on-disk neighbour(s) out of sync, regenerating them too:`,
            fixable.map(s => s.key).join(' '));
        staleRounds += 1;
        for (const s of fixable) {
            if (seenTargets.has(s.key)) continue;
            seenTargets.add(s.key);
            writeTargets.push({ rx: s.rx, ry: s.ry });
            writeTargetKeys.add(regionKey(s.rx, s.ry));
        }
    }

    if (missingCollisionIDs.length > 0) {
        const sample = missingCollisionIDs.slice(0, 8).join(', ');
        const more = missingCollisionIDs.length > 8 ? ` (+${missingCollisionIDs.length - 8} more)` : '';
        localErrors.push(
            `${missingCollisionIDs.length} object(s) could not be read and have NO collision in these ` +
            `navmeshes (objID ${sample}${more}) — save again to retry.`,
        );
        console.warn(`[NVM] Objects missing collision geometry:`, missingCollisionIDs);
    }

    if (!engineOut || writeTargets.length === 0) {
        const errMsg = [...excludedEngineErrors, ...localErrors][0] || 'every region failed';
        throw new Error(`NVM generation produced no output: ${errMsg}`);
    }
    const { results, errors: runErrors, brokenLinks, bridgeWarnings } = engineOut;

    const engineErrors: string[] = Array.isArray(runErrors) ? [...runErrors] : [];

    // Surface broken cross-region bridge links: a sample into the save report,
    // the full list to the console.
    const broken: any[] = Array.isArray(brokenLinks) ? brokenLinks : [];
    if (broken.length > 0) {
        const byReason: Record<string, number> = {};
        for (const b of broken) byReason[b.reason] = (byReason[b.reason] || 0) + 1;
        const reasonStr = Object.entries(byReason).map(([r, n]) => `${r}=${n}`).join(', ');
        const sample = broken.slice(0, 5)
            .map((b) => `${b.from}→${b.to} cell ${b.cell0}/${b.cell1} (${b.reason})`)
            .join('; ');
        engineErrors.push(`Bridge-link warnings: ${broken.length} (${reasonStr}). e.g. ${sample}`);
        console.warn(`[NVM] ${broken.length} broken bridge link(s): ${reasonStr}`);
        for (const b of broken) {
            console.warn(
                `[NVM]   ${b.from}→${b.to} cell ${b.cell0}/${b.cell1} ${b.reason}` +
                (b.neighborOpenCount !== undefined ? ` (neighborOpenCount=${b.neighborOpenCount})` : ''),
            );
        }
    }

    const warnings: BridgeWarning[] = Array.isArray(bridgeWarnings) ? bridgeWarnings : [];
    if (warnings.length > 0) {
        const byReason: Record<string, number> = {};
        for (const w of warnings) byReason[w.reason] = (byReason[w.reason] || 0) + 1;
        console.warn(
            `[NVM] ${warnings.length} disconnected bridge(s): ` +
            Object.entries(byReason).map(([r, n]) => `${r}=${n}`).join(', '),
        );
    }

    // Regions that keep their previous .nvm (see `excluded` above).
    if (excluded.size > 0) {
        const byReason = (reason: string) => [...excluded].filter(([, r]) => r === reason).map(([k]) => k);
        const o2 = byReason('o2');
        if (o2.length > 0) {
            localErrors.push(
                `${o2.length} navmesh(es) not regenerated because a nearby .o2 is unreadable ` +
                `(${unreadableO2.slice(0, 4).join(' ')}) — their previous .nvm is kept; save again to retry.`,
            );
        }
        engineErrors.push(...[...excludedEngineErrors].filter(e => !engineErrors.includes(e)));
        const pinned = byReason('neighbour');
        if (pinned.length > 0) {
            localErrors.push(
                `${pinned.length} navmesh(es) kept as they are (${pinned.slice(0, 6).join(' ')}): a neighbouring ` +
                `region failed and its current .nvm still links to their old cell layout. Fix the failing ` +
                `region and save again.`,
            );
        }
    }

    if (results.size === 0) {
        const errMsg = localErrors[0] || engineErrors[0] || 'engine returned 0 NVMs';
        throw new Error(`NVM generation produced no output: ${errMsg}`);
    }

    // 7. Write the results to disk (+ SR_GameServer mirror).
    onProgress?.(82, `Writing ${results.size} NVMs…`);
    const navmeshDir = joinPath(dataDirPath, 'navmesh');
    await ensureDir(navmeshDir);

    // The SR_GameServer copy is a MIRROR — nice to have, never a reason to lose
    // the run. This used to be a bare `await ensureDir(...)`: a project without
    // a writable SR_GameServer tree threw here, i.e. AFTER a multi-minute run,
    // and not a single .nvm reached Data/navmesh even though that is the real
    // destination. It also fabricated the whole GS tree in client-only projects,
    // so only mirror when it's really there.
    const writeErrors: string[] = [];
    let srNavmeshDir: string | null = null;
    // 'absent' is the case that used to be silent: the game server computes
    // movement on ITS navmesh, so if it never gets the new files players walk
    // straight through every object placed since. The caller must say so.
    let gameServerMirror: 'written' | 'absent' | 'failed' = 'absent';
    if (rootDirPath) {
        const srRoot = joinPath(rootDirPath, 'SR_GameServer');
        try {
            if (await dirExistsForWrite(srRoot)) {
                const dir = joinPath(srRoot, 'Data', 'navmesh');
                await ensureDir(dir);
                srNavmeshDir = dir;
                gameServerMirror = 'written';
            }
        } catch (err: any) {
            gameServerMirror = 'failed';
            writeErrors.push(
                `SR_GameServer/Data/navmesh is not writable (${err?.message || err}) — ` +
                `NVMs were written to Data/navmesh only; copy them over manually.`,
            );
        }
    }

    // Region keys ("rx,ry") whose .nvm actually landed on disk. Derived from the
    // filenames we really wrote, not from what we asked for — the old code
    // assumed every write target succeeded, which is precisely the assumption
    // that hid the failures.
    const writtenKeys: string[] = [];
    let written = 0;
    let mirrorFailures = 0;
    let doneCount = 0;
    const total = results.size;

    for (const [name, buffer] of results) {
        try {
            await writeBinary(joinPath(navmeshDir, name), buffer);
            written += 1;
            const key = nvmNameToRegionKey(name);
            if (key) writtenKeys.push(key);
        } catch (err: any) {
            writeErrors.push(`Failed to write ${name}: ${err.message}`);
        }
        if (srNavmeshDir) {
            try {
                await writeBinary(joinPath(srNavmeshDir, name), buffer);
            } catch (err: any) {
                mirrorFailures += 1;
                if (mirrorFailures <= 3) {
                    writeErrors.push(`Failed to mirror ${name} into SR_GameServer: ${err.message}`);
                }
            }
        }
        doneCount += 1;
        if (doneCount % 16 === 0 || doneCount === total) {
            onProgress?.(82 + Math.round((doneCount / total) * 17), `Wrote ${doneCount}/${total} NVMs`);
            // Yield so the progress bar actually paints between batches.
            await new Promise((r) => setTimeout(r, 0));
        }
    }

    onProgress?.(100, 'Done');

    // Anything we asked for and did NOT get back is a silent loss unless we name
    // it here — the caller has no other way to tell 300/300 from 240/300, and
    // neither did the user.
    const writtenSet = new Set(writtenKeys);
    const missingKeys = [...writeTargets.map(r => `${r.rx},${r.ry}`), ...excluded.keys()]
        .filter(k => !writtenSet.has(k));
    if (missingKeys.length > 0) {
        const preview = missingKeys.slice(0, 8).join(' ');
        const more = missingKeys.length > 8 ? ` (+${missingKeys.length - 8} more)` : '';
        writeErrors.push(`${missingKeys.length} region(s) got no .nvm: ${preview}${more}`);
    }
    if (mirrorFailures > 0) {
        gameServerMirror = 'failed';
        writeErrors.push(
            `${mirrorFailures} .nvm file(s) were not mirrored into SR_GameServer/Data/navmesh ` +
            `— the game server will load stale navmeshes for those regions`,
        );
    }

    return {
        written,
        requested: writeTargets.length + excluded.size,
        errors: [...localErrors, ...engineErrors, ...writeErrors],
        writtenKeys,
        missingKeys,
        skippedNoMesh,
        bridgeWarnings: warnings,
        missingCollisionIDs,
        gameServerMirror,
    };
}
