'use client';

import { useEffect, useRef } from 'react';
import ModalOverlay from '@/components/editor/shared/ModalOverlay';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useModalStore } from '@/features/editor/shared/state/modal-store';
import { useObjectAddModalStore } from '@/features/editor/map/state/object-add-modal-store';
import { useObjectStore } from '@/features/editor/map/state/object-store';
import { useT } from '@/shared/i18n/i18n';

function DeleteObjectModal() {
    const t = useT();
    const closeModal = useModalStore((s) => s.closeModal);
    const activeModal = useModalStore((s) => s.activeModal);
    const modalProps = useModalStore((s) => s.modalProps);
    const objectAPI = useEditorStore((s) => s.toolAPIs.object);
    const fallbackObjID = useObjectStore((s) => s.objID);

    if (activeModal !== 'delete-object') return null;

    return (
        <ModalOverlay onClose={closeModal}>
            <div className="modal-box" id="delete-modal">
                <p>{t('mapEditor.object.deleteThisObject')}</p>
                <p className="modal-hint">
                    {t('mapEditor.object.id')}: <span id="modal-obj-id">{modalProps.objID ?? fallbackObjID}</span>
                </p>
                <div className="modal-buttons">
                    <button
                        id="modal-confirm"
                        className="btn-danger"
                        onClick={() => objectAPI?.confirmDeleteObject?.()}
                    >
                        {t('mapEditor.object.delete')}
                    </button>
                    <button id="modal-cancel" className="btn-secondary" onClick={closeModal}>
                        {t('common.cancel')}
                    </button>
                </div>
            </div>
        </ModalOverlay>
    );
}

function DeleteMultiObjectsModal() {
    const t = useT();
    const closeModal = useModalStore((s) => s.closeModal);
    const activeModal = useModalStore((s) => s.activeModal);
    const modalProps = useModalStore((s) => s.modalProps);
    const objectAPI = useEditorStore((s) => s.toolAPIs.object);
    const fallbackCount = useObjectStore((s) => s.multiCount);

    if (activeModal !== 'delete-multi') return null;

    const count = modalProps.count ?? fallbackCount;

    return (
        <ModalOverlay onClose={closeModal}>
            <div className="modal-box" id="delete-multi-modal">
                <p>{t('mapEditor.object.deleteMultiConfirm', { count })}</p>
                <div className="modal-buttons">
                    <button
                        id="modal-multi-confirm"
                        className="btn-danger"
                        onClick={() => objectAPI?.confirmDeleteMulti?.()}
                    >
                        {t('mapEditor.object.delete')}
                    </button>
                    <button id="modal-multi-cancel" className="btn-secondary" onClick={closeModal}>
                        {t('common.cancel')}
                    </button>
                </div>
            </div>
        </ModalOverlay>
    );
}

function AddObjectModal() {
    const t = useT();
    const activeModal = useModalStore((s) => s.activeModal);
    const closeModal = useModalStore((s) => s.closeModal);
    const objectAPI = useEditorStore((s) => s.toolAPIs.object);

    const title = useObjectAddModalStore((s) => s.title);
    const importLabel = useObjectAddModalStore((s) => s.importLabel);
    const searchText = useObjectAddModalStore((s) => s.searchText);
    const collisionOnly = useObjectAddModalStore((s) => s.collisionOnly);
    const countText = useObjectAddModalStore((s) => s.countText);
    const folderFilter = useObjectAddModalStore((s) => s.folderFilter);
    const folderOptions = useObjectAddModalStore((s) => s.folderOptions);
    const entries = useObjectAddModalStore((s) => s.entries);
    const infoText = useObjectAddModalStore((s) => s.infoText);
    const infoTone = useObjectAddModalStore((s) => s.infoTone);
    const importDisabled = useObjectAddModalStore((s) => s.importDisabled);
    const refCharVisible = useObjectAddModalStore((s) => s.refCharVisible);
    const scale = useObjectAddModalStore((s) => s.scale);

    const previewRef = useRef(null);

    useEffect(() => {
        if (activeModal !== 'add-object') return undefined;
        objectAPI?.setAddObjectPreviewContainer?.(previewRef.current);
        return () => {
            objectAPI?.setAddObjectPreviewContainer?.(null);
        };
    }, [activeModal, objectAPI]);

    if (activeModal !== 'add-object') return null;

    const handleClose = () => {
        objectAPI?.closeAddObjectModal?.();
        closeModal();
    };

    return (
        <ModalOverlay onClose={handleClose}>
            <div className="add-object-box">
                <div className="add-object-header">
                    <h3>{title}</h3>
                    <button className="btn-close" id="add-object-close" onClick={handleClose}>
                        &times;
                    </button>
                </div>
                <div className="add-object-body">
                    <div className="add-object-list">
                        <div className="add-object-search">
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                <input
                                    type="text"
                                    id="add-object-search"
                                    placeholder={t('mapEditor.object.searchByIdOrPath')}
                                    style={{ flex: 1 }}
                                    value={searchText}
                                    onChange={(event) => objectAPI?.setAddObjectSearch?.(event.target.value)}
                                />
                                <button
                                    id="add-object-collision-only"
                                    className={`btn-toggle${collisionOnly ? ' active' : ''}`}
                                    style={{ fontSize: 10, padding: '4px 8px', minWidth: 'auto', whiteSpace: 'nowrap' }}
                                    onClick={() => objectAPI?.toggleAddObjectCollisionOnly?.()}
                                >
                                    {t('mapEditor.object.collision')}
                                </button>
                            </div>
                        </div>

                        <div className="add-object-filters" id="add-object-filters">
                            {folderFilter.length > 0 ? (
                                <div className="add-object-breadcrumb">
                                    <span
                                        className="filter-chip filter-chip-active"
                                        onClick={() => objectAPI?.setAddObjectFolderFilter?.([])}
                                    >
                                        {t('mapEditor.object.all')}
                                    </span>
                                    {folderFilter.map((segment, index) => (
                                        <span key={`${segment}-${index}`} style={{ display: 'contents' }}>
                                            <span className="filter-sep">/</span>
                                            <span
                                                className="filter-chip filter-chip-active"
                                                onClick={() =>
                                                    objectAPI?.setAddObjectFolderFilter?.(
                                                        folderFilter.slice(0, index + 1),
                                                    )
                                                }
                                            >
                                                {segment}
                                            </span>
                                        </span>
                                    ))}
                                </div>
                            ) : null}

                            {folderOptions.length > 0 ? (
                                <div className="add-object-chips">
                                    {folderFilter.length === 0 ? (
                                        <span className="filter-chip filter-chip-active">
                                            {t('mapEditor.object.all')} ({entries.length})
                                        </span>
                                    ) : null}
                                    {folderOptions.map((option) => (
                                        <span
                                            key={option.name}
                                            className="filter-chip"
                                            onClick={() => objectAPI?.pushAddObjectFolder?.(option.name)}
                                        >
                                            {option.name} ({option.count})
                                        </span>
                                    ))}
                                </div>
                            ) : null}
                        </div>

                        <div className="add-object-count" id="add-object-count">
                            {countText}
                        </div>
                        <div className="add-object-scroll" id="add-object-scroll">
                            {entries.map((entry) => (
                                <div
                                    key={entry.objID}
                                    className={`obj-entry${entry.selected ? ' selected' : ''}`}
                                    onClick={() => objectAPI?.selectAddObject?.(entry.objID)}
                                >
                                    <div className="obj-entry-id">
                                        {entry.objID}{' '}
                                        <span style={{ color: '#aaa', fontWeight: 400 }}>{entry.name}</span>
                                    </div>
                                    <div className="obj-entry-path">{entry.path}</div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="add-object-preview">
                        <div ref={previewRef} className="add-object-preview-canvas" id="add-object-preview-canvas" />
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '6px 0', width: '100%' }}>
                            <p
                                className="add-object-info"
                                id="add-object-info"
                                style={{
                                    flex: 1,
                                    margin: 0,
                                    color: infoTone === 'error' ? '#cc4444' : undefined,
                                }}
                            >
                                {infoText}
                            </p>
                            <label
                                style={{
                                    fontSize: 11,
                                    color: '#aaa',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    cursor: 'pointer',
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                <input
                                    type="checkbox"
                                    id="add-object-refchar"
                                    checked={refCharVisible}
                                    onChange={(event) =>
                                        objectAPI?.setAddObjectReferenceVisible?.(event.target.checked)
                                    }
                                />
                                {t('mapEditor.object.showRefChar')}
                            </label>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0', width: '100%' }}>
                            <label style={{ fontSize: 11, color: '#aaa', whiteSpace: 'nowrap' }}>{t('mapEditor.object.scale')}</label>
                            <input
                                type="range"
                                id="add-object-scale"
                                min="0.1"
                                max="5"
                                step="0.05"
                                value={scale}
                                style={{ flex: 1, accentColor: '#e8c547', cursor: 'pointer' }}
                                onChange={(event) => objectAPI?.setAddObjectScale?.(parseFloat(event.target.value))}
                            />
                            <span
                                id="add-object-scale-val"
                                style={{ fontSize: 11, color: '#ccc', minWidth: 32, textAlign: 'right' }}
                            >
                                {scale.toFixed(2)}
                            </span>
                        </div>
                        <button
                            className="btn-primary"
                            id="add-object-import"
                            disabled={importDisabled}
                            onClick={() => objectAPI?.confirmAddObjectImport?.()}
                        >
                            {importLabel}
                        </button>
                    </div>
                </div>
            </div>
        </ModalOverlay>
    );
}

export default function ObjectToolModals() {
    return (
        <>
            <DeleteObjectModal />
            <DeleteMultiObjectsModal />
            <AddObjectModal />
        </>
    );
}
