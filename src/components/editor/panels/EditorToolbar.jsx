'use client';

import { usePathname } from 'next/navigation';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useMinimapStore } from '@/features/editor/map/state/minimap-store';
import { useSpawnStore } from '@/features/editor/map/state/spawn-store';
import { useTeleportStore } from '@/features/editor/map/state/teleport-store';
import { useModalStore } from '@/features/editor/shared/state/modal-store';
import { confirmUnsavedNavigation } from '@/features/editor/shared/runtime/unsaved-navigation';
import { useT } from '@/shared/i18n/i18n';
import { openExternal } from '@/shared/platform/open-external';
import { DISCORD_URL } from '@/shared/platform/links';

/**
 * Top toolbar — workspace tabs, map buttons, debug, camera, undo.
 * Replaces the imperative #toolbar from panel.js.
 *
 * Props:
 *   showMapButtons  — show Open/Save/Import (map editor only)
 *   showDebugSection — show Debug/Grid/NVM toggles
 */
export default function EditorToolbar({ showMapButtons = true, showDebugSection = true, legacyBindings = false }) {
    const t = useT();
    const pathname = usePathname();
    const activeWorkspace = useEditorStore((s) => s.activeWorkspace);
    const editorMode = useEditorStore((s) => s.editorMode);
    const editorActive = useEditorStore((s) => s.editorActive);
    const cameraMode = useEditorStore((s) => s.cameraMode);
    const debugVisible = useEditorStore((s) => s.debugVisible);
    const setDebugVisible = useEditorStore((s) => s.setDebugVisible);
    const composerVisible = useEditorStore((s) => s.composerVisible);
    const setComposerVisible = useEditorStore((s) => s.setComposerVisible);
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const openModal = useModalStore((s) => s.openModal);
    const runtimeActions = useMapRuntimeStore((s) => s.runtimeActions);
    const runtimeModes = useMapRuntimeStore((s) => s.runtimeModes);
    const worldMapVisible = useMinimapStore((s) => s.panelVisible);
    const toggleWorldMapVisible = useMinimapStore((s) => s.togglePanelVisible);
    const canUndo = useMapRuntimeStore((s) => s.canUndo);
    const canRedo = useMapRuntimeStore((s) => s.canRedo);
    const undoCount = useMapRuntimeStore((s) => s.undoCount);
    const redoCount = useMapRuntimeStore((s) => s.redoCount);
    const selectedSpawn = useSpawnStore((s) => s.selectedNest);
    const selectedTeleport = useTeleportStore((s) => s.selectedTeleport);
    const isMapWorkspace = activeWorkspace === 'map';
    const isSpawnEditor = pathname?.startsWith('/editor/spawn');
    const isTeleportMode = isSpawnEditor && editorMode === 'teleport';
    const canSaveFromToolbar = !isSpawnEditor || (isTeleportMode ? !!selectedTeleport : !!selectedSpawn);

    const handleOptionsClick = legacyBindings ? undefined : () => openModal('options');
    const handleDiscordClick = legacyBindings
        ? undefined
        : (e) => {
              e.preventDefault();
              openExternal(DISCORD_URL);
          };
    const handleDebugToggle = legacyBindings ? undefined : () => setDebugVisible(!debugVisible);
    const handleOpenMap = legacyBindings ? undefined : () => runtimeActions.openMap?.();
    const handleSave = legacyBindings
        ? undefined
        : () => {
              if (isSpawnEditor) {
                  if (isTeleportMode) {
                      toolAPIs.teleport?.saveTeleport?.();
                      return;
                  }
                  toolAPIs.spawn?.saveNest?.();
                  return;
              }
              runtimeActions.saveMap?.();
          };
    const handleSaveAs = legacyBindings ? undefined : () => runtimeActions.saveMapAs?.();
    const handleRegenerateAllNVMs = legacyBindings
        ? undefined
        : () => {
              const ok = window.confirm(
                  "Regenerate ALL NVM files?\n\nDo this action if you've a GS Crash.\n\nThis will rebuild every navmesh from scratch using current .m and .o2 files. It can take several minutes.",
              );
              if (!ok) return;
              runtimeActions.regenerateAllNVMs?.();
          };
    const handleCameraMode = (mode) => {
        if (legacyBindings) return;
        runtimeActions.setCameraMode?.(mode);
    };
    const handleRuntimeMode = (mode) => {
        if (legacyBindings) return;
        runtimeActions.toggleRuntimeMode?.(mode);
    };
    const handleUndo = legacyBindings ? undefined : () => runtimeActions.undo?.();
    const handleRedo = legacyBindings ? undefined : () => runtimeActions.redo?.();

    return (
        <div id="toolbar">
            {showMapButtons && (
                <div className="toolbar-group" id="map-toolbar-group" style={{ display: isMapWorkspace ? '' : 'none' }}>
                    <button id="btn-open-map" className="btn-primary toolbar-btn" onClick={handleOpenMap}>
                        {t('mapEditor.toolbar.open')}
                    </button>
                    <button
                        id="btn-save"
                        className="btn-save toolbar-btn"
                        style={{ display: editorActive && isMapWorkspace ? '' : 'none' }}
                        onClick={handleSave}
                        disabled={!canSaveFromToolbar}
                        title={
                            isSpawnEditor
                                ? isTeleportMode
                                    ? selectedTeleport
                                        ? t('mapEditor.toolbar.saveSelectedTeleport')
                                        : t('mapEditor.toolbar.selectTeleportToSave')
                                    : selectedSpawn
                                      ? t('mapEditor.toolbar.saveSelectedSpawn')
                                      : t('mapEditor.toolbar.selectSpawnToSave')
                                : t('common.save')
                        }
                    >
                        {t('common.save')}
                    </button>
                    <button
                        id="btn-save-as"
                        className="btn-toggle toolbar-btn"
                        style={{ display: editorActive && isMapWorkspace && !isSpawnEditor ? '' : 'none' }}
                        onClick={handleSaveAs}
                        title={t('mapEditor.toolbar.saveAs')}
                    >
                        {t('mapEditor.toolbar.saveAs')}
                    </button>
                    <button
                        id="btn-regenerate-all-nvm"
                        className="btn-toggle toolbar-btn"
                        style={{ display: editorActive && isMapWorkspace && !isSpawnEditor ? '' : 'none' }}
                        onClick={handleRegenerateAllNVMs}
                        title="Regenerate ALL NVM files (use after a GS Crash)"
                    >
                        Regen NVMs
                    </button>
                    <button
                        id="btn-import-heightmap"
                        className="btn-save toolbar-btn"
                        style={{ display: 'none' }}
                        onClick={() => runtimeActions.importHeightmap?.()}
                    >
                        {t('mapEditor.toolbar.importHeightmap')}
                    </button>
                </div>
            )}

            <div
                id="camera-toggle-section"
                className="toolbar-group"
                style={{ display: editorActive && isMapWorkspace ? '' : 'none' }}
            >
                <button
                    id="btn-fly"
                    className={`btn-toggle ${cameraMode === 'fly' ? 'active' : ''}`}
                    style={{ fontSize: 11, padding: '4px 10px' }}
                    onClick={() => handleCameraMode('fly')}
                >
                    {t('mapEditor.toolbar.fly')}
                </button>
                <button
                    id="btn-walk"
                    className={`btn-toggle ${cameraMode === 'walk' ? 'active' : ''}`}
                    style={{ fontSize: 11, padding: '4px 10px' }}
                    onClick={() => handleCameraMode('walk')}
                >
                    {t('mapEditor.toolbar.walk')}
                </button>
            </div>

            <div style={{ flex: 1 }} />

            <div className="toolbar-group">
                <button id="btn-options" className="btn-toggle toolbar-btn" onClick={handleOptionsClick}>
                    {t('mapEditor.toolbar.options')}
                </button>
            </div>

            <div
                id="undo-section"
                className="toolbar-group"
                style={{ display: editorActive && isMapWorkspace ? '' : 'none' }}
            >
                <button
                    id="btn-undo"
                    className="btn-toggle toolbar-btn"
                    title={canUndo ? `${t('mapEditor.toolbar.undo')} (${undoCount})` : t('mapEditor.toolbar.undo')}
                    disabled={!canUndo}
                    style={{ fontSize: 13, padding: '4px 8px', minWidth: 'auto', transform: 'scaleY(-1)' }}
                    onClick={handleUndo}
                >
                    &#8617;
                </button>
                <button
                    id="btn-redo"
                    className="btn-toggle toolbar-btn"
                    title={canRedo ? `${t('mapEditor.toolbar.redo')} (${redoCount})` : t('mapEditor.toolbar.redo')}
                    disabled={!canRedo}
                    style={{ fontSize: 13, padding: '4px 8px', minWidth: 'auto', display: 'none' }}
                    onClick={handleRedo}
                >
                    &#8618;
                </button>
            </div>

            <div
                id="debug-section"
                className="toolbar-group"
                style={{ display: showDebugSection && editorActive && isMapWorkspace ? '' : 'none' }}
            >
                <button
                    id="btn-editor-mode"
                    className={`btn-toggle ${runtimeModes.editor ? 'active' : ''}`}
                    onClick={() => handleRuntimeMode('editor')}
                >
                    {t('mapEditor.toolbar.editor')}
                </button>
                <button
                    id="btn-debug-grid"
                    className={`btn-toggle ${runtimeModes.debug ? 'active' : ''}`}
                    onClick={() => handleRuntimeMode('debug')}
                >
                    {t('mapEditor.toolbar.grid')}
                </button>
                <button
                    id="btn-navmesh"
                    className={`btn-toggle ${runtimeModes.navmesh ? 'active' : ''}`}
                    onClick={() => handleRuntimeMode('navmesh')}
                >
                    NVM
                </button>
                <button
                    id="btn-composer-panel"
                    className={`btn-toggle ${composerVisible ? 'active' : ''}`}
                    style={{ display: isSpawnEditor ? 'none' : '' }}
                    onClick={legacyBindings ? undefined : () => setComposerVisible(!composerVisible)}
                >
                    {t('mapEditor.toolbar.composer')}
                </button>
                <button
                    id="btn-world-map-panel"
                    className={`btn-toggle toolbar-btn ${worldMapVisible ? 'active' : ''}`}
                    onClick={() => toggleWorldMapVisible()}
                >
                    {t('mapEditor.toolbar.worldMap')}
                </button>
                <button
                    id="btn-debug-toggle"
                    className={`btn-toggle toolbar-btn ${debugVisible ? 'active' : ''}`}
                    onClick={handleDebugToggle}
                >
                    {t('mapEditor.toolbar.debug')}
                </button>
                <a
                    id="btn-discord"
                    href="#"
                    title={t('mapEditor.toolbar.joinDiscord')}
                    className="community-link discord"
                    onClick={handleDiscordClick}
                >
                    &#127918; {t('mapEditor.toolbar.discord')}
                </a>
            </div>
        </div>
    );
}
