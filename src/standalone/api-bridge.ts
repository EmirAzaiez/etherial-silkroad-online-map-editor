/**
 * Standalone stand-in for the server the editor was extracted from.
 *
 * Everything the map editor *produces* — .m / .o2 / .t / .nvm / .bsr / .bmt /
 * .dof / .efp and navmesh regeneration — is computed in the browser
 * from the client folder you pick with the File System Access API. None of it
 * needs a server.
 *
 * A handful of side features do talk to one, because upstream they read a live
 * Silkroad database through a SQL bridge:
 *
 *   /api/spawns/*     spawn nests + tactics      (needs the game DB)
 *   /api/teleports/*  teleport buildings + links (needs the game DB)
 *   /api/database/*   ref-table snapshots & sync (needs the game DB)
 *   /api/ref/:table   ref-table paging           (needs the game DB)
 *   /api/editor-session/heartbeat  quota billing (commercial build only)
 *
 * With no backend every /api/* route answers 501 and the tools that use them
 * report the reason in their status line instead of throwing an opaque network
 * error. The terrain, object, navmesh, water, shadow, env and region tools are
 * unaffected.
 *
 * Point VITE_API_BASE_URL at a compatible backend to enable them.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

/**
 * True when VITE_API_BASE_URL points at a backend. Without one every /api/*
 * call answers 501, so code that would otherwise gate a file write on a
 * database step checks this and skips the database step instead.
 */
export const hasApiBackend = API_BASE !== '';

const UNAVAILABLE_MESSAGE =
    'This feature reads the Silkroad game database through a SQL bridge, which the standalone ' +
    'build does not ship. Set VITE_API_BASE_URL to a compatible backend to enable it.';

function pathnameOf(input: RequestInfo | URL): string | null {
    try {
        const href =
            typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
        return new URL(href, window.location.origin).pathname;
    } catch {
        return null;
    }
}

let installed = false;

export function installStandaloneApiBridge(): void {
    if (installed || typeof window === 'undefined') return;
    installed = true;

    const nativeFetch = window.fetch.bind(window);

    window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
        const pathname = pathnameOf(input);

        if (!pathname || !pathname.startsWith('/api/')) return nativeFetch(input, init);

        if (API_BASE) {
            const url = new URL(
                typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url,
                window.location.origin,
            );
            return nativeFetch(API_BASE + url.pathname + url.search, {
                ...init,
                credentials: 'include',
            });
        }

        console.warn(`[standalone] ${pathname} is not available: ${UNAVAILABLE_MESSAGE}`);
        return Promise.resolve(
            new Response(JSON.stringify({ error: UNAVAILABLE_MESSAGE }), {
                status: 501,
                headers: { 'content-type': 'application/json' },
            }),
        );
    }) as typeof window.fetch;
}
