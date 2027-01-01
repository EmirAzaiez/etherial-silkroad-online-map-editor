import { check } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import type { UpdateInfo } from '@/shared/platform/updates';

export type { UpdateInfo };

/**
 * Native counterpart of src/shared/platform/updates.ts.
 *
 * `check()` fetches the signed manifest named by plugins.updater.endpoints and
 * verifies it against the bundled public key, so a tampered manifest is
 * rejected before anything is downloaded.
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
    let update;
    try {
        update = await check();
    } catch {
        // Offline, or the release has no manifest yet. Never block startup.
        return null;
    }
    if (!update) return null;

    return {
        version: update.version,
        notes: update.body || undefined,
        install: async () => {
            await update.downloadAndInstall();
            await relaunch();
        },
    };
}
