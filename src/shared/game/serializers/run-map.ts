// @ts-nocheck
/**
 * run-map.ts — the map serialization compute step, in the browser.
 *
 * Turns the editor's staged region state into .m / .o2 / .t bytes. This used to
 * run on the server (uploaded staging blobs → base64 back); it now runs on the
 * live in-memory buffers, so nothing is copied, encoded or shipped.
 *
 * Yields to the event loop after every progress report — a full save touches
 * hundreds of regions and each serializeMesh is a long synchronous burst, so
 * without the yield the tab freezes and the progress bar never paints.
 */
import { serializeMesh } from '@/shared/game/parsers/serialize-mesh';
import { serializeO2 } from '@/shared/game/parsers/o2-serialize';
import { serializeT } from '@/shared/game/parsers/lightmap-serialize';
import { decodeMeshStaging } from '@/shared/game/serializers/mesh-staging';
import { rebuildO2Map } from '@/shared/game/serializers/o2-manifest';

const yieldToBrowser = () => new Promise((r) => setTimeout(r, 0));

function toArrayBuffer(buf) {
    if (buf instanceof ArrayBuffer) return buf;
    if (ArrayBuffer.isView(buf)) return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    throw new Error('serializer returned neither an ArrayBuffer nor a view');
}

function asArrayBuffer(blob) {
    if (blob instanceof ArrayBuffer) return blob;
    if (ArrayBuffer.isView(blob)) return blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength);
    throw new Error('staging blob is neither an ArrayBuffer nor a view');
}

/**
 * @param {object} session — { meshStaging:Map, t96:Map, trgba:Map, o2Pairs:Array }
 * @param {object} targets — { m:string[], o2:string[], t:string[] } region keys "rx,ry"
 * @param {object} [opts]
 * @param {boolean} [opts.crossRegion=true] — when true, serializeO2 receives the
 *        full region map so cross-region refs from dirty neighbors are injected
 *        (saveAll). regenerateAllNVMs passes false to match its legacy no-map
 *        behavior (own mothers + preserved foreignRefs only).
 * @param {(pct:number, msg:string)=>void} [opts.onProgress] — pct within 0..100
 * @returns {Promise<Map<string, {m?:ArrayBuffer, o2?:ArrayBuffer, t?:ArrayBuffer}>>}
 */
export async function runMapSerialize(session, targets, opts = {}) {
    const crossRegion = opts.crossRegion !== false;
    const onProgress = opts.onProgress;
    const { meshStaging, t96, trgba, o2Pairs } = session;

    const mKeys = targets.m || [];
    const tKeys = targets.t || [];
    const o2Keys = targets.o2 || [];
    const totalUnits = mKeys.length + tKeys.length + o2Keys.length;

    const files = new Map();
    const ensure = (key) => {
        let entry = files.get(key);
        if (!entry) files.set(key, (entry = {}));
        return entry;
    };

    let done = 0;
    const report = async (label) => {
        done += 1;
        if (!onProgress) return;
        if (done % 8 !== 0 && done !== totalUnits) return;
        onProgress(Math.round((done / Math.max(1, totalUnits)) * 100), `${label} ${done}/${totalUnits}`);
        await yieldToBrowser();
    };

    // ─── .m terrain ───
    for (const key of mKeys) {
        const blob = meshStaging.get(key);
        if (!blob) throw new Error(`Missing mesh staging for region ${key}`);
        const meshData = decodeMeshStaging(asArrayBuffer(blob));
        ensure(key).m = toArrayBuffer(serializeMesh(meshData));
        await report('Writing terrain');
    }

    // ─── .t lightmap ───
    for (const key of tKeys) {
        const l96 = t96.get(key);
        const rgba = trgba.get(key);
        if (!l96 || !rgba) throw new Error(`Missing lightmap data for region ${key}`);
        ensure(key).t = toArrayBuffer(serializeT(new Uint8Array(l96), new Uint8Array(rgba)));
        await report('Writing lightmaps');
    }

    // ─── .o2 objects (cross-region map injected only when requested) ───
    if (o2Keys.length > 0) {
        const regionMap = rebuildO2Map(o2Pairs);
        const allRegions = crossRegion ? regionMap : null;

        // Report EVERY missing region at once, with the manifest size. A single
        // region name told us nothing about whether one entry was lost on the
        // way or the whole manifest was built from an incomplete source.
        const missing = o2Keys.filter((key) => !regionMap.has(key));
        if (missing.length > 0) {
            const preview = missing.slice(0, 8).join(', ');
            const more = missing.length > 8 ? ` (+${missing.length - 8} more)` : '';
            throw new Error(
                `Missing o2 manifest entry for ${missing.length}/${o2Keys.length} target region(s): ` +
                `${preview}${more} — manifest carried ${regionMap.size} region(s). Nothing was written.`,
            );
        }

        for (const key of o2Keys) {
            ensure(key).o2 = toArrayBuffer(serializeO2(regionMap.get(key), allRegions));
            await report('Writing objects');
        }
    }

    return files;
}
