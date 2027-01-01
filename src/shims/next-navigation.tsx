/**
 * Router-less stand-in for `next/navigation`.
 *
 * The editor sources come from a Next.js app where four modules reach for the
 * app router. This build is a single-page app: there is exactly one route, the
 * map editor, so there is nothing to navigate to.
 *
 * `vite.config.ts` and `tsconfig.json` alias `next/navigation` here, which keeps
 * the call sites byte-identical to upstream and makes future syncs a plain copy.
 *
 * If you ever add real routing, swap this file for a react-router adapter that
 * exposes the same two hooks — no other file needs to change.
 */

/** The single route this build serves. Call sites compare against it. */
export const STANDALONE_PATHNAME = '/editor/map';

export type Router = {
    push: (href: string) => void;
    replace: (href: string) => void;
    back: () => void;
    forward: () => void;
    refresh: () => void;
    prefetch: (href: string) => void;
};

const router: Router = {
    push(href) {
        console.warn(`[standalone] ignored navigation to "${href}" — this build only serves the map editor.`);
    },
    replace(href) {
        console.warn(`[standalone] ignored navigation to "${href}" — this build only serves the map editor.`);
    },
    back() {},
    forward() {},
    refresh() {},
    prefetch() {},
};

export function useRouter(): Router {
    return router;
}

export function usePathname(): string {
    return STANDALONE_PATHNAME;
}

export function useSearchParams(): URLSearchParams {
    return new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
}

export function redirect(href: string): never {
    throw new Error(`[standalone] redirect("${href}") is not supported in the single-page build.`);
}
