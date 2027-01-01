// @ts-nocheck
import { clearOutputHandle, ensureWritePermission, pickOutputDirectory } from '@/shared/game/engine/fs';
import { syncRefRegionSnapshot } from '@/features/editor/map/runtime/map-runtime-refregion-sync';

function formatETA(startTime, current, total) {
    if (current < 2) return '';
    const elapsed = (performance.now() - startTime) / 1000;
    const perStep = elapsed / current;
    const remaining = perStep * (total - current);
    if (remaining < 60) return ` - ~${Math.ceil(remaining)}s left`;
    if (remaining < 3600) return ` - ~${Math.ceil(remaining / 60)}min left`;
    const hours = Math.floor(remaining / 3600);
    const minutes = Math.ceil((remaining % 3600) / 60);
    return ` - ~${hours}h${minutes > 0 ? `${minutes}min` : ''} left`;
}

export function createMapRuntimeSaveMapAction({ loader, loadingOverlay, setStatus, onSaved }) {
    /** True when the save finished but something the user cares about was lost. */
    function saveReportHasProblems(report) {
        if (!report) return false;
        return (
            (report.nvm.requested > 0 && report.nvm.written < report.nvm.requested) ||
            (report.nvm.mfoSkipped || []).length > 0 ||
            report.files.failures.length > 0 ||
            report.nvm.errors.length > 0 ||
            (report.nvm.missingCollisionIDs || []).length > 0 ||
            report.nvm.gameServerMirror === 'absent' ||
            report.nvm.gameServerMirror === 'failed' ||
            Boolean(report.refRegionSync?.warning)
        );
    }

    /**
     * The two ways a save produces "players walk through objects" without any
     * engine bug: objects whose collision couldn't be read, and a game server
     * that never received the new navmesh (it moves players on ITS copy). Both
     * used to hide in the "N warning(s)" count / the console.
     */
    function walkThroughWarnings(nvm) {
        const out = [];
        const missing = nvm?.missingCollisionIDs || [];
        if (missing.length > 0) {
            const sample = missing.slice(0, 5).join(', ');
            const more = missing.length > 5 ? '…' : '';
            out.push(
                `⚠ ${missing.length} objet(s) sans collision (lecture échouée : ${sample}${more}) — sauvegardez à nouveau`,
            );
        }
        if (nvm?.gameServerMirror === 'absent') {
            out.push(
                '⚠ Pas de dossier SR_GameServer dans le projet — copiez Data/navmesh dans le Data/navmesh de votre serveur, sinon on traverse les objets en jeu',
            );
        } else if (nvm?.gameServerMirror === 'failed') {
            out.push('⚠ Copie vers SR_GameServer/Data/navmesh incomplète — le serveur garde d\'anciens navmesh');
        }
        return out;
    }

    function formatSaveReport(result) {
        const report = result?.report;
        if (!report) return `Saved ${result.total} regions`;

        const parts = [
            `${report.total} region(s)`,
            `${report.files.written}/${report.files.queued} file(s)`,
            `${report.nvm.written}/${report.nvm.requested} NVM`,
            `${report.mirrors.written.length} mirror(s)`,
        ];

        if (report.ghostAudit.checked > 0) {
            let ghostSummary = `${report.ghostAudit.checked} ghost audit clean`;
            if (report.ghostAudit.repairedEntries > 0) {
                ghostSummary = `${report.ghostAudit.repairedEntries} ghost object(s) repaired`;
            } else if (report.ghostAudit.issues.length > 0) {
                ghostSummary = `${report.ghostAudit.issues.length} ghost issue(s)`;
            }
            parts.push(ghostSummary);
        }

        // mirrors.failures are excluded: each one already pushed a message into
        // report.warnings, so adding them again double-counts.
        const warningCount =
            report.warnings.length + report.files.failures.length + report.nvm.errors.length;
        if (warningCount > 0) parts.push(`${warningCount} warning(s)`);

        // A count alone is undebuggable — dump the actual messages to the console…
        if (warningCount > 0) {
            console.warn('[Save] Warning details:', {
                warnings: report.warnings,
                fileFailures: report.files.failures,
                nvmErrors: report.nvm.errors,
                mirrorFailures: report.mirrors.failures,
            });
        }
        // …and whenever the NVM step came up short of what it asked for, the
        // reason IS the headline. This used to fire only on a TOTAL failure
        // (written === 0), so a save that generated 240 of 300 navmeshes
        // reported plain success and the user found out in-game — the "my .nvm
        // files don't save, for no reason" reports all came through this gap.
        const nvmShortfall = report.nvm.requested > 0 && report.nvm.written < report.nvm.requested;
        if (nvmShortfall) {
            const detail = report.nvm.errors[0] ? ` — ${report.nvm.errors[0]}` : '';
            parts.push(
                `⚠ NVM incomplete: ${report.nvm.written}/${report.nvm.requested} written${detail}`,
            );
        }

        // Editing a region that mapinfo.mfo marks inactive produces no .nvm at
        // all — by design, but indistinguishable from a bug unless we say it.
        // (Other entries in report.warnings, e.g. an absent object.ifo, are
        // routine and stay in the warning count + console dump.)
        const mfoSkipped = report.nvm.mfoSkipped || [];
        if (mfoSkipped.length > 0) {
            parts.push(
                `⚠ ${mfoSkipped.length} edited region(s) inactive in mapinfo.mfo — no NVM generated`,
            );
        }

        parts.push(...walkThroughWarnings(report.nvm));

        // The edited region rows reach the DB push only through this snapshot
        // update; if it failed, refregion.txt and _RefRegion now disagree.
        if (report.refRegionSync?.warning) parts.push(`⚠ ${report.refRegionSync.warning}`);
        else if (report.refRegionSync?.message) parts.push(report.refRegionSync.message);

        // Disconnected-bridge diagnostics — call out separately so it's noticed.
        const bridges = report.nvm.bridgeWarnings || [];
        if (bridges.length > 0) {
            const islanded = bridges.filter((b) => b.reason === 'islanded').length;
            const oneSided = bridges.length - islanded;
            const segs = [];
            if (islanded > 0) segs.push(`${islanded} isolé(s)`);
            if (oneSided > 0) segs.push(`${oneSided} un seul côté`);
            parts.push(`⚠ ${bridges.length} pont(s) déconnecté(s) [${segs.join(', ')}] — activez la vue navmesh`);
        }

        return `Saved: ${parts.join(' | ')}`;
    }

    async function saveMapAction(options = {}) {
        const forcePickDestination = Boolean(options?.forcePickDestination);
        let usingTemporaryOutput = false;

        try {
            if (forcePickDestination) {
                await pickOutputDirectory();
                usingTemporaryOutput = true;
            }

            // Runs inside the Save click, so the browser will actually show the
            // permission prompt if the folder handle came back read-only from a
            // page reload. Failing here beats serializing the whole map first
            // and discovering every write is denied.
            const perm = await ensureWritePermission();
            if (!perm.ok) throw new Error(perm.reason);

            setStatus('Saving...');
            loadingOverlay.classList.remove('hidden');
            loadingOverlay.textContent = 'Saving...';

            const saveStart = performance.now();
            const result = await loader.saveAll(null, (saved, total, desc) => {
                const eta = formatETA(saveStart, saved + 1, total);
                loadingOverlay.textContent = `${desc}${eta}`;
            });

            // The navmesh overlays still show the pre-save navmesh (and bridge
            // markers). A redraw failure must not report the save as failed.
            try {
                onSaved?.();
            } catch (err) {
                console.warn('[Save] Overlay refresh failed:', err);
            }

            // saveAll rewrote refregion.txt from memory; carry the region rows
            // edited on the map (Set climate, World editor, copies…) into the
            // local _RefRegion snapshot, which is what the DB push ships.
            if (result?.report?.metadata?.refregion === 'written') {
                loadingOverlay.textContent = 'Updating the _RefRegion snapshot...';
                const sync = await syncRefRegionSnapshot(loader);
                if (sync) {
                    result.report.refRegionSync = sync;
                    if (sync.warning) result.report.warnings.push(sync.warning);
                }
            }

            const summary = formatSaveReport(result);
            setStatus(summary);
            loadingOverlay.textContent = summary;
            // 1.5s is not enough time to read a warning — hold it when the save
            // came up short so the message isn't gone before it's noticed.
            const holdMs = saveReportHasProblems(result?.report) ? 8000 : 1500;
            setTimeout(() => loadingOverlay.classList.add('hidden'), holdMs);
        } catch (error) {
            if (error?.name === 'AbortError') {
                loadingOverlay.classList.add('hidden');
                return;
            }
            console.error('Save failed:', error);
            setStatus(`Save error: ${error.message}`);
            loadingOverlay.textContent = `Save error: ${error.message}`;
            setTimeout(() => loadingOverlay.classList.add('hidden'), 3000);
        } finally {
            if (usingTemporaryOutput) {
                clearOutputHandle();
            }
        }
    }

    async function saveMapAsAction() {
        return saveMapAction({ forcePickDestination: true });
    }

    async function regenerateAllNVMs() {
        try {
            const perm = await ensureWritePermission();
            if (!perm.ok) throw new Error(perm.reason);

            setStatus('Regenerating all NVMs...');
            loadingOverlay.classList.remove('hidden');
            loadingOverlay.textContent = 'Regenerating all NVMs...';

            const startTime = performance.now();
            const result = await loader.regenerateAllNVMs((pct, total, desc) => {
                const eta = formatETA(startTime, pct, total);
                loadingOverlay.textContent = `${desc}${eta}`;
            });

            // Same gap the save path had: a partial regen used to read as a
            // clean success. Say when regions came back empty and why.
            const requested = result.requested ?? result.total;
            let summary = `Regenerated ${result.written}/${requested} NVM files`;
            if (result.written < requested) {
                const detail = result.errors?.[0] ? ` — ${result.errors[0]}` : '';
                summary = `⚠ NVM incomplete: ${result.written}/${requested} written${detail}`;
            }
            const walkThrough = walkThroughWarnings(result);
            if (walkThrough.length > 0) summary += ` | ${walkThrough.join(' | ')}`;
            if (result.errors?.length) {
                console.warn('[RegenNVM] Errors:', result.errors);
            }
            setStatus(summary);
            loadingOverlay.textContent = summary;
            setTimeout(
                () => loadingOverlay.classList.add('hidden'),
                result.written < requested || walkThrough.length > 0 ? 8000 : 2000,
            );
        } catch (error) {
            console.error('NVM regeneration failed:', error);
            setStatus(`NVM error: ${error.message}`);
            loadingOverlay.textContent = `NVM error: ${error.message}`;
            setTimeout(() => loadingOverlay.classList.add('hidden'), 3000);
        }
    }

    return { saveMapAction, saveMapAsAction, regenerateAllNVMs };
}
