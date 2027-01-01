// @ts-nocheck

const STATUS_LABELS = {
    en: {
        prefix: 'Mode',
        object: 'Object',
        spawn: 'Spawn Editor',
        teleport: 'Teleport Editor',
        terrain: 'Terrain',
        water: 'Water',
        navmesh: 'Collision',
        env: 'Environment',
        shadow: 'Shadow',
        region: 'Region',
    },
    es: {
        prefix: 'Modo',
        object: 'Objeto',
        spawn: 'Editor de Spawn',
        teleport: 'Editor de Teleport',
        terrain: 'Terreno',
        water: 'Agua',
        navmesh: 'Colisión',
        env: 'Entorno',
        shadow: 'Sombra',
        region: 'Región',
    },
    zh: {
        prefix: '模式',
        object: '对象',
        spawn: '刷怪编辑器',
        teleport: '传送编辑器',
        terrain: '地形',
        water: '水体',
        navmesh: '碰撞',
        env: '环境',
        shadow: '阴影',
        region: '区域',
    },
};

function getRuntimeLocale() {
    if (typeof document === 'undefined') return 'en';
    const match = document.cookie.match(/(?:^|; )locale=([^;]*)/);
    return match?.[1] === 'es' || match?.[1] === 'zh' ? match[1] : 'en';
}

function getModeStatusLabel(mode) {
    const locale = getRuntimeLocale();
    const labels = STATUS_LABELS[locale] || STATUS_LABELS.en;
    return `${labels.prefix}: ${labels[mode] || mode}`;
}

export function createMapRuntimeModeController({ store, setStatus, setCameraMode, toolManager, brushPreview }) {
    let editorMode = 'object';

    function applyCameraMode(mode) {
        setCameraMode(mode);
        store.setCameraMode(mode);
    }

    function setEditorMode(mode) {
        if (editorMode !== mode) toolManager.deactivate();
        editorMode = mode;
        store.setEditorMode(mode);
        toolManager.setActive(mode);
        if (mode !== 'terrain' && mode !== 'navmesh' && mode !== 'shadow') brushPreview.visible = false;
        setStatus(getModeStatusLabel(mode));
    }

    function getEditorMode() {
        return editorMode;
    }

    return {
        applyCameraMode,
        getEditorMode,
        setEditorMode,
    };
}
