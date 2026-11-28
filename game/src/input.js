// Keyboard and mouse intent. WASD walks, Space hops, Shift sprints, F flips gravity, 1-6 (or the
// wheel) picks a block, M mutes, R restarts and Esc pauses. The canvas takes pointer lock on click,
// so the mouse turns the view and its two buttons mine and place while held.
//
// Raw input is collected between frames as booleans and counters; frame() turns it into one intent
// object and consumes the one-shot presses, so nothing is missed or applied twice.

const MOVE_KEYS = {
  KeyW: [0, 1],
  KeyS: [0, -1],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};
const NUMBER_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'];

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.sprintHeld = false;
    this.mineHeld = false;
    this.placeHeld = false;
    this.lookX = 0;
    this.lookY = 0;
    this.flipQueued = false;
    this.selectQueued = -1;
    this.selectDelta = 0;
    this.restartQueued = false;
    this.muteQueued = false;
    this.locked = false;
    this.onLockChange = null;
    this.onPause = null;
    this.onBlur = null;

    window.addEventListener('keydown', (event) => this.keyDown(event));
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
      // Shift is tracked outside the key set; without this the walker would sprint for the rest of
      // the run after the first tap.
      if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') this.sprintHeld = false;
    });
    window.addEventListener('blur', () => {
      this.clearHeld();
      this.onBlur?.();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      this.lookX = 0;
      this.lookY = 0;
      this.clearHeld();
      this.onLockChange?.(this.locked);
    });
    canvas.addEventListener('mousedown', (event) => {
      if (!this.locked) {
        this.requestLock();
        return;
      }
      if (event.button === 0) this.mineHeld = true;
      if (event.button === 2) this.placeHeld = true;
    });
    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.mineHeld = false;
      if (event.button === 2) this.placeHeld = false;
    });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    // A wheel notch reaches for the next block, and wraps at the end of the satchel.
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      if (!this.locked) return;
      this.selectDelta += event.deltaY > 0 ? 1 : -1;
    }, { passive: false });
    window.addEventListener('mousemove', (event) => {
      if (!this.locked) return;
      this.lookX += event.movementX ?? 0;
      this.lookY += event.movementY ?? 0;
    });
  }

  keyDown(event) {
    if (event.repeat) return;
    const code = event.code;
    if (code === 'KeyF') this.flipQueued = true;
    else if (code === 'KeyR') this.restartQueued = true;
    else if (code === 'KeyM') this.muteQueued = true;
    else if (code === 'ShiftLeft' || code === 'ShiftRight') this.sprintHeld = true;
    else if (code === 'Escape') {
      if (this.locked) document.exitPointerLock?.();
      this.onPause?.();
    }
    const slot = NUMBER_KEYS.indexOf(code);
    if (slot >= 0) this.selectQueued = slot;
    if (code === 'Space' || code.startsWith('Arrow')) event.preventDefault();
    this.keys.add(code);
  }

  requestLock() {
    if (this.locked) return;
    try {
      // Some browsers refuse the unadjusted-movement flag; fall back to a plain lock.
      const promise = this.canvas.requestPointerLock?.({ unadjustedMovement: true });
      if (promise?.catch) promise.catch(() => this.canvas.requestPointerLock?.());
    } catch {
      this.canvas.requestPointerLock?.();
    }
  }

  /** This frame's intent. One-shot presses (flip, slot, restart, mute) are consumed here. */
  frame() {
    let moveX = 0;
    let moveZ = 0;
    for (const code of this.keys) {
      const dir = MOVE_KEYS[code];
      if (!dir) continue;
      moveX += dir[0];
      moveZ += dir[1];
    }
    const intent = {
      moveX: Math.max(-1, Math.min(1, moveX)),
      moveZ: Math.max(-1, Math.min(1, moveZ)),
      jump: this.keys.has('Space'),
      sprint: this.sprintHeld,
      mine: this.mineHeld,
      place: this.placeHeld,
      lookX: this.lookX,
      lookY: this.lookY,
      flip: this.flipQueued,
      restart: this.restartQueued,
      select: this.selectQueued,
      selectDelta: this.selectDelta,
      mute: this.muteQueued,
    };
    this.lookX = 0;
    this.lookY = 0;
    this.flipQueued = false;
    this.restartQueued = false;
    this.selectQueued = -1;
    this.selectDelta = 0;
    this.muteQueued = false;
    return intent;
  }

  /** Drop every held key and button, so a lost window cannot leave the walker running. */
  clearHeld() {
    this.keys.clear();
    this.sprintHeld = false;
    this.mineHeld = false;
    this.placeHeld = false;
  }
}
