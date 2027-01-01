import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

// The Tauri CLI sets this for both `tauri dev` and `tauri build`.
const isTauri = Boolean(process.env.TAURI_ENV_PLATFORM);

/**
 * Modules replaced by a native equivalent when the Tauri CLI drives the build.
 *
 * A plain alias would not do: `fs` is imported both as
 * '@/shared/game/engine/fs' (22 call sites) and as './fs' (6 more, from inside
 * the engine folder). Resolving first and matching on the resolved id catches
 * every form without touching a single import statement.
 */
const TAURI_SWAPS = [
    {
        // The webviews implement no File System Access API at all.
        match: /(?:^|\/)fs(?:\.ts)?$/,
        web: path.resolve(root, 'src/shared/game/engine/fs.ts'),
        native: path.resolve(root, 'src/shims/fs-tauri.ts'),
    },
    {
        // window.open has no target in a webview; links need the opener plugin.
        match: /(?:^|\/)open-external(?:\.ts)?$/,
        web: path.resolve(root, 'src/shared/platform/open-external.ts'),
        native: path.resolve(root, 'src/shims/open-external-tauri.ts'),
    },
    {
        // Only an installed build can replace itself.
        match: /(?:^|\/)updates(?:\.ts)?$/,
        web: path.resolve(root, 'src/shared/platform/updates.ts'),
        native: path.resolve(root, 'src/shims/updates-tauri.ts'),
    },
];

function tauriModuleSwap() {
    return {
        name: 'ethereal:tauri-module-swap',
        enforce: 'pre' as const,
        async resolveId(source: string, importer: string | undefined, options: Record<string, unknown>) {
            const candidates = TAURI_SWAPS.filter((swap) => swap.match.test(source));
            if (candidates.length === 0) return null;
            const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
            if (!resolved) return null;
            const id = path.resolve(resolved.id);
            return candidates.find((swap) => swap.web === id)?.native ?? null;
        },
    };
}

export default defineConfig({
    plugins: [react(), ...(isTauri ? [tauriModuleSwap()] : [])],
    resolve: {
        alias: [
            // The editor sources were extracted from a Next.js app. Rather than
            // rewrite every call site, `next/navigation` resolves to a tiny
            // router-less shim (see src/shims/next-navigation.tsx).
            { find: 'next/navigation', replacement: path.resolve(root, 'src/shims/next-navigation.tsx') },
            { find: '@', replacement: path.resolve(root, 'src') },
        ],
    },
    server: {
        port: 3000,
        // Tauri points its window at this URL; failing loudly beats silently
        // serving the app on some other port the window will never load.
        strictPort: isTauri,
        headers: {
            // The File System Access API needs a secure context; localhost counts.
            // COOP/COEP are NOT set on purpose — cross-origin isolation would
            // break the Google Fonts stylesheet and is not needed here.
        },
    },
    build: {
        target: isTauri ? 'es2022' : 'es2022',
        // three.js + the parsers make for a large single chunk; the editor is
        // one page, so code-splitting buys nothing. Silence the size warning.
        chunkSizeWarningLimit: 8000,
    },
});
