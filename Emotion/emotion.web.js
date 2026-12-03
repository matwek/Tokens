const EMOTION_ASSEMBLY = "Emotion.Web";

let emotion = null;
let mouseX = 0;
let mouseY = 0;
let loopStopped = false;

// Touch is reported to the engine as the left mouse button. Browsers also emulate mouse events after a touch,
// which would press the button a second time, so mouse events are ignored for a while after any touch.
const TOUCH_MOUSE_SUPPRESS_MS = 1000;
let lastTouchTime = -Infinity;
let touchPointerId = -1;
// A lifted finger leaves no cursor behind - move the pointer away once the release has been processed,
// otherwise whatever was last touched stays in its hover state.
let clearPointerAfterFrame = false;

// The canvas is rendered at physical pixels (CSS pixels times the device pixel ratio), otherwise high density
// screens (phones are 2x-3x) upscale a low resolution image and everything looks blurry.
// Capped, as there is no visible gain past 3x and every pixel costs fill rate and memory.
const MAX_PIXEL_RATIO = 3;
let pixelRatio = 1;

function setPointerFromEvent(e) {
    mouseX = e.clientX * pixelRatio;
    mouseY = e.clientY * pixelRatio;
}

// Shown over the game when it can't run or stopped running - players on phones can't see the console.
function showFatalError(message, detail) {
    loopStopped = true;
    if (detail) console.error(message, detail);
    if (document.getElementById("emotion-fatal-error")) return;

    const overlay = document.createElement("div");
    overlay.id = "emotion-fatal-error";
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;" +
        "padding:24px;box-sizing:border-box;background:#000;color:#fff;font:18px/1.4 system-ui,-apple-system,sans-serif;" +
        "text-align:center;cursor:pointer;touch-action:manipulation;";
    overlay.textContent = message + "\n\nTap to reload.";
    overlay.style.whiteSpace = "pre-line";
    overlay.addEventListener("pointerup", () => globalThis.location.reload());
    document.body.appendChild(overlay);
}

function bytesToFloat32(data) {
    return new Float32Array(Blazor.runtime.Module.HEAPU8.buffer, data._pointer, data._length / 4);
}

function bytesToUint8(data) {
    return new Uint8Array(Blazor.runtime.Module.HEAPU8.buffer, data._pointer, data._length);
}

function bytesToUint16(data) {
    return new Uint16Array(Blazor.runtime.Module.HEAPU8.buffer, data._pointer, data._length / 2);
}

function intsToInt32(data) {
    return new Int32Array(Blazor.runtime.Module.HEAPU8.buffer, data._pointer, data._length / 4);
}

function intsToUint32(data) {
    return new Uint32Array(Blazor.runtime.Module.HEAPU8.buffer, data._pointer, data._length / 4);
}

const keyMap = {
    " ": 32,
    "'": 39,
    ",": 44,
    "-": 45,
    ".": 46,
    "/": 47,
    "0": 48,
    "1": 49,
    "2": 50,
    "3": 51,
    "4": 52,
    "5": 53,
    "6": 54,
    "7": 55,
    "8": 56,
    "9": 57,
    ";": 59,
    "=": 61,
    a: 65,
    b: 66,
    c: 67,
    d: 68,
    e: 69,
    f: 70,
    g: 71,
    h: 72,
    i: 73,
    j: 74,
    k: 75,
    l: 76,
    m: 77,
    n: 78,
    o: 79,
    p: 80,
    q: 81,
    r: 82,
    s: 83,
    t: 84,
    u: 85,
    v: 86,
    w: 87,
    x: 88,
    y: 89,
    z: 90,
    "[": 91,
    "\\": 92,
    "]": 93,
    "`": 96,
    Escape: 256,
    Enter: 257,
    Tab: 258,
    Backspace: 259,
    Insert: 260,
    Delete: 261,
    ArrowRight: 262,
    ArrowLeft: 263,
    ArrowDown: 264,
    ArrowUp: 265,
    PageUp: 266,
    PageDown: 267,
    Home: 268,
    End: 269,
    CapsLock: 280,
    ScrollLock: 281,
    NumLock: 282,
    PrintScreen: 283,
    Pause: 284,
    F1: 290,
    F2: 291,
    F3: 292,
    F4: 293,
    F5: 294,
    F6: 295,
    F7: 296,
    F8: 297,
    F9: 298,
    F10: 299,
    F11: 300,
    F12: 301,
    F13: 302,
    F14: 303,
    F15: 304,
    F16: 305,
    F17: 306,
    F18: 307,
    F19: 308,
    F20: 309,
    F21: 310,
    F22: 311,
    F23: 312,
    F24: 313,
    F25: 314,
    Numpad0: 320,
    Numpad1: 321,
    Numpad2: 322,
    Numpad3: 323,
    Numpad4: 324,
    Numpad5: 325,
    Numpad6: 326,
    Numpad7: 327,
    Numpad8: 328,
    Numpad9: 329,
    NumpadDecimal: 330,
    NumpadDivide: 331,
    NumpadMultiply: 332,
    NumpadSubtract: 333,
    NumpadAdd: 334,
    NumpadEnter: 335,
    NumpadEqual: 336,
    ShiftLeft: 340,
    ControlLeft: 341,
    AltLeft: 342,
    LeftSuper: 343,
    ShiftRight: 344,
    RightControl: 345,
    AltRight: 346,
    SuperRight: 347,
    Meta: 348
};

async function gameLoop() {
    if (!emotion || loopStopped) return;

    // Only clear for a release that happened before this frame started, so the frame sees where it was released.
    const clearPointer = clearPointerAfterFrame;
    clearPointerAfterFrame = false;

    let ticked = false;
    try {
        ticked = await DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebRunLoop", mouseX, mouseY);
    } catch (error) {
        showFatalError("Something went wrong and the game stopped.", error);
        return;
    }
    if (loopStopped) return;

    // Input is only processed by engine ticks, and a frame can run none (fixed tick rate, faster display).
    // Keep the release position until a tick has seen it, or the release would be handled with the pointer already gone.
    if (clearPointer && !ticked) {
        clearPointerAfterFrame = true;
    } else if (clearPointer && touchPointerId === -1) {
        mouseX = -1;
        mouseY = -1;
    }

    globalThis.requestAnimationFrame(gameLoop);
}

function onResize() {
    if (!emotion || !emotion.canvas) return;

    // Zooming the page or moving to another monitor changes the ratio, and both come with a resize event.
    pixelRatio = Math.min(Math.max(globalThis.devicePixelRatio || 1, 1), MAX_PIXEL_RATIO);
    emotion.canvas.width = Math.round(globalThis.innerWidth * pixelRatio);
    emotion.canvas.height = Math.round(globalThis.innerHeight * pixelRatio);
    DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebSetSize", emotion.canvas.width, emotion.canvas.height);
}

function onKeyDown(e) {
    DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebKeyDown", keyMap[e.code] || keyMap[e.key] || -1);
    e.stopPropagation();
    e.preventDefault();
}

function onKeyUp(e) {
    DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebKeyUp", keyMap[e.code] || keyMap[e.key] || -1);
    e.stopPropagation();
    e.preventDefault();
}

function toEmotionMouseButton(button) {
    if (button === 0) return 1;
    if (button === 1) return 3;
    if (button === 3) return 5;
    return button;
}

function isEmulatedMouseEvent() {
    return performance.now() - lastTouchTime < TOUCH_MOUSE_SUPPRESS_MS;
}

function onMouseDown(e) {
    if (isEmulatedMouseEvent()) return;
    setPointerFromEvent(e);
    DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebMouseKeyDown", toEmotionMouseButton(e.button), mouseX, mouseY);
    e.stopPropagation();
    e.preventDefault();
    if (e.currentTarget) e.currentTarget.focus();
}

function onMouseUp(e) {
    if (isEmulatedMouseEvent()) return;
    setPointerFromEvent(e);
    DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebMouseKeyUp", toEmotionMouseButton(e.button), mouseX, mouseY);
    e.stopPropagation();
    e.preventDefault();
}

function onMouseMove(e) {
    if (isEmulatedMouseEvent()) return;
    setPointerFromEvent(e);
}

// Touch and pen go through pointer events (mouse keeps the mouse events above, so multi-button presses still work).
// Only the first finger down drives the pointer, the rest are ignored until it lifts.
function isTouchPointer(e) {
    return e.pointerType === "touch" || e.pointerType === "pen";
}

function onPointerDown(e) {
    if (!isTouchPointer(e)) return;
    lastTouchTime = performance.now();
    e.preventDefault();
    if (touchPointerId !== -1) return;

    touchPointerId = e.pointerId;
    // The position has to be known before the press, as there is no hover on touch.
    setPointerFromEvent(e);
    DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebMouseKeyDown", toEmotionMouseButton(0), mouseX, mouseY);
}

function onPointerMove(e) {
    if (!isTouchPointer(e)) return;
    lastTouchTime = performance.now();
    if (e.pointerId !== touchPointerId) return;

    setPointerFromEvent(e);
    e.preventDefault();
}

function onPointerUp(e) {
    if (!isTouchPointer(e)) return;
    lastTouchTime = performance.now();
    e.preventDefault();
    if (e.pointerId !== touchPointerId) return;

    touchPointerId = -1;
    // A cancel (the browser or OS took the touch away) releases off-screen, so it doesn't click or drop anything.
    if (e.type === "pointerup") {
        setPointerFromEvent(e);
    } else {
        mouseX = -1;
        mouseY = -1;
    }
    DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebMouseKeyUp", toEmotionMouseButton(0), mouseX, mouseY);
    clearPointerAfterFrame = true;
}

export function initJavascript() {
    const canvasContainer = document.getElementById("container");
    const canvases = canvasContainer ? canvasContainer.getElementsByTagName("canvas") : [];
    const canvas = canvases.length ? canvases[0] : null;
    const gl = canvas ? canvas.getContext("webgl2") : null;

    emotion = {
        canvas,
        gl
    };

    globalThis.Emotion = emotion;

    // WebGL2 is missing on old browsers (iOS before 15), when the GPU is blocklisted, or with hardening such as iOS Lockdown Mode.
    if (!gl) {
        showFatalError(canvas
            ? "This browser or device can't run the game (WebGL 2 is not available)."
            : "The game failed to start (no canvas).");
        throw new Error("Emotion: WebGL 2 context unavailable.");
    }

    // Mobile browsers drop the GL context of background tabs under memory pressure, which loses every texture and buffer.
    // Recreating those isn't supported, so reload once the browser gives a context back - saves live in localStorage.
    canvas.addEventListener("webglcontextlost", e => {
        e.preventDefault(); // Required for the browser to ever restore it.
        loopStopped = true;
        console.warn("Emotion: WebGL context lost.");
        // A visible page losing its context is unusual, give the player a way out in case it's never restored.
        if (document.visibilityState === "visible")
            setTimeout(() => showFatalError("The graphics device was reset."), 2000);
    });
    canvas.addEventListener("webglcontextrestored", () => globalThis.location.reload());

    // Hidden pages stop getting animation frames, report it so the engine can treat it like an unfocused window.
    document.addEventListener("visibilitychange", () => {
        const visible = document.visibilityState === "visible";
        // Whatever was held is released by the engine, and the pointer goes off-screen so that release doesn't
        // click or drop anything. A touch in progress won't get its end event either.
        if (!visible) {
            touchPointerId = -1;
            mouseX = -1;
            mouseY = -1;
        }
        DotNet.invokeMethodAsync(EMOTION_ASSEMBLY, "EmotionWebFocusChanged", visible);
    });

    // Safari's own pinch gesture events, older versions zoom through them regardless of touch-action.
    for (const gestureEvent of ["gesturestart", "gesturechange", "gestureend"])
        document.addEventListener(gestureEvent, e => e.preventDefault(), { passive: false });
    document.addEventListener("contextmenu", e => e.preventDefault());
    globalThis.addEventListener("resize", onResize);
    globalThis.addEventListener("keydown", onKeyDown, true);
    globalThis.addEventListener("keyup", onKeyUp, true);
    globalThis.addEventListener("mousemove", onMouseMove);
    globalThis.addEventListener("mousedown", onMouseDown);
    globalThis.addEventListener("mouseup", onMouseUp);
    globalThis.addEventListener("pointerdown", onPointerDown, { passive: false });
    globalThis.addEventListener("pointermove", onPointerMove, { passive: false });
    globalThis.addEventListener("pointerup", onPointerUp, { passive: false });
    globalThis.addEventListener("pointercancel", onPointerUp, { passive: false });

    // Without these the browser treats touches on the canvas as scrolling, pinch zoom, pull-to-refresh,
    // text selection and long-press menus instead of passing them to the game.
    if (canvas) {
        const touchSurfaces = [canvas, canvasContainer, document.body, document.documentElement];
        for (const element of touchSurfaces) {
            element.style.touchAction = "none";
            element.style.overscrollBehavior = "none";
            element.style.userSelect = "none";
            element.style.webkitUserSelect = "none";
            element.style.webkitTouchCallout = "none";
            element.style.webkitTapHighlightColor = "transparent";
        }
    }
    onResize();
    globalThis.requestAnimationFrame(gameLoop);
}

export function getHostSize() {
    return [emotion.canvas.width, emotion.canvas.height];
}

export function isPageVisible() {
    return document.visibilityState === "visible";
}

export function getMousePos() {
    return [mouseX, mouseY];
}

// localStorage can be missing or throw (disabled storage, some private browsing modes, quota exceeded).
export function storageGetItem(key) {
    try {
        return globalThis.localStorage.getItem(key);
    } catch {
        return null;
    }
}

export function storageSetItem(key, value) {
    try {
        globalThis.localStorage.setItem(key, value);
        return true;
    } catch (e) {
        console.error("localStorage write failed", key, e);
        return false;
    }
}

export function storageGetKeys(prefix) {
    const keys = [];
    try {
        const storage = globalThis.localStorage;
        for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            if (key !== null && key.startsWith(prefix)) keys.push(key);
        }
    } catch {
    }
    return keys;
}

export function glGetError() {
    return emotion.gl.getError();
}

export function glGet(id) {
    let value = emotion.gl.getParameter(id);
    if (value === undefined || value === null) value = 0;

    if (typeof value === "string") return [0];

    if (id === 0x8895 || id === 0x8894) {
        for (let i = 0; i < gBuffers.length; i++) {
            if (gBuffers[i] === value) {
                value = i + 1;
                break;
            }
        }
    }

    if (id === 0x8069) {
        for (let i = 0; i < gTextures.length; i++) {
            if (gTextures[i] === value) {
                value = i + 1;
                break;
            }
        }
    }

    if (typeof value === "number") return [value];
    if (typeof value === "boolean") return [value ? 1 : 0];
    return Array.from(value);
}

export function glGetFloatString(id) {
    let value = emotion.gl.getParameter(id);
    if (value === undefined || value === null) return "";
    if (typeof value === "number") return value.toString();
    return Array.from(value).join(",");
}

export function glGetStringParameter(id) {
    const value = emotion.gl.getParameter(id);
    return value === undefined || value === null ? "" : value.toString();
}

export function getGlExtensions() {
    const extensions = emotion.gl.getSupportedExtensions();
    return extensions ? extensions.join(" ") : "";
}

const gBuffers = [];
gBuffers[-1] = null;

export function glGenBuffers(count) {
    const buffers = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
        const newBuffer = emotion.gl.createBuffer();
        gBuffers.push(newBuffer);
        buffers[i] = gBuffers.length;
    }
    return Array.from(buffers);
}

export function glBindBuffer(target, bufferId) {
    const buffer = bufferId < 1 ? null : gBuffers[bufferId - 1];
    emotion.gl.bindBuffer(target, buffer);
}

export function glBindBufferBase(target, index, bufferId) {
    const buffer = bufferId < 1 ? null : gBuffers[bufferId - 1];
    emotion.gl.bindBufferBase(target, index, buffer);
}

export function glDeleteBuffer(bufferId) {
    if (bufferId < 1) return;
    emotion.gl.deleteBuffer(gBuffers[bufferId - 1]);
    gBuffers[bufferId - 1] = null;
}

export function glBufferDataEmpty(target, size, usage) {
    emotion.gl.bufferData(target, size, usage);
}

export function glBufferDataBytes(target, data, usage) {
    emotion.gl.bufferData(target, bytesToUint8(data), usage);
}

export function glBufferSubDataBytes(target, offset, data) {
    emotion.gl.bufferSubData(target, offset, bytesToUint8(data));
}

export function glClear(mask) {
    emotion.gl.clear(mask);
}

export function glClearColor(r, g, b, a) {
    emotion.gl.clearColor(r, g, b, a);
}

export function glColorMask(r, g, b, a) {
    emotion.gl.colorMask(r, g, b, a);
}

export function glEnable(feature) {
    emotion.gl.enable(feature);
}

export function glDepthFunc(id) {
    emotion.gl.depthFunc(id);
}

export function glDisable(feature) {
    emotion.gl.disable(feature);
}

export function glStencilMask(maskType) {
    emotion.gl.stencilMask(maskType);
}

export function glStencilFunc(func, rev, mask) {
    emotion.gl.stencilFunc(func, rev, mask);
}

export function glStencilOp(fail, zfail, pass) {
    emotion.gl.stencilOp(fail, zfail, pass);
}

export function glBlendFuncSeparate(srcRgb, dstRgb, srcAlpha, dstAlpha) {
    emotion.gl.blendFuncSeparate(srcRgb, dstRgb, srcAlpha, dstAlpha);
}

export function glBlendFunc(src, dst) {
    emotion.gl.blendFunc(src, dst);
}

export function glBlendEquation(mode) {
    emotion.gl.blendEquation(mode);
}

export function glPixelStorei(param, value) {
    emotion.gl.pixelStorei(param, value);
}

export function glFlush() {
    emotion.gl.flush();
}

export function glViewport(x, y, width, height) {
    emotion.gl.viewport(x, y, width, height);
}

export function glScissor(x, y, width, height) {
    emotion.gl.scissor(x, y, width, height);
}

const gShaders = [];
gShaders[-1] = null;

export function glCreateShader(type) {
    const shader = emotion.gl.createShader(type);
    gShaders.push(shader);
    return gShaders.length;
}

export function glDeleteShader(shaderId) {
    const shader = gShaders[shaderId - 1];
    emotion.gl.deleteShader(shader);
    gShaders[shaderId - 1] = null;
}

export function glShaderSource(shaderId, source) {
    emotion.gl.shaderSource(gShaders[shaderId - 1], source);
}

export function glCompileShader(shaderId) {
    emotion.gl.compileShader(gShaders[shaderId - 1]);
}

export function glGetShaderParam(shaderId, param) {
    let value = emotion.gl.getShaderParameter(gShaders[shaderId - 1], param);
    if (value === null) return [0];
    if (typeof value === "number") return [value];
    if (typeof value === "boolean") return [value ? 1 : 0];
    return Array.from(value);
}

export function glGetShaderInfo(shaderId) {
    return emotion.gl.getShaderInfoLog(gShaders[shaderId - 1]) || "";
}

const gPrograms = [];
gPrograms[-1] = null;

export function glCreateProgram() {
    const program = emotion.gl.createProgram();
    gPrograms.push(program);
    return gPrograms.length;
}

export function glDeleteProgram(programId) {
    if (programId < 1) return;
    emotion.gl.deleteProgram(gPrograms[programId - 1]);
    gPrograms[programId - 1] = null;
}

export function glUseProgram(programId) {
    emotion.gl.useProgram(gPrograms[programId - 1]);
}

export function glAttachShader(programId, shaderId) {
    emotion.gl.attachShader(gPrograms[programId - 1], gShaders[shaderId - 1]);
}

export function glBindAttribLocation(programId, index, name) {
    emotion.gl.bindAttribLocation(gPrograms[programId - 1], index, name);
}

export function glLinkProgram(programId) {
    emotion.gl.linkProgram(gPrograms[programId - 1]);
}

export function glGetProgramInfo(programId) {
    return emotion.gl.getProgramInfoLog(gPrograms[programId - 1]) || "";
}

export function glGetProgramParam(programId, param) {
    let value = emotion.gl.getProgramParameter(gPrograms[programId - 1], param);
    if (value === null) return [0];
    if (typeof value === "number") return [value];
    if (typeof value === "boolean") return [value ? 1 : 0];
    return Array.from(value);
}

const gShaderUniformLocations = [];
gShaderUniformLocations[-1] = null;
const gShaderUniformLocationToString = [];

export function glGetUniformLoc(programId, name) {
    const programIdx = programId - 1;
    const location = emotion.gl.getUniformLocation(gPrograms[programIdx], name);
    if (location === null) return -1;

    for (let i = 0; i < gShaderUniformLocations.length; i++) {
        if (gShaderUniformLocations[i] === location) return i + 1;
    }

    gShaderUniformLocations.push(location);
    gShaderUniformLocationToString.push(`[${programIdx}] ${name}`);
    return gShaderUniformLocations.length;
}

export function glUniformIntArray(locationId, count, data) {
    const location = gShaderUniformLocations[locationId - 1];
    emotion.gl.uniform1iv(location, intsToInt32(data));
}

export function glUniformInt(locationId, value) {
    emotion.gl.uniform1i(gShaderUniformLocations[locationId - 1], value);
}

export function glUniformFloat(locationId, value) {
    emotion.gl.uniform1f(gShaderUniformLocations[locationId - 1], value);
}

export function glUniformFloat2(locationId, value, value2) {
    emotion.gl.uniform2f(gShaderUniformLocations[locationId - 1], value, value2);
}

export function glUniformFloat3(locationId, value, value2, value3) {
    emotion.gl.uniform3f(gShaderUniformLocations[locationId - 1], value, value2, value3);
}

export function glUniformFloat4(locationId, value, value2, value3, value4) {
    emotion.gl.uniform4f(gShaderUniformLocations[locationId - 1], value, value2, value3, value4);
}

export function glUniformFloatArray(locationId, count, data) {
    emotion.gl.uniform1fv(gShaderUniformLocations[locationId - 1], bytesToFloat32(data));
}

export function glUniformMultiFloatArray(locationId, componentCount, arrayLength, data) {
    const uploadData = bytesToFloat32(data);
    const location = gShaderUniformLocations[locationId - 1];
    if (componentCount === 2) emotion.gl.uniform2fv(location, uploadData);
    else if (componentCount === 3) emotion.gl.uniform3fv(location, uploadData);
    else if (componentCount === 4) emotion.gl.uniform4fv(location, uploadData);
}

export function glUniformMatrix(locationId, componentCount, arrayLength, data, transpose) {
    emotion.gl.uniformMatrix4fv(gShaderUniformLocations[locationId - 1], transpose, bytesToFloat32(data));
}

export function glGetUniformBlockIndex(programId, name) {
    return emotion.gl.getUniformBlockIndex(gPrograms[programId - 1], name);
}

export function glUniformBlockBinding(programId, blockIndex, blockBinding) {
    emotion.gl.uniformBlockBinding(gPrograms[programId - 1], blockIndex, blockBinding);
}

const gFramebuffers = [];
gFramebuffers[-1] = null;

export function glGenFramebuffers(count) {
    const buffers = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
        const newBuffer = emotion.gl.createFramebuffer();
        gFramebuffers.push(newBuffer);
        buffers[i] = gFramebuffers.length;
    }
    return Array.from(buffers);
}

export function glBindFramebuffer(target, bufferId) {
    const frameBuffer = bufferId < 1 ? null : gFramebuffers[bufferId - 1];
    emotion.gl.bindFramebuffer(target, frameBuffer);
}

export function glDeleteFramebuffer(bufferId) {
    if (bufferId < 1) return;
    emotion.gl.deleteFramebuffer(gFramebuffers[bufferId - 1]);
    gFramebuffers[bufferId - 1] = null;
}

export function glFramebufferTexture2D(target, attachment, textarget, texture, level) {
    const textureObject = texture < 1 ? null : gTextures[texture - 1];
    emotion.gl.framebufferTexture2D(target, attachment, textarget, textureObject, level);
}

export function glDrawBuffers(data) {
    emotion.gl.drawBuffers(data);
}

export function glCheckFramebufferStatus(target) {
    return emotion.gl.checkFramebufferStatus(target);
}

const gVertexArrays = [];
gVertexArrays[-1] = null;

export function glGenVertexArrays(count) {
    const buffers = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
        const newBuffer = emotion.gl.createVertexArray();
        gVertexArrays.push(newBuffer);
        buffers[i] = gVertexArrays.length;
    }
    return Array.from(buffers);
}

export function glBindVertexArray(bufferId) {
    const buffer = bufferId < 1 ? null : gVertexArrays[bufferId - 1];
    emotion.gl.bindVertexArray(buffer);
}

export function glDeleteVertexArray(bufferId) {
    if (bufferId < 1) return;
    emotion.gl.deleteVertexArray(gVertexArrays[bufferId - 1]);
    gVertexArrays[bufferId - 1] = null;
}

export function glVertexAttribIPointer(index, size, type, stride, offset) {
    emotion.gl.vertexAttribIPointer(index, size, type, stride, offset);
}

export function glVertexAttribDivisor(index, divisor) {
    emotion.gl.vertexAttribDivisor(index, divisor);
}

export function glDrawArraysInstanced(mode, first, count, instanceCount) {
    emotion.gl.drawArraysInstanced(mode, first, count, instanceCount);
}

export function glEnableVertexAttribArray(attribId) {
    emotion.gl.enableVertexAttribArray(attribId);
}

export function glVertexAttribPointer(index, size, type, normalized, stride, offset) {
    emotion.gl.vertexAttribPointer(index, size, type, normalized, stride, offset);
}

export function glDrawElements(mode, count, type, offset) {
    emotion.gl.drawElements(mode, count, type, offset);
}

export function glDrawArrays(mode, first, count) {
    emotion.gl.drawArrays(mode, first, count);
}

const gTextures = [];
gTextures[-1] = null;

export function glGenTextures(count) {
    const textures = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
        const newBuffer = emotion.gl.createTexture();
        gTextures.push(newBuffer);
        textures[i] = gTextures.length;
    }
    return Array.from(textures);
}

export function glDeleteTexture(textureId) {
    const texture = gTextures[textureId - 1];
    emotion.gl.deleteTexture(texture);
    gTextures[textureId - 1] = null;
}

export function glBindTexture(target, textureId) {
    const texture = textureId < 1 ? null : gTextures[textureId - 1];
    emotion.gl.bindTexture(target, texture);
}

// Sampler objects aren't created by the engine - only unbinding (id 0) is supported.
export function glBindSampler(unit, samplerId) {
    emotion.gl.bindSampler(unit, null);
}

export function glActiveTexture(textureSlot) {
    emotion.gl.activeTexture(textureSlot);
}

export function glUploadTexture2DEmpty(target, level, internalFormat, width, height, border, format, type) {
    emotion.gl.texImage2D(target, level, internalFormat, width, height, border, format, type, null);
}

export function glUploadTexture2DBytes(target, level, internalFormat, width, height, border, format, type, data) {
    emotion.gl.texImage2D(target, level, internalFormat, width, height, border, format, type, bytesToUint8(data));
}

export function glUploadTexture2DInts(target, level, internalFormat, width, height, border, format, type, data) {
    emotion.gl.texImage2D(target, level, internalFormat, width, height, border, format, type, intsToUint32(data));
}

export function glUploadTexture2DFloats(target, level, internalFormat, width, height, border, format, type, data) {
    emotion.gl.texImage2D(target, level, internalFormat, width, height, border, format, type, bytesToFloat32(data));
}

// WebGL requires a Uint16Array for HALF_FLOAT and (UNSIGNED_)SHORT pixel types.
export function glUploadTexture2DShorts(target, level, internalFormat, width, height, border, format, type, data) {
    emotion.gl.texImage2D(target, level, internalFormat, width, height, border, format, type, bytesToUint16(data));
}

export function glTexSubImage2DShorts(target, level, xOffset, yOffset, width, height, format, type, data) {
    emotion.gl.texSubImage2D(target, level, xOffset, yOffset, width, height, format, type, bytesToUint16(data));
}

export function glTexSubImage2DBytes(target, level, xOffset, yOffset, width, height, format, type, data) {
    emotion.gl.texSubImage2D(target, level, xOffset, yOffset, width, height, format, type, bytesToUint8(data));
}

export function glTexSubImage2DInts(target, level, xOffset, yOffset, width, height, format, type, data) {
    emotion.gl.texSubImage2D(target, level, xOffset, yOffset, width, height, format, type, intsToUint32(data));
}

export function glTexSubImage2DFloats(target, level, xOffset, yOffset, width, height, format, type, data) {
    emotion.gl.texSubImage2D(target, level, xOffset, yOffset, width, height, format, type, bytesToFloat32(data));
}

export function glTextureParameteri(target, param, value) {
    if (param >= 0x8E42 && param <= 0x8E45) return;
    emotion.gl.texParameteri(target, param, value);
}

const gRenderbuffers = [];
gRenderbuffers[-1] = null;

export function glGenRenderbuffers(count) {
    const buffers = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
        const newBuffer = emotion.gl.createRenderbuffer();
        gRenderbuffers.push(newBuffer);
        buffers[i] = gRenderbuffers.length;
    }
    return Array.from(buffers);
}

export function glBindRenderbuffer(target, bufferId) {
    const renderBuffer = bufferId < 1 ? null : gRenderbuffers[bufferId - 1];
    emotion.gl.bindRenderbuffer(target, renderBuffer);
}

export function glRenderbufferStorage(target, format, width, height) {
    emotion.gl.renderbufferStorage(target, format, width, height);
}

export function glFramebufferRenderbuffer(target, attachment, renderbufferTarget, renderbufferId) {
    emotion.gl.framebufferRenderbuffer(target, attachment, renderbufferTarget, gRenderbuffers[renderbufferId - 1]);
}
