// @ts-nocheck
/**
 * Native filesystem layer for the Tauri build.
 *
 * Same 22 exports as src/shared/game/engine/fs.ts, so nothing else in the app
 * changes: vite.config.ts swaps this module in whenever the Tauri CLI is
 * driving the build (it sets TAURI_ENV_PLATFORM). The web build keeps the
 * File System Access implementation untouched.
 *
 * Why a swap is necessary rather than nice-to-have: the File System Access API
 * (showDirectoryPicker, FileSystemDirectoryHandle, createWritable) is a browser
 * API that the Tauri webviews do not implement — WKWebView on macOS and
 * WebKitGTK on Linux have nothing like it, and WebView2 on Windows leaves it
 * switched off. In a Tauri window the original module would fail at the very
 * first "Open" click.
 *
 * The model differs in one way worth knowing: instead of holding opaque
 * directory *handles*, this keeps absolute path *strings*. That makes the
 * "remembered folder" genuinely persistent (a path survives anything, where a
 * browser handle needs re-granting) and it removes the whole permission dance —
 * ensureWritePermission() has nothing left to do and always succeeds.
 */
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
    exists as fsExists,
    mkdir as fsMkdir,
    readDir as fsReadDir,
    readFile as fsReadFile,
    readTextFile as fsReadTextFile,
    stat as fsStat,
    writeFile as fsWriteFile,
    writeTextFile as fsWriteTextFile,
} from '@tauri-apps/plugin-fs';

const LS_ROOT_KEY = 'ethereal-root-dir-path';
const LS_OUT_KEY = 'ethereal-output-dir-path';

let _rootPath: string | null = null;
let _outputPath: string | null = null;

// ─── Path helpers ───

/** Windows accepts forward slashes, so one separator works on every platform. */
function norm(p) {
    return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
}

function baseName(p) {
    const parts = norm(p).split('/').filter(Boolean);
    return parts[parts.length - 1] || norm(p);
}

/** Absolute path for a project-relative path. */
function abs(root, relPath) {
    const rel = norm(relPath).replace(/^\/+/, '');
    return rel ? `${norm(root)}/${rel}` : norm(root);
}

/** The tree we write to: the "Save As" output when one is set, else the project. */
function writeRoot() {
    return _outputPath || _rootPath;
}

/**
 * A stand-in for FileSystemDirectoryHandle. Callers outside the fs module only
 * ever test it for truthiness or read `.name`, so a plain object is enough.
 */
function handleFor(p) {
    return p ? { name: baseName(p), path: norm(p), kind: 'directory' } : null;
}

// ─── Capability reporting ───

/**
 * Always supported here — the native build has no browser gate to pass. The
 * shape matches the web module so BrowserCompatibilityGate renders nothing.
 */
export function getBrowserFileSystemAccessSupport() {
    return { supported: true, hasPickerApi: true, isChromiumLike: true, message: '' };
}

export function assertBrowserFileSystemAccessSupport() {
    return getBrowserFileSystemAccessSupport();
}

// ─── Root / output handles ───

export function getRootHandle() {
    return handleFor(_rootPath);
}

export function setRootHandle(handle) {
    _rootPath = handle ? norm(handle.path || handle.name || handle) : null;
}

export function getOutputHandle() {
    return handleFor(_outputPath);
}

export function clearOutputHandle() {
    _outputPath = null;
    try {
        localStorage.removeItem(LS_OUT_KEY);
    } catch {
        // Storage disabled — the in-memory value is still correct.
    }
}

/** Let the backend read and write inside a folder the picker just returned. */
async function grantScope(dirPath) {
    await invoke('allow_dir', { path: norm(dirPath) });
}

/**
 * Re-open the folder used last session. Unlike the browser build this needs no
 * user gesture and cannot come back read-only, so it either works or the path
 * is gone.
 */
export async function tryRestoreHandle() {
    try {
        const saved = localStorage.getItem(LS_ROOT_KEY);
        if (!saved) return false;
        await grantScope(saved);
        if (!(await fsExists(saved))) return false;
        _rootPath = norm(saved);

        const savedOut = localStorage.getItem(LS_OUT_KEY);
        if (savedOut) {
            await grantScope(savedOut);
            if (await fsExists(savedOut)) _outputPath = norm(savedOut);
        }
        return true;
    } catch {
        return false;
    }
}

/**
 * No-op on native: there is no per-folder permission to upgrade. Kept so the
 * save actions can call it unconditionally.
 */
export async function ensureWritePermission() {
    if (!writeRoot()) return { ok: false, reason: 'No directory selected.' };
    return { ok: true };
}

// ─── Pickers ───

export async function pickDirectory() {
    const picked = await openDialog({ directory: true, multiple: false, title: 'Select the game client folder' });
    if (!picked) throw new DOMException('User cancelled', 'AbortError');
    await grantScope(picked);
    _rootPath = norm(picked);
    try {
        localStorage.setItem(LS_ROOT_KEY, _rootPath);
    } catch {
        // Not fatal: the folder is open, it just will not be remembered.
    }
    // Empty string: every path downstream is relative to this root.
    return '';
}

export async function pickOutputDirectory() {
    const picked = await openDialog({ directory: true, multiple: false, title: 'Select the output folder' });
    if (!picked) throw new DOMException('User cancelled', 'AbortError');
    await grantScope(picked);
    _outputPath = norm(picked);
    try {
        localStorage.setItem(LS_OUT_KEY, _outputPath);
    } catch {
        // Not fatal.
    }
    return baseName(_outputPath);
}

export async function pickFile(filters = []) {
    const picked = await openDialog({
        multiple: false,
        directory: false,
        filters: filters.length ? filters.map((f) => ({ name: f.name, extensions: f.extensions })) : undefined,
    });
    if (!picked) throw new DOMException('User cancelled', 'AbortError');
    await grantScope(picked.replace(/[^/\\]+$/, ''));
    const bytes = await fsReadFile(picked);
    // Callers use .arrayBuffer()/.text()/.name, so hand back a real File.
    return new File([bytes], baseName(picked));
}

// ─── Reads ───

export function joinPath(...segments) {
    return segments.filter(Boolean).join('/').replace(/\\/g, '/');
}

export async function readBinary(path) {
    if (!_rootPath) throw new Error('No directory selected. Call pickDirectory() first.');
    const bytes = await fsReadFile(abs(_rootPath, path));
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export async function readText(path) {
    if (!_rootPath) throw new Error('No directory selected. Call pickDirectory() first.');
    return fsReadTextFile(abs(_rootPath, path));
}

/**
 * Read preferring the output tree during a "Save As" — a file the current save
 * pass just wrote (fresh .m/.o2 for NVM regen) only exists there.
 */
export async function readBinarySaved(path) {
    if (_outputPath) {
        try {
            const bytes = await fsReadFile(abs(_outputPath, path));
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        } catch {
            // Not in the output tree — fall back to the source project.
        }
    }
    return readBinary(path);
}

export async function fileExistsSaved(path) {
    if (_outputPath) {
        try {
            if (await fsExists(abs(_outputPath, path))) return true;
        } catch {
            // Fall through to the source project.
        }
    }
    return fileExists(path);
}

export async function fileExists(path) {
    if (!_rootPath) return false;
    try {
        return await fsExists(abs(_rootPath, path));
    } catch {
        return false;
    }
}

export async function listDir(path) {
    if (!_rootPath) throw new Error('No directory selected.');
    const entries = await fsReadDir(abs(_rootPath, path));
    return entries.map((e) => ({
        name: e.name,
        isDirectory: Boolean(e.isDirectory),
        isFile: Boolean(e.isFile),
    }));
}

// ─── Writes ───

/**
 * Native errors are plain strings; name the ones a user can act on, the way the
 * browser module translates NotAllowedError & co.
 */
function describeWriteError(err, path) {
    const msg = String(err?.message || err || '');
    if (/denied|permission/i.test(msg)) {
        return new Error(`No write permission for ${path}. Check the folder is not read-only.`);
    }
    if (/being used|sharing violation|locked|EBUSY/i.test(msg)) {
        return new Error(`${path} is locked by another program (game client or editor?) — close it and save again.`);
    }
    if (/no space|ENOSPC/i.test(msg)) {
        return new Error(`Not enough disk space to write ${path}.`);
    }
    return err instanceof Error ? err : new Error(`${path}: ${msg}`);
}

export async function writeBinary(path, data) {
    const root = writeRoot();
    if (!root) throw new Error('No directory selected.');
    try {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        await fsWriteFile(abs(root, path), bytes);
    } catch (err) {
        throw describeWriteError(err, path);
    }
}

export async function writeText(path, text) {
    const root = writeRoot();
    if (!root) throw new Error('No directory selected.');
    try {
        await fsWriteTextFile(abs(root, path), text);
    } catch (err) {
        throw describeWriteError(err, path);
    }
}

/** Does this directory already exist in the tree we WRITE to? */
export async function dirExistsForWrite(path) {
    const root = writeRoot();
    if (!root) return false;
    try {
        const target = abs(root, path);
        if (!(await fsExists(target))) return false;
        const info = await fsStat(target);
        return Boolean(info?.isDirectory);
    } catch {
        return false;
    }
}

export async function ensureDir(path) {
    const root = writeRoot();
    if (!root) throw new Error('No directory selected.');
    try {
        await fsMkdir(abs(root, path), { recursive: true });
    } catch (err) {
        throw describeWriteError(err, path);
    }
}
