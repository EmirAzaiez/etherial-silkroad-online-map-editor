export type UpdateInfo = {
    version: string;
    notes?: string;
    /** Download, install, then relaunch. Resolves only if the install fails. */
    install: () => Promise<void>;
};

/**
 * Look for a newer published build.
 *
 * The web app is served, not installed, so there is nothing to self-update:
 * this returns null. Tauri builds swap it for src/shims/updates-tauri.ts (see
 * vite.config.ts), which talks to the updater plugin.
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
    return null;
}
