// Keyboard and mouse input with pointer lock.
//
// While the pointer is locked, mouse movement is reported as raw deltas,
// so the camera can turn all the way round without the cursor hitting
// the edge of the screen.

export class Input {
    constructor(element) {
        this.element = element;

        this.keys = new Set();
        this.pressed = new Set();

        this.mouseDX = 0;
        this.mouseDY = 0;
        this.wheel = 0;

        this.locked = false;
        this.onLockChange = null;

        document.addEventListener("keydown", e => {
            if (e.repeat) return;
            this.keys.add(e.code);
            this.pressed.add(e.code);

            if (["Space", "Tab"].includes(e.code)) e.preventDefault();
        });

        document.addEventListener("keyup", e => {
            this.keys.delete(e.code);
        });

        window.addEventListener("blur", () => {
            this.keys.clear();
        });

        element.addEventListener("click", () => {
            if (!this.locked) {
                element.requestPointerLock?.();
            }
        });

        document.addEventListener("pointerlockchange", () => {
            this.locked = document.pointerLockElement === element;
            this.keys.clear();
            this.onLockChange?.(this.locked);
        });

        document.addEventListener("mousemove", e => {
            if (!this.locked) return;
            // Some browsers report one huge jump right after the pointer
            // locks or the window regains focus; drop those.
            if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
            this.mouseDX += e.movementX;
            this.mouseDY += e.movementY;
        });

        document.addEventListener("mousedown", e => {
            if (!this.locked) return;
            const code = `Mouse${e.button}`;
            this.keys.add(code);
            this.pressed.add(code);
        });

        document.addEventListener("mouseup", e => {
            this.keys.delete(`Mouse${e.button}`);
        });

        document.addEventListener("contextmenu", e => e.preventDefault());

        document.addEventListener("wheel", e => {
            if (!this.locked) return;
            this.wheel += Math.sign(e.deltaY);
            e.preventDefault();
        }, { passive: false });
    }

    isDown(code) {
        return this.keys.has(code);
    }

    // True once for each press of the key or button.
    wasPressed(code) {
        return this.pressed.has(code);
    }

    consumeMouse() {
        const delta = { dx: this.mouseDX, dy: this.mouseDY };
        this.mouseDX = 0;
        this.mouseDY = 0;
        return delta;
    }

    consumeWheel() {
        const steps = this.wheel;
        this.wheel = 0;
        return steps;
    }

    // Call once at the end of every frame.
    endFrame() {
        this.pressed.clear();
    }
}
