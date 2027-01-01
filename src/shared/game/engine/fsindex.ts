// @ts-nocheck
/**
 * Pre-scans a directory tree and builds a lowercase path -> relative file path index.
 * Paths are relative to the root directory handle (File System Access API).
 * This completely avoids case-sensitivity issues.
 */
import { listDir, joinPath } from './fs';

export class FileSystemIndex {
    constructor() {
        // lowercasePath -> relative file path string
        // e.g. "data/res/bldg/china/cj_ferry/cj_ferry_buil.bsr" -> "Data/Res/Bldg/China/cj_ferry/cj_ferry_buil.bsr"
        this.files = new Map();
        this.fileCount = 0;
        this.dirCount = 0;
    }

    /**
     * Recursively scan a directory and index all files.
     * @param {string} dirPath - Absolute path to root directory to scan
     * @param {string} prefix - Current relative path prefix (for building index keys)
     * @param {function} onProgress - Progress callback (fileCount, dirCount)
     */
    async scan(dirPath, prefix = '', onProgress = null) {
        let entries;
        try {
            entries = await listDir(dirPath);
        } catch (err) {
            console.warn(`[FSIndex] Failed to list: ${prefix || '/'}`, err);
            return;
        }

        const subdirs = [];

        for (const entry of entries) {
            const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
            const absolutePath = joinPath(dirPath, entry.name);
            const lowerPath = relativePath.toLowerCase();

            if (entry.isFile) {
                this.files.set(lowerPath, absolutePath);
                this.fileCount++;
            } else if (entry.isDirectory) {
                this.dirCount++;
                subdirs.push({ relativePath, absolutePath });
            }
        }

        if (onProgress) {
            onProgress(this.fileCount, this.dirCount);
        }

        // Recurse into subdirectories
        for (const { relativePath, absolutePath } of subdirs) {
            await this.scan(absolutePath, relativePath, onProgress);
        }
    }

    /**
     * Get an absolute file path by its lowercase relative path.
     */
    get(path) {
        return this.files.get(path.toLowerCase()) || null;
    }

    /**
     * Check if a file exists.
     */
    has(path) {
        return this.files.has(path.toLowerCase());
    }

    /**
     * Find a file by its basename (filename only, e.g. "npc_ch_potion.bsr").
     * Returns the lowercase relative path key, or null.
     */
    findByBasename(filename) {
        const lower = filename.toLowerCase();
        for (const key of this.files.keys()) {
            if (key.endsWith('/' + lower) || key === lower) return key;
        }
        return null;
    }
}
