// @ts-nocheck
/**
 * ToolManager — central dispatch for editor tools.
 *
 * Each editor mode (object, terrain, water, navmesh, env) is a "tool"
 * that conforms to the EditorTool interface. The ToolManager wires the active
 * tool's callbacks into FlyControls and the render loop so only one tool
 * handles input at a time.
 *
 * @typedef {Object} EditorTool
 * @property {string} name
 * @property {function} enter
 * @property {function} exit
 * @property {function} update
 * @property {function} [onSelect]
 * @property {function} [onLeftClick]
 * @property {function} [onMiddleClick]
 * @property {function} [onDragStart]
 * @property {function} [onDrag]
 * @property {function} [onDragEnd]
 * @property {function} [onExtractInstance]
 * @property {function} [onKeyDown]
 * @property {function} [onKeyUp]
 */

export class ToolManager {
    /** @param {object} sceneCtx — createScene() return value */
    constructor(sceneCtx) {
        this._sceneCtx = sceneCtx;
        this._tools = new Map();
        /** @type {EditorTool|null} */
        this._active = null;
    }

    /** Register a tool. */
    register(tool) {
        this._tools.set(tool.name, tool);
    }

    /** @returns {EditorTool|null} */
    getActive() {
        return this._active;
    }

    /**
     * Switch to a different tool by name.
     * Calls exit() on the current tool, then enter() on the new one,
     * and re-wires FlyControls callbacks.
     */
    setActive(name) {
        const next = this._tools.get(name);
        if (!next) throw new Error(`Unknown tool: ${name}`);

        if (this._active && this._active !== next) this._active.exit();

        const wasAlreadyActive = this._active === next;
        this._active = next;
        this._wireCallbacks(next);
        if (!wasAlreadyActive) next.enter();
    }

    /** Deactivate the current tool without activating another.
     *  Used during legacy mode transitions (e.g., switching from object to terrain
     *  while terrain isn't a registered tool yet). */
    deactivate() {
        if (this._active) {
            this._active.exit();
            this._active = null;
        }
    }

    /** Per-frame update — delegate to active tool. */
    update(delta) {
        if (this._active) this._active.update(delta);
    }

    /** Keyboard down — delegate to active tool. */
    handleKeyDown(e) {
        if (this._active?.onKeyDown) this._active.onKeyDown(e);
    }

    /** Keyboard up — delegate to active tool. */
    handleKeyUp(e) {
        if (this._active?.onKeyUp) this._active.onKeyUp(e);
    }

    /** Wire a tool's optional callbacks into FlyControls. */
    _wireCallbacks(tool) {
        const fc = this._sceneCtx.flyControls;
        fc.onSelect = tool.onSelect || null;
        fc.onLeftClick = tool.onLeftClick || null;
        fc.onMiddleClick = tool.onMiddleClick || null;
        fc.onDragStart = tool.onDragStart || null;
        fc.onDrag = tool.onDrag || null;
        fc.onDragEnd = tool.onDragEnd || null;
        fc.onExtractInstance = tool.onExtractInstance || null;
    }
}
