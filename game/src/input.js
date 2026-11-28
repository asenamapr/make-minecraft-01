// Keyboard and mouse: WASD to walk, Space to hop, Shift to sprint, F to flip gravity, 1-6 (or the
// wheel) for the satchel, M to mute, R to restart, Esc to pause. The canvas takes pointer lock on
// click, so the mouse turns the view and the two buttons mine and place while held.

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
    this.jumpHeld = false;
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
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mineHeld = false;
      this.placeHeld = false;
      this.sprintHeld = false;
      this.onBlur?.();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      this.lookX = 0;
      this.lookY = 0;
      this.mineHeld = false;
      this.placeHeld = false;
      if (!this.locked) this.keys.clear();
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
    // A wheel notch walks the satchel, the way a hand would reach for the next block.
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      if (!this.locked) return;
      if (event.deltaY > 0) this.selectDelta += 1;
      else if (event.deltaY < 0) this.selectDelta -= 1;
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
    if (code === 'KeyR') this.restartQueued = true;
    if (code === 'KeyM') this.muteQueued = true;
    if (code === 'Space') {
      this.jumpHeld = true;
      event.preventDefault();
    }
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.sprintHeld = true;
    if (code === 'Escape') {
      if (this.locked) document.exitPointerLock?.();
      this.onPause?.();
    }
    if (code === 'Space' || code.startsWith('Arrow')) event.preventDefault();
    const slot = NUMBER_KEYS.indexOf(code);
    if (slot >= 0) this.selectQueued = slot;
    this.keys.add(code);
  }

  requestLock() {
    if (this.locked) return;
    try {
      const promise = this.canvas.requestPointerLock?.({ unadjustedMovement: true });
      // Some browsers refuse the unadjusted flag; fall back to a plain lock.
      if (promise?.catch) promise.catch(() => this.canvas.requestPointerLock?.());
    } catch {
      this.canvas.requestPointerLock?.();
    }
  }

  /** The intent for one frame; one-shot presses (flip, slot, restart) are consumed here. */
  frame() {
    let moveX = 0;
    let moveZ = 0;
    for (const code of this.keys) {
      const dir = MOVE_KEYS[code];
      if (dir) {
        moveX += dir[0];
        moveZ += dir[1];
      }
    }
    const jump = this.keys.has('Space');
    const intent = {
      moveX: Math.max(-1, Math.min(1, moveX)),
      moveZ: Math.max(-1, Math.min(1, moveZ)),
      jump,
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

  clearHeld() {
    this.keys.clear();
    this.mineHeld = false;
    this.placeHeld = false;
    this.sprintHeld = false;
  }
}
