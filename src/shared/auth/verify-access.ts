/**
 * Access check — a no-op in the standalone build.
 *
 * Upstream this called a heartbeat endpoint that billed editor time against a
 * weekly quota and enforced a single-device lock. There is no account, no quota
 * and no lock here: the editor is yours and runs entirely on your machine.
 *
 * The call sites are left in place (`assertEditorAccess` in the serializers and
 * the object tools) so this file stays the single switch if you ever put the
 * editor behind your own gate.
 */
export async function verifyAccess(): Promise<{ ok: boolean; reason?: string }> {
    return { ok: true };
}
