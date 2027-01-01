// @ts-nocheck
/**
 * Undo/Redo manager for the map editor.
 *
 * Uses Command Pattern: each action stores enough data to undo AND redo.
 * Continuous operations (brush strokes) are batched into a single action
 * via beginAction() / commitAction().
 */

const MAX_HISTORY = 50;

/**
 * Byte budget for everything the undo history holds alive.
 *
 * A count-only cap is not a memory cap: one brush stroke snapshots a
 * Float32Array of heights (or a Uint16Array of texture IDs) per touched
 * region, twice (before + after). With a large load radius that is tens of
 * megabytes per stroke, and 50 of those is enough to push the tab into
 * out-of-memory territory — where it stops behaving like a program with a
 * bug and starts behaving randomly. So the stack is bounded by bytes too,
 * and a few huge strokes simply mean a shorter history.
 */
const MAX_HISTORY_BYTES = 192 * 1024 * 1024;

/** Sum the byte size of every typed array reachable in a snapshot map. */
function estimateSnapshotBytes(snapshots) {
    if (!snapshots) return 0;
    let bytes = 0;
    for (const snap of snapshots.values()) {
        for (const value of Object.values(snap)) {
            if (ArrayBuffer.isView(value)) bytes += value.byteLength;
            else if (value instanceof Set) bytes += value.size * 8;
        }
    }
    return bytes;
}

class UndoManager {
    constructor() {
        this._undoStack = [];
        this._redoStack = [];
        this._pending = null; // in-progress action (brush stroke)
        this._onChange = null;
        this._bytes = 0;
    }

    /** Approximate bytes currently held by undo + redo snapshots. */
    get historyBytes() {
        return this._bytes;
    }

    /** Drop oldest undo entries until both the count and byte caps hold. */
    _enforceLimits() {
        while (this._undoStack.length > MAX_HISTORY) {
            this._bytes -= this._undoStack.shift().bytes || 0;
        }
        // Never evict the only action left: a user who just made one enormous
        // edit still expects a single Ctrl+Z to work.
        while (this._bytes > MAX_HISTORY_BYTES && this._undoStack.length > 1) {
            this._bytes -= this._undoStack.shift().bytes || 0;
        }
        if (this._bytes < 0) this._bytes = 0;
    }

    _dropRedo() {
        for (const action of this._redoStack) this._bytes -= action.bytes || 0;
        this._redoStack.length = 0;
        if (this._bytes < 0) this._bytes = 0;
    }

    /** Set callback for stack changes (update UI) */
    set onChange(fn) {
        this._onChange = fn;
    }

    get canUndo() {
        return this._undoStack.length > 0;
    }
    get canRedo() {
        return this._redoStack.length > 0;
    }
    get undoCount() {
        return this._undoStack.length;
    }
    get redoCount() {
        return this._redoStack.length;
    }

    /**
     * Push a complete action (single-shot operations).
     * @param {string} label - Human-readable description
     * @param {Function} undoFn - Called to undo
     * @param {Function} redoFn - Called to redo
     */
    push(label, undoFn, redoFn) {
        this._undoStack.push({ label, undo: undoFn, redo: redoFn, bytes: 0 });
        this._dropRedo(); // clear redo on new action
        this._enforceLimits();
        this._notify();
    }

    /**
     * Begin a multi-step action (e.g. brush stroke).
     * Call commitAction() when done, or cancelAction() to discard.
     */
    beginAction(label) {
        this._pending = { label, snapshots: new Map() };
    }

    /**
     * True when the pending action already holds a snapshot for `key`.
     * Callers check this before building a snapshot, so a brush that is
     * re-scanned every frame doesn't pay for copies it will throw away.
     */
    hasSnapshot(key) {
        return Boolean(this._pending?.snapshots.has(key));
    }

    /** Store a snapshot for a key (only first time per key per action). */
    snapshot(key, data) {
        if (!this._pending) return;
        if (!this._pending.snapshots.has(key)) {
            this._pending.snapshots.set(key, data);
        }
    }

    /** Commit the pending action with a "current state" capturer. */
    commitAction(captureCurrentFn) {
        if (!this._pending || this._pending.snapshots.size === 0) {
            this._pending = null;
            return;
        }

        const { label, snapshots } = this._pending;
        const before = new Map(snapshots);
        const after = captureCurrentFn(before);

        const bytes = estimateSnapshotBytes(before) + estimateSnapshotBytes(after);
        this._undoStack.push({
            label,
            undo: () => this._restoreSnapshots(before),
            redo: () => this._restoreSnapshots(after),
            bytes,
        });
        this._bytes += bytes;
        this._dropRedo();
        this._enforceLimits();
        this._pending = null;
        this._notify();
    }

    cancelAction() {
        this._pending = null;
    }

    /** Undo last action */
    undo() {
        const action = this._undoStack.pop();
        if (!action) return null;
        action.undo();
        this._redoStack.push(action);
        this._notify();
        return action.label;
    }

    /** Redo last undone action */
    redo() {
        const action = this._redoStack.pop();
        if (!action) return null;
        action.redo();
        this._undoStack.push(action);
        this._notify();
        return action.label;
    }

    /** Clear all history */
    clear() {
        this._undoStack.length = 0;
        this._redoStack.length = 0;
        this._pending = null;
        this._bytes = 0;
        this._notify();
    }

    _restoreSnapshots(snapshots) {
        // Subclasses or external code should set this
        if (this._restoreFn) this._restoreFn(snapshots);
    }

    /** Set the function that restores snapshots */
    set restoreFn(fn) {
        this._restoreFn = fn;
    }

    _notify() {
        if (this._onChange) this._onChange();
    }
}

export const undoManager = new UndoManager();
