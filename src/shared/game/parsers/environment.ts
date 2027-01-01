// @ts-nocheck
/**
 * Parser for JMXVENVI1003 (environment.ifo)
 * Defines color grading / lighting profiles over the course of the day.
 */

const ENV_SIGNATURE = 'JMXVENVI1003';

export function parseEnvironment(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('ascii');
    let offset = 0;

    function readFloat() {
        const v = view.getFloat32(offset, true);
        offset += 4;
        return v;
    }
    function readUint32() {
        const v = view.getUint32(offset, true);
        offset += 4;
        return v;
    }
    function readUint16() {
        const v = view.getUint16(offset, true);
        offset += 2;
        return v;
    }
    function readInt16() {
        const v = view.getInt16(offset, true);
        offset += 2;
        return v;
    }
    function readInt32() {
        const v = view.getInt32(offset, true);
        offset += 4;
        return v;
    }
    function readString() {
        const len = readUint32();
        if (len === 0) return '';
        const bytes = new Uint8Array(arrayBuffer, offset, len);
        offset += len;
        return decoder.decode(bytes);
    }
    function readColorGraph() {
        const keyCount = readInt32();
        const keys = [];
        for (let i = 0; i < keyCount; i++) {
            const r = readFloat();
            const g = readFloat();
            const b = readFloat();
            const time = readFloat();
            keys.push({ r, g, b, time });
        }
        return keys;
    }
    function readFloatGraph() {
        const keyCount = readInt32();
        const keys = [];
        for (let i = 0; i < keyCount; i++) {
            const value = readFloat();
            const time = readFloat();
            keys.push({ value, time });
        }
        return keys;
    }
    function readEnvironmentNode() {
        const childCount = readUint32();
        const name = readString();
        const profileId = readInt16();
        const short0 = readInt16();
        const int0 = readInt32();
        const int1 = readInt32();
        const children = [];
        for (let i = 0; i < childCount; i++) {
            children.push(readEnvironmentNode());
        }
        return { name, profileId, short0, int0, int1, children };
    }

    // Verify signature
    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (signature !== ENV_SIGNATURE) {
        throw new Error(`Invalid environment signature: "${signature}"`);
    }
    offset = 12;

    const profileCount = readUint16();
    const environmentSetName = readString();

    const profiles = new Map();
    for (let i = 0; i < profileCount; i++) {
        const id = readUint16();
        const name = readString();
        const dayBGM = readString();
        const nightBGM = readString();

        const sunColor = readColorGraph();
        const skyTopColor = readColorGraph();
        const diffuseColor = readColorGraph();
        const objectAmbientColor = readColorGraph();
        const graph4 = readColorGraph();
        const terrainAmbientColor = readColorGraph();
        const terrainShadowColor = readColorGraph();
        const fogNearPlane = readFloatGraph();
        const fogFarPlane = readFloatGraph();
        const fogColor = readColorGraph();
        const graph10 = readFloatGraph();
        const graph11 = readFloatGraph();
        const graph12 = readFloatGraph();
        const skyBottomColor = readColorGraph();
        const waterColor = readColorGraph();
        const graph15 = readFloatGraph();

        profiles.set(id, {
            id,
            name,
            dayBGM,
            nightBGM,
            sunColor,
            skyTopColor,
            diffuseColor,
            objectAmbientColor,
            graph4,
            terrainAmbientColor,
            terrainShadowColor,
            fogNearPlane,
            fogFarPlane,
            fogColor,
            graph10,
            graph11,
            graph12,
            skyBottomColor,
            waterColor,
            graph15,
        });
    }

    const environmentTree = readEnvironmentNode();

    console.log(`[Env] Loaded ${profiles.size} environment profiles (set: "${environmentSetName}")`);

    return { profiles, environmentTree, environmentSetName };
}

// ─── Graph Sampling ───

/**
 * Sample a ColorGraph at a given time. Returns {r, g, b}.
 * Linearly interpolates between adjacent keyframes.
 */
export function sampleColorGraph(graph, time) {
    if (!graph || graph.length === 0) return { r: 0.5, g: 0.5, b: 0.5 };
    if (graph.length === 1) return { r: graph[0].r, g: graph[0].g, b: graph[0].b };

    // Clamp to range
    if (time <= graph[0].time) return { r: graph[0].r, g: graph[0].g, b: graph[0].b };
    if (time >= graph[graph.length - 1].time) {
        const last = graph[graph.length - 1];
        return { r: last.r, g: last.g, b: last.b };
    }

    // Find the two surrounding keyframes
    for (let i = 0; i < graph.length - 1; i++) {
        const a = graph[i];
        const b = graph[i + 1];
        if (time >= a.time && time <= b.time) {
            const range = b.time - a.time;
            const t = range > 0 ? (time - a.time) / range : 0;
            return {
                r: a.r + (b.r - a.r) * t,
                g: a.g + (b.g - a.g) * t,
                b: a.b + (b.b - a.b) * t,
            };
        }
    }

    const last = graph[graph.length - 1];
    return { r: last.r, g: last.g, b: last.b };
}

/**
 * Sample a FloatGraph at a given time. Returns a number.
 * Linearly interpolates between adjacent keyframes.
 */
export function sampleFloatGraph(graph, time) {
    if (!graph || graph.length === 0) return 0;
    if (graph.length === 1) return graph[0].value;

    if (time <= graph[0].time) return graph[0].value;
    if (time >= graph[graph.length - 1].time) return graph[graph.length - 1].value;

    for (let i = 0; i < graph.length - 1; i++) {
        const a = graph[i];
        const b = graph[i + 1];
        if (time >= a.time && time <= b.time) {
            const range = b.time - a.time;
            const t = range > 0 ? (time - a.time) / range : 0;
            return a.value + (b.value - a.value) * t;
        }
    }

    return graph[graph.length - 1].value;
}
