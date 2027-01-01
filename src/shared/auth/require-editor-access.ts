/**
 * Client-side guard rail for the local compute paths.
 *
 * Everything the editor produces (.m/.o2/.t/.nvm/.bsr/.bmt/.dof/.efp, Composer
 * output) is computed in the browser. The ONLY thing the server still arbitrates
 * is *time*: the heartbeat bills minutes and flips the account to blocked when
 * the weekly quota runs out. This helper is that check, at the entry of every
 * heavy action — one round-trip, no payload.
 *
 * Deliberately bypassable: a patched front-end can skip the call and keep
 * working offline. That trade is accepted — the abuse signal lives in the
 * heartbeat cadence log (see AdminActivityPanel), not in withholding the code.
 */
import { verifyAccess } from '@/shared/auth/verify-access';

export async function assertEditorAccess(action = 'This action'): Promise<void> {
    const res = await verifyAccess();
    if (!res.ok) {
        throw new Error(`${action} is unavailable: ${res.reason || 'access denied'}`);
    }
}
