import { openUrl } from '@tauri-apps/plugin-opener';

/** Native counterpart of src/shared/platform/open-external.ts. */
export function openExternal(url: string): void {
    void openUrl(url);
}
