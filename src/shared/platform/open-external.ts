/**
 * Open a URL outside the app.
 *
 * Tauri builds swap this module for src/shims/open-external-tauri.ts (see
 * vite.config.ts). The swap is not cosmetic: the webview has nowhere to put a
 * popup, so window.open does nothing there and the link dies silently.
 */
export function openExternal(url: string): void {
    window.open(url, '_blank', 'noopener,noreferrer');
}
