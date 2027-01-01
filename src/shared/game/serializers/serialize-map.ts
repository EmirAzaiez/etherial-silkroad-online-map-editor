// @ts-nocheck
/**
 * serialize-map.ts — map serialization, run locally.
 *
 * This used to open a server session, upload every mesh-staging blob, lightmap
 * and o2-manifest fragment in byte-bounded chunks, call /run, then decode base64
 * back into ArrayBuffers. All of that existed to keep the .m/.o2/.t writers out
 * of the browser bundle. They are back in it, so the whole transport is gone:
 * the buffers the caller already holds go straight into runMapSerialize().
 *
 * What that removes, besides the wait: the body-size cap that silently truncated
 * oversized uploads, the chunking that existed to dodge it, and every failure
 * mode where a save died after minutes of transfer.
 *
 * The one server round-trip left is the access check — the time quota is still
 * arbitrated by the heartbeat.
 */
import { assertEditorAccess } from '@/shared/auth/require-editor-access';
import { runMapSerialize } from '@/shared/game/serializers/run-map';

/**
 * @param {object} opts
 * @param {Map<string, ArrayBuffer>} opts.mesh        staging blobs by key "rx,ry"
 * @param {Map<string, {l96:Uint8Array, rgba:Uint8Array}>} opts.lightmaps  by key
 * @param {Array} opts.o2Manifest   full buildO2Manifest() array (all regions)
 * @param {string[]} opts.o2Targets keys to serialize as .o2
 * @param {(pct:number, msg:string)=>void} [opts.onProgress]  pct in 0..100
 * @returns {Promise<Map<string, {m?:ArrayBuffer, o2?:ArrayBuffer, t?:ArrayBuffer}>>}
 */
export async function serializeRegions(opts) {
    const { mesh, lightmaps, o2Manifest, o2Targets, onProgress } = opts;
    const crossRegion = opts.crossRegion !== false;
    const meshKeys = mesh ? [...mesh.keys()] : [];
    const lmKeys = lightmaps ? [...lightmaps.keys()] : [];
    const o2Keys = o2Targets || [];

    if (meshKeys.length === 0 && lmKeys.length === 0 && o2Keys.length === 0) {
        return new Map(); // nothing changed → nothing to write
    }

    // Pre-flight: every .o2 target must have a manifest entry. runMapSerialize
    // reports this too, but catching it here names the regions before a single
    // byte is written, so a broken manifest can never half-save a map.
    if (o2Keys.length > 0) {
        const manifestKeys = new Set((o2Manifest || []).map(([key]) => key));
        const missing = o2Keys.filter((key) => !manifestKeys.has(key));
        if (missing.length > 0) {
            const preview = missing.slice(0, 5).join(', ');
            const more = missing.length > 5 ? ` (+${missing.length - 5} more)` : '';
            throw new Error(
                `Object data for ${missing.length} region(s) is missing from the save manifest: ` +
                `${preview}${more}. Reload the map and save again — nothing was written.`,
            );
        }
    }

    await assertEditorAccess('Saving the map');

    onProgress?.(0, 'Serializing regions…');

    // Split the lightmap pairs into the two maps runMapSerialize expects.
    const t96 = new Map();
    const trgba = new Map();
    for (const key of lmKeys) {
        const { l96, rgba } = lightmaps.get(key);
        t96.set(key, l96);
        trgba.set(key, rgba);
    }

    return runMapSerialize(
        { meshStaging: mesh || new Map(), t96, trgba, o2Pairs: o2Manifest || [] },
        { m: meshKeys, t: lmKeys, o2: o2Keys },
        { crossRegion, onProgress },
    );
}
