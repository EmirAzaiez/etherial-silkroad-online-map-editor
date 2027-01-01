// @ts-nocheck
/**
 * Filesystem abstraction layer using the browser File System Access API.
 * Drop-in replacement for the Tauri-based fs.js.
 * All other modules import from here — same API surface as before.
 */

/** @type {FileSystemDirectoryHandle|null} */
let _rootHandle = null;

/** @type {FileSystemDirectoryHandle|null} */
let _outputHandle = null;

const IDB_KEY = 'ethereal-root-dir-handle';
const IDB_OUT_KEY = 'ethereal-output-dir-handle';

function isChromiumLikeBrowser() {
    if (typeof navigator === 'undefined') return false;

    const brands = Array.isArray(navigator.userAgentData?.brands)
        ? navigator.userAgentData.brands.map((entry) => entry.brand).join(' ')
        : '';
    const userAgent = `${brands} ${navigator.userAgent || ''}`;

    return /\b(?:Chromium|Chrome|Edg|OPR|Opera|Brave|Vivaldi|Arc)\b/i.test(userAgent);
}

export function getBrowserFileSystemAccessSupport() {
    if (typeof window === 'undefined') {
        return {
            supported: true,
            hasPickerApi: true,
            isChromiumLike: true,
            message: '',
        };
    }

    const hasPickerApi =
        typeof window.showDirectoryPicker === 'function' && typeof window.showOpenFilePicker === 'function';
    const isChromiumLike = isChromiumLikeBrowser();
    const message = hasPickerApi
        ? ''
        : 'Ethereal Editor requires Chrome, Edge, or another compatible Chromium browser with folder picker support.';

    return {
        supported: hasPickerApi,
        hasPickerApi,
        isChromiumLike,
        message,
    };
}

export function assertBrowserFileSystemAccessSupport() {
    const support = getBrowserFileSystemAccessSupport();
    if (!support.supported) {
        throw new Error(support.message);
    }
    return support;
}

// ─── IndexedDB persistence for directory handles ───

async function _idbGet(key) {
    return new Promise((resolve) => {
        const req = indexedDB.open('ethereal-fs', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('handles');
        req.onsuccess = () => {
            const tx = req.result.transaction('handles', 'readonly');
            const get = tx.objectStore('handles').get(key);
            get.onsuccess = () => resolve(get.result ?? null);
            get.onerror = () => resolve(null);
        };
        req.onerror = () => resolve(null);
    });
}

async function _idbSet(key, value) {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('ethereal-fs', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('handles');
        req.onsuccess = () => {
            const tx = req.result.transaction('handles', 'readwrite');
            tx.objectStore('handles').put(value, key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
    });
}

// ─── Handle Resolution ───

/**
 * Resolve path segments to a FileSystemDirectoryHandle.
 */
async function resolveDir(root, segments) {
    let current = root;
    for (const seg of segments) {
        if (!seg) continue;
        current = await current.getDirectoryHandle(seg);
    }
    return current;
}

/**
 * Resolve a full relative file path to a FileSystemFileHandle.
 */
async function resolveFile(root, path) {
    const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
    const fileName = parts.pop();
    const dir = await resolveDir(root, parts);
    return dir.getFileHandle(fileName);
}

// ─── Public API ───

/**
 * Get the current root directory handle.
 * @returns {FileSystemDirectoryHandle|null}
 */
export function getRootHandle() {
    return _rootHandle;
}

/**
 * Set the root handle directly (e.g. from a restored IndexedDB handle).
 * @param {FileSystemDirectoryHandle} handle
 */
export function setRootHandle(handle) {
    _rootHandle = handle;
}

/**
 * Try to restore a previously persisted directory handle from IndexedDB.
 * @returns {Promise<boolean>}
 */
export async function tryRestoreHandle() {
    try {
        const handle = await _idbGet(IDB_KEY);
        if (!handle) return false;

        // Ask for readwrite first. A handle restored with read-only permission
        // loads and browses perfectly, then fails EVERY write at save time with
        // a bare NotAllowedError from createWritable() — which is how a save
        // could appear to do nothing. Chrome answers 'granted' straight away
        // when the user previously chose "allow on every visit".
        const rwPerm = await handle.queryPermission({ mode: 'readwrite' });
        if (rwPerm === 'granted') {
            _rootHandle = handle;
            return true;
        }
        // requestPermission needs user activation; at page-load time there
        // usually is none, so this is best-effort. ensureWritePermission()
        // retries from inside the Save click, where activation exists.
        const rwReq = await handle.requestPermission({ mode: 'readwrite' }).catch(() => 'prompt');
        if (rwReq === 'granted') {
            _rootHandle = handle;
            return true;
        }

        // Read-only fallback: keep the project usable for viewing rather than
        // forcing a re-pick. Writes throw an explicit, fixable message.
        const perm = await handle.queryPermission({ mode: 'read' });
        if (perm === 'granted') {
            _rootHandle = handle;
            return true;
        }
        const req = await handle.requestPermission({ mode: 'read' });
        if (req === 'granted') {
            _rootHandle = handle;
            return true;
        }
        return false;
    } catch {
        return false;
    }
}

/**
 * Upgrade the active handles to readwrite. MUST be called from a user gesture
 * (a click) — the browser refuses permission prompts without activation.
 * Call it at the top of any save/export action.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function ensureWritePermission() {
    const targets = [_outputHandle, _rootHandle].filter(Boolean);
    if (targets.length === 0) return { ok: false, reason: 'No directory selected.' };
    for (const handle of targets) {
        try {
            if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') continue;
            if ((await handle.requestPermission({ mode: 'readwrite' })) === 'granted') continue;
            return {
                ok: false,
                reason:
                    'Write access to the project folder was not granted. Chrome asks again after a reload — ' +
                    'click "Edit files" (or re-pick the folder) and save again. Nothing was written.',
            };
        } catch (err) {
            return { ok: false, reason: `Could not verify write access: ${err?.message || err}` };
        }
    }
    return { ok: true };
}

/**
 * Open a directory picker dialog.
 * Stores the handle internally and persists it to IndexedDB.
 * @returns {Promise<string>} The directory name
 */
export async function pickDirectory() {
    assertBrowserFileSystemAccessSupport();
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    _rootHandle = handle;
    await _idbSet(IDB_KEY, handle).catch(() => {});
    // Return empty string — all paths are now relative to this root handle
    // joinPath("", "Map") = "Map", joinPath("", "Data") = "Data"
    return '';
}

/**
 * Open a directory picker for output (separate from root).
 * @returns {Promise<string>}
 */
export async function pickOutputDirectory() {
    assertBrowserFileSystemAccessSupport();
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    _outputHandle = handle;
    await _idbSet(IDB_OUT_KEY, handle).catch(() => {});
    return handle.name;
}

/**
 * Get the output directory handle.
 * @returns {FileSystemDirectoryHandle|null}
 */
export function getOutputHandle() {
    return _outputHandle;
}

/**
 * Clear the current output directory handle.
 */
export function clearOutputHandle() {
    _outputHandle = null;
}

/**
 * Open a file picker dialog with optional filters.
 * @param {Array<{name:string, extensions:string[]}>} filters
 * @returns {Promise<File>} The selected File object
 */
export async function pickFile(filters = []) {
    assertBrowserFileSystemAccessSupport();
    const types = filters.map((f) => ({
        description: f.name,
        accept: { 'application/octet-stream': f.extensions.map((e) => `.${e}`) },
    }));
    const [handle] = await window.showOpenFilePicker({
        types: types.length ? types : undefined,
        multiple: false,
    });
    if (!handle) throw new DOMException('User cancelled', 'AbortError');
    return handle.getFile();
}

/**
 * Join path segments using '/' separator.
 * @param {...string} segments
 * @returns {string}
 */
export function joinPath(...segments) {
    return segments.filter(Boolean).join('/').replace(/\\/g, '/');
}

/**
 * Read a file as an ArrayBuffer.
 * @param {string} path - Relative path from root directory
 * @returns {Promise<ArrayBuffer>}
 */
export async function readBinary(path) {
    if (!_rootHandle) throw new Error('No directory selected. Call pickDirectory() first.');
    const fileHandle = await resolveFile(_rootHandle, path);
    const file = await fileHandle.getFile();
    return file.arrayBuffer();
}

/**
 * Read a file as a UTF-8 string.
 * @param {string} path - Relative path from root directory
 * @returns {Promise<string>}
 */
export async function readText(path) {
    if (!_rootHandle) throw new Error('No directory selected. Call pickDirectory() first.');
    const fileHandle = await resolveFile(_rootHandle, path);
    const file = await fileHandle.getFile();
    return file.text();
}

/**
 * Read a file, preferring the output tree when a separate output directory
 * is active ("Save As"). Writes go to `_outputHandle || _rootHandle`, so any
 * read-back of a file the current save pass may have just written (fresh .m/.o2
 * for NVM regen, freshly generated .nvm) must look there first — the source
 * project only has the stale/missing pre-save version. Falls back to the
 * source project for files the save didn't touch (e.g. ring regions).
 * @param {string} path - Relative path
 * @returns {Promise<ArrayBuffer>}
 */
export async function readBinarySaved(path) {
    if (_outputHandle) {
        try {
            const fileHandle = await resolveFile(_outputHandle, path);
            const file = await fileHandle.getFile();
            return file.arrayBuffer();
        } catch {
            // Not in the output tree — fall back to the source project.
        }
    }
    return readBinary(path);
}

/**
 * Existence check counterpart of readBinarySaved: checks the output tree
 * first (when active), then the source project.
 * @param {string} path - Relative path
 * @returns {Promise<boolean>}
 */
export async function fileExistsSaved(path) {
    if (_outputHandle) {
        try {
            await resolveFile(_outputHandle, path);
            return true;
        } catch {
            // Not in the output tree — fall back to the source project.
        }
    }
    return fileExists(path);
}

/**
 * Write binary data to a file.
 * @param {string} path - Relative path
 * @param {ArrayBuffer|Uint8Array} data
 */
export async function writeBinary(path, data) {
    const root = _outputHandle || _rootHandle;
    if (!root) throw new Error('No directory selected.');
    const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
    const fileName = parts.pop();
    try {
        const dir = await resolveDir(root, parts);
        const fileHandle = await dir.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(data instanceof Uint8Array ? data : new Uint8Array(data));
        await writable.close();
    } catch (err) {
        throw describeWriteError(err, path);
    }
}

/**
 * The browser's NotAllowedError says nothing a user can act on. Translate the
 * common write failures into something that names the actual problem.
 */
function describeWriteError(err, path) {
    const name = err?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') {
        return new Error(
            `No write permission for ${path}. Chrome drops folder write access after a reload — ` +
            `re-grant it (or re-pick the project folder) and save again.`,
        );
    }
    if (name === 'NoModificationAllowedError') {
        return new Error(`${path} is locked by another program (game client or editor?) — close it and save again.`);
    }
    if (name === 'QuotaExceededError') {
        return new Error(`Not enough disk space to write ${path}.`);
    }
    return err;
}

/**
 * Write a text string to a file.
 * @param {string} path - Relative path
 * @param {string} text
 */
export async function writeText(path, text) {
    const root = _outputHandle || _rootHandle;
    if (!root) throw new Error('No directory selected.');
    const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
    const fileName = parts.pop();
    try {
        const dir = await resolveDir(root, parts);
        const fileHandle = await dir.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(text);
        await writable.close();
    } catch (err) {
        throw describeWriteError(err, path);
    }
}

/**
 * Does this directory already exist in the tree we WRITE to?
 *
 * `fileExists` only ever looks at the source project, which is the wrong tree
 * during a "Save As". Used to decide whether an optional mirror target (e.g.
 * SR_GameServer) is present before creating anything there — `ensureDir` would
 * happily fabricate the whole tree in a client-only project.
 * @param {string} path - Relative path
 * @returns {Promise<boolean>}
 */
export async function dirExistsForWrite(path) {
    const root = _outputHandle || _rootHandle;
    if (!root) return false;
    try {
        const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
        await resolveDir(root, parts);
        return true;
    } catch {
        return false;
    }
}

/**
 * Ensure a directory exists, creating it (and parents) if necessary.
 * @param {string} path - Relative path
 */
export async function ensureDir(path) {
    const root = _outputHandle || _rootHandle;
    if (!root) throw new Error('No directory selected.');
    const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
    let current = root;
    try {
        for (const seg of parts) {
            if (!seg) continue;
            current = await current.getDirectoryHandle(seg, { create: true });
        }
    } catch (err) {
        throw describeWriteError(err, path);
    }
}

/**
 * List directory entries.
 * @param {string} path - Relative path from root directory
 * @returns {Promise<Array<{name: string, isDirectory: boolean, isFile: boolean}>>}
 */
export async function listDir(path) {
    if (!_rootHandle) throw new Error('No directory selected.');
    const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
    const dir = await resolveDir(_rootHandle, parts);
    const entries = [];
    for await (const [name, handle] of dir.entries()) {
        entries.push({
            name,
            isDirectory: handle.kind === 'directory',
            isFile: handle.kind === 'file',
        });
    }
    return entries;
}

/**
 * Check if a file or directory exists.
 * @param {string} path - Relative path
 * @returns {Promise<boolean>}
 */
export async function fileExists(path) {
    if (!_rootHandle) return false;
    try {
        const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
        const name = parts.pop();
        const dir = await resolveDir(_rootHandle, parts);
        try {
            await dir.getFileHandle(name);
            return true;
        } catch {
            await dir.getDirectoryHandle(name);
            return true;
        }
    } catch {
        return false;
    }
}
