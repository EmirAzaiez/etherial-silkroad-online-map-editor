// @ts-nocheck
/**
 * Parser for JMXVEFF 0010-0013 (.efp effect/particle files)
 *
 * Based on JellyBitz/JMX-File-Editor reference implementation.
 * Hierarchical tree of EFStoredObjects with controllers,
 * emitters, renderers, blend graphs, and child objects.
 */

import { ByteStringDecoder } from '@/shared/game/parsers/byte-string';

export function parseEFP(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    // Byte-exact (see byte-string.ts): TextDecoder('ascii') is windows-1252,
    // which maps 0x80–0x9F to chars like '€' (U+20AC); the writer's
    // `charCodeAt & 0xff` then saved 0xAC instead of 0x80 and corrupted every
    // EUC-KR path or name containing those bytes.
    const decoder = new ByteStringDecoder();
    let offset = 0;

    function readUint8() {
        const v = view.getUint8(offset);
        offset += 1;
        return v;
    }
    function readInt32() {
        const v = view.getInt32(offset, true);
        offset += 4;
        return v;
    }
    function readUint32() {
        const v = view.getUint32(offset, true);
        offset += 4;
        return v;
    }
    function readFloat() {
        const v = view.getFloat32(offset, true);
        offset += 4;
        return v;
    }
    function readBool() {
        return readUint8() !== 0;
    }
    function skip(n) {
        offset += n;
    }

    function readString() {
        const len = readInt32();
        if (len <= 0 || len > 8192) return '';
        const str = decoder.decode(new Uint8Array(arrayBuffer, offset, len));
        offset += len;
        return str;
    }

    function readVec3() {
        return { x: readFloat(), y: readFloat(), z: readFloat() };
    }
    function readVec4() {
        return { x: readFloat(), y: readFloat(), z: readFloat(), w: readFloat() };
    }
    function readColor32() {
        // BGRA byte order → { r, g, b, a }
        const b = readUint8(),
            g = readUint8(),
            r = readUint8(),
            a = readUint8();
        return { r, g, b, a };
    }
    function readMatrix() {
        const m = new Float32Array(16);
        for (let i = 0; i < 16; i++) m[i] = readFloat();
        return m;
    }

    // ─── EEBlend<T> ───
    function readBlend(readValue) {
        const begin = readFloat();
        const end = readFloat();
        const count = readInt32();
        const keys = [];
        for (let i = 0; i < count; i++) {
            const time = readFloat();
            const value = readValue();
            keys.push({ time, value });
        }
        return { begin, end, keys };
    }

    // ─── EEParameter by command name ───
    function readParameterByCommand(commandName) {
        switch (commandName) {
            case 'StaticEmit':
                return readEFStaticEmit();

            case 'NeverExtinct':
            case 'NormalTimeExtinct':
            case 'NormalTimeLoop':
            case 'NormalTimeLife':
            case 'ProgramUpdate':
            case 'ViewNone':
            case 'ViewBillboard':
            case 'ViewYBillboard':
            case 'ViewVBillboard':
            case 'RenderNone':
            case 'RenderPlate':
            case 'RenderMesh':
            case 'RenderLinkDPipe':
            case 'RenderLinkPipe':
            case 'RenderLinkObj':
                return null;

            case 'Attraction':
                return { value: readFloat() };

            case 'SetPosition':
            case 'SetSpherePos':
            case 'SetVelocity':
            case 'Force':
                return { vector: readVec3() };

            case 'SetRotationMat':
            case 'SetRVelocityMat':
                return { matrix: readMatrix() };

            case 'SetRotation':
            case 'SetRVelocity':
                return { euler: readVec3(), matrix: readMatrix() };

            case 'SetRotationAxis':
            case 'SetRVelocityAxis':
            case 'SetShapeRot':
            case 'SetShapeRotVel':
                return { axis: readVec4(), matrix: readMatrix() };

            case 'SetConePos':
            case 'SetConeVel':
            case 'ConeForce':
                return { left: readVec3(), right: readVec3() };

            case 'TextureSlide': {
                const left = readVec3();
                const count = readInt32();
                const values = [];
                for (let i = 0; i < count; i++) values.push(readVec4());
                return { left, values };
            }

            case 'SetGraphScale': {
                const count = readInt32();
                const scales = [];
                for (let i = 0; i < count; i++) scales.push(readVec3());
                return { scales };
            }

            case 'SetGraphRandomScale':
                return { pointer: readInt32() };

            case 'SetGraphDiffuse': {
                const count = readInt32();
                const colors = [];
                for (let i = 0; i < count; i++) colors.push(readColor32());
                return { colors };
            }

            case 'SetBANRot': {
                const left = readFloat();
                const count = readInt32();
                const matrices = [];
                for (let i = 0; i < count; i++) matrices.push(readMatrix());
                return { left, matrices };
            }

            case 'SetBANPos': {
                const left = readFloat();
                const count = readInt32();
                const vectors = [];
                for (let i = 0; i < count; i++) vectors.push(readVec3());
                return { left, vectors };
            }

            default:
                console.warn(`[EFP] Unknown command: "${commandName}" at offset ${offset}`);
                return null;
        }
    }

    // ─── EEParameter by parameter name (for GlobalData) ───
    function readParameterByName(paramName) {
        switch (paramName) {
            case 'float':
                return { value: readFloat() };
            case 'Vector':
                return { vector: readVec3() };
            case 'Matrix':
                return { matrix: readMatrix() };
            case 'SEFStaticEmit':
                return readEFStaticEmit();
            case 'AxisVector4':
                return { axis: readVec4(), matrix: readMatrix() };
            case 'RotVector':
                return { euler: readVec3(), matrix: readMatrix() };
            case 'AngleVector1':
                return { left: readVec3(), right: readVec3() };
            case 'FrameScale': {
                const count = readInt32();
                const scales = [];
                for (let i = 0; i < count; i++) scales.push(readVec3());
                return { scales };
            }
            case 'BlendScaleGraph':
                return { blend: readBlend(readVec3) };
            case 'BlendScaleGraphPointer':
                return { pointer: readInt32() };
            case 'FrameDiffuse': {
                const count = readInt32();
                const colors = [];
                for (let i = 0; i < count; i++) colors.push(readColor32());
                return { colors };
            }
            case 'BlendDiffuseGraph':
                return { blend: readBlend(readColor32) };
            case 'FrameBANRotation': {
                const left = readFloat();
                const count = readInt32();
                const matrices = [];
                for (let i = 0; i < count; i++) matrices.push(readMatrix());
                return { left, matrices };
            }
            case 'FrameBANPosition': {
                const left = readFloat();
                const count = readInt32();
                const vectors = [];
                for (let i = 0; i < count; i++) vectors.push(readVec3());
                return { left, vectors };
            }
            case 'BSAnimation': {
                const count = readInt32();
                const paths = [];
                for (let i = 0; i < count; i++) paths.push(readString());
                return { paths };
            }
            case 'FrameTextureSlide': {
                const left = readVec3();
                const count = readInt32();
                const values = [];
                for (let i = 0; i < count; i++) values.push(readVec4());
                return { left, values };
            }
            default:
                console.warn(`[EFP] Unknown parameter name: "${paramName}" at offset ${offset}`);
                return null;
        }
    }

    // ─── EFStaticEmit (5 fields!) ───
    function readEFStaticEmit() {
        return {
            min: readUint32(),
            max: readUint32(),
            burstRate: readUint32(),
            minParticles: readUint32(),
            spawnRate: readFloat(),
        };
    }

    // ─── EESourceNode ───
    function readSourceNode() {
        const hasData = readBool();
        if (!hasData) return { hasData: false };
        const commandName = readString();
        const type = readUint8(); // SourceNodeType flags
        const byte1 = readUint8();
        const start = readFloat();
        const end = readFloat();
        const float2 = readFloat();
        const parameter = readParameterByCommand(commandName);
        return { hasData: true, commandName, type, byte1, start, end, float2, parameter };
    }

    // ─── EESourceList ───
    function readSourceList() {
        const count = readInt32();
        const nodes = [];
        for (let i = 0; i < count; i++) nodes.push(readSourceNode());
        return nodes;
    }

    // ─── EEResource ───
    function readResource() {
        const backFaceType = readUint32();
        const srcBlend = readInt32();
        const dstBlend = readInt32();
        const srcTextureArg1 = readInt32();
        const srcTextureArg2 = readInt32();
        const srcTextureOP = readInt32();
        const dstTextureArg1 = readInt32();
        const dstTextureArg2 = readInt32();
        const dstTextureOP = readInt32();

        const meshCount = readInt32();
        const meshes = [];
        for (let i = 0; i < meshCount; i++) {
            const meshPath = readString();
            const texCount = readInt32();
            const textures = [];
            for (let j = 0; j < texCount; j++) textures.push(readString());
            meshes.push({ meshPath, textures });
        }

        return {
            backFaceType,
            srcBlend,
            dstBlend,
            srcTextureArg1,
            srcTextureArg2,
            srcTextureOP,
            dstTextureArg1,
            dstTextureArg2,
            dstTextureOP,
            meshes,
        };
    }

    // ─── EEGlobalData ───
    function readGlobalData() {
        const int0 = readInt32();
        const paramCount = readInt32();
        const parameters = [];
        for (let i = 0; i < paramCount; i++) {
            const name = readString();
            const param = readParameterByName(name);
            parameters.push({ name, param });
        }
        return { int0, parameters };
    }

    // ─── EFController by name ───
    function readController(name) {
        switch (name) {
            case 'NormalTimeLife':
            case 'NormalTimeLoopLife':
                return {};

            case 'StaticEmit':
                return readEFStaticEmit();

            case 'Program':
                return { sources: readSourceList() };

            case 'LinkMode':
                return { int0: readUint32(), int1: readUint32(), int2: readUint32(), int3: readUint32() };

            case 'BAN': {
                const count = readInt32();
                const animations = [];
                for (let i = 0; i < count; i++) animations.push(readString());
                return { animations };
            }

            case 'ViewMode':
                return { viewMode: readString() };

            case 'Shape': {
                const renderShape = readString();
                const resource = readResource();
                return { renderShape, resource };
            }

            case 'ScaleGraph': {
                const blendScaleX = readBlend(readFloat);
                const blendScaleY = readBlend(readFloat);
                const blendScaleZ = readBlend(readFloat);
                const float0 = readFloat();
                const float1 = readFloat();
                return { blendScaleX, blendScaleY, blendScaleZ, float0, float1 };
            }

            case 'DiffuseGraph': {
                const blendAlpha = readBlend(readUint8);
                const blendColor = readBlend(readColor32);
                return { blendAlpha, blendColor };
            }

            default:
                console.warn(`[EFP] Unknown controller: "${name}" at offset ${offset}`);
                return {};
        }
    }

    // ─── EFStoredObject (recursive) ───
    function readStoredObject() {
        skip(4); // dataOffset (not needed for reading)
        const name = readString();

        // Controllers
        const controllerCount = readInt32();
        const controllers = [];
        for (let i = 0; i < controllerCount; i++) {
            const ctrlName = readString();
            const ctrlData = readController(ctrlName);
            controllers.push({ name: ctrlName, data: ctrlData });
        }

        // Stored data (order matches C# reference exactly)
        const globalData = readGlobalData();
        const emptyCommands0 = readSourceList();
        const emitterCommands = readSourceList();
        const emptyCommands1 = readSourceList();
        const lifeTimeCommand = readSourceNode(); // EESource = single node
        const programCommands = readSourceList();

        // Timeline
        const byte0 = readUint8();
        const byte1 = readUint8();
        const int0 = readInt32();
        const int1 = readInt32();
        const int2 = readInt32();

        // Flags
        const byte2 = readUint8();
        const int3 = readInt32();
        const byte3 = readUint8();

        // Rendering
        const viewModeCommand = readSourceNode();
        const resource = readResource();
        const renderModeCommand = readSourceNode();
        const emptyProgram0 = readSourceList();
        const renderCommands = readSourceList();

        // Children
        const childCount = readInt32();
        const children = [];
        for (let i = 0; i < childCount; i++) {
            children.push(readStoredObject());
        }

        return {
            name,
            controllers,
            globalData,
            emptyCommands0,
            emitterCommands,
            emptyCommands1,
            lifeTimeCommand,
            programCommands,
            timeline: { byte0, byte1, int0, int1, int2 },
            flags: { byte2, int3, byte3 },
            viewModeCommand,
            resource,
            renderModeCommand,
            emptyProgram0,
            renderCommands,
            children,
        };
    }

    // ─── Root ───
    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 8));
    if (signature !== 'JMXVEFF ') {
        throw new Error(`Invalid EFP signature: "${signature}"`);
    }
    const versionStr = decoder.decode(new Uint8Array(arrayBuffer, 8, 4));
    const ver = parseInt(versionStr);
    if (ver < 10 || ver > 13) {
        throw new Error(`Unsupported EFP version: ${versionStr} (only 0010-0013 supported)`);
    }
    offset = 12;

    let rootScale = 1.0;
    let v13 = null;

    if (ver >= 12 && ver <= 13) {
        rootScale = readFloat();
    }
    if (ver === 13) {
        v13 = { int0: readInt32(), int1: readInt32(), int2: readInt32() };
    }

    const rootObject = readStoredObject();

    return {
        version: versionStr,
        versionNum: ver,
        rootScale,
        v13,
        rootObject,
        _parsedBytes: offset,
        _totalBytes: arrayBuffer.byteLength,
    };
}

/**
 * Collect all referenced mesh and texture paths from an EFP tree.
 */
export function collectEFPResources(efpData) {
    const meshPaths = new Set();
    const texturePaths = new Set();

    function walkResource(res) {
        if (!res) return;
        for (const mesh of res.meshes) {
            if (mesh.meshPath) meshPaths.add(mesh.meshPath.replace(/\\/g, '/'));
            for (const tex of mesh.textures) {
                if (tex) texturePaths.add(tex.replace(/\\/g, '/'));
            }
        }
    }

    function walk(obj) {
        walkResource(obj.resource);
        for (const ctrl of obj.controllers) {
            if (ctrl.name === 'Shape' && ctrl.data.resource) {
                walkResource(ctrl.data.resource);
            }
        }
        for (const child of obj.children) {
            walk(child);
        }
    }

    walk(efpData.rootObject);
    return { meshPaths: [...meshPaths], texturePaths: [...texturePaths] };
}

/**
 * Flatten EFP tree into a list of all objects with their depth.
 */
export function flattenEFP(efpData) {
    const result = [];
    function walk(obj, depth) {
        result.push({ obj, depth });
        for (const child of obj.children) walk(child, depth + 1);
    }
    walk(efpData.rootObject, 0);
    return result;
}
