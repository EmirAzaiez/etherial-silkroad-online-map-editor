// @ts-nocheck
import { useShadowStore } from '@/features/editor/map/state/shadow-store';
import { createShadowToolBrushController } from '@/features/editor/map/tools/shadow-tool-brush-controller';

export function createShadowTool(deps) {
    const {
        sceneCtx,
        loader,
        setStatus,
        updateBrushPreview,
        raycastTerrainCached,
        beginBrushUndo,
        endBrushUndo,
        REGION_SIZE,
        CELL_SIZE,
    } = deps;

    const shadowStore = useShadowStore;

    const brushController = createShadowToolBrushController({
        loader,
        shadowStore,
        sceneCtx,
        setStatus,
        updateBrushPreview,
        raycastTerrainCached,
        beginBrushUndo,
        endBrushUndo,
        REGION_SIZE,
        CELL_SIZE,
    });

    return {
        name: 'shadow',
        onBrushModeChange: brushController.onBrushModeChange,
        enter: brushController.enter,
        exit: brushController.exit,
        update: brushController.update,
        onKeyDown: brushController.onKeyDown,
    };
}
