import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// Watching the battle after your tank is gone: the camera rides behind a
// teammate's tank and turns with its gun. A or D switches tanks, the mouse
// looks around, and Enter leaves. When no teammate is left it watches any
// tank still in the fight.

const BASE_FOV = 65;
const ORBIT_HEIGHT = 2.3;
const CAMERA_LIFT = 1.4;
const UP = new THREE.Vector3(0, 1, 0);

function el(tag, className, parent, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
}

function angleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
}

export class Spectator {
    // options: { player, leaveLabel }
    constructor(match, camera, input, options) {
        this.match = match;
        this.world = match.world;
        this.camera = camera;
        this.input = input;
        this.player = options.player;
        this.leave = false;

        this.target = null;
        this.yaw = 0;
        this.lookYaw = 0;     // mouse offset from where the gun points
        this.pitch = 0.16;
        this.distance = 13;
        this.switchTimer = 0;
        this.snap = true;
        this.camPos = new THREE.Vector3();

        this.root = el("div", "spectate", document.body);
        el("div", "spectate-label", this.root, "SPECTATING");
        this.nameEl = el("div", "spectate-name", this.root);
        this.infoEl = el("div", "spectate-info", this.root);
        el("div", "spectate-hint", this.root,
            `A / D: switch tank · Mouse: look around · Enter: ${options.leaveLabel || "back to menu"}`);

        this.pick(0);
    }

    // Tanks worth watching: teammates first, otherwise anyone still alive.
    candidates() {
        const alive = this.match.vehicles.filter(v => v.alive && v !== this.player);
        const team = alive.filter(v => v.team === this.player.team);
        return team.length ? team : alive;
    }

    pick(step) {
        const list = this.candidates();
        if (!list.length) {
            this.target = null;
            return;
        }
        let index = list.indexOf(this.target);
        if (index < 0) {
            // Start with the nearest one.
            let best = Infinity;
            for (let i = 0; i < list.length; i++) {
                const d = list[i].position.distanceTo(this.player.position);
                if (d < best) { best = d; index = i; }
            }
        } else {
            index = (index + step + list.length) % list.length;
        }
        if (list[index] !== this.target) {
            this.target = list[index];
            this.lookYaw = 0;
            this.snap = true;
        }
    }

    gunYaw(vehicle) {
        const turret = vehicle.tank.turret;
        turret.updateWorldMatrix(true, false);
        const forward = new THREE.Vector3(0, 0, 1).transformDirection(turret.matrixWorld);
        return Math.atan2(forward.x, forward.z);
    }

    // The tank on screen, if any.
    get viewed() {
        return this.target;
    }

    update(dt, inputEnabled = true) {
        const input = this.input;
        const mouse = input.consumeMouse();
        const wheel = input.consumeWheel();
        if (inputEnabled) {
            if (input.wasPressed("Enter")) this.leave = true;
            if (input.wasPressed("KeyD") || input.wasPressed("ArrowRight") || input.wasPressed("Mouse0")) this.pick(1);
            if (input.wasPressed("KeyA") || input.wasPressed("ArrowLeft")) this.pick(-1);
            this.lookYaw -= mouse.dx * 0.0021;
            this.pitch = THREE.MathUtils.clamp(this.pitch + mouse.dy * 0.0021, -0.4, 1.1);
            if (wheel) this.distance = THREE.MathUtils.clamp(this.distance + wheel * 1.6, 7, 30);
        }

        // The tank being watched was knocked out: move on after a moment.
        if (this.target && !this.target.alive) {
            this.switchTimer += dt;
            if (this.switchTimer > 2) {
                this.switchTimer = 0;
                this.pick(1);
            }
        } else if (!this.target) {
            this.pick(0);
        }

        const focus = this.target || this.player;
        const wanted = this.gunYaw(focus) + this.lookYaw;
        if (this.snap) this.yaw = wanted;
        else this.yaw += angleDiff(wanted, this.yaw) * (1 - Math.exp(-6 * dt));

        const forward = new THREE.Vector3(
            Math.sin(this.yaw) * Math.cos(this.pitch),
            -Math.sin(this.pitch),
            Math.cos(this.yaw) * Math.cos(this.pitch)
        );
        const centre = focus.position.clone().addScaledVector(UP, ORBIT_HEIGHT);
        const position = centre.clone().addScaledVector(forward, -this.distance);
        position.y += CAMERA_LIFT;
        position.y = Math.max(position.y, this.world.getHeightAt(position.x, position.z) + 0.8);

        if (this.snap) this.camPos.copy(position);
        else this.camPos.lerp(position, 1 - Math.exp(-12 * dt));
        this.snap = false;

        const camera = this.camera;
        camera.position.copy(this.camPos);
        camera.up.set(0, 1, 0);
        camera.lookAt(this.camPos.clone().add(forward));
        if (Math.abs(camera.fov - BASE_FOV) > 0.01) {
            camera.fov = BASE_FOV;
            camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
        this.world.followTarget = focus.position;

        this.updateText(focus);
    }

    updateText(focus) {
        if (!this.target) {
            this.nameEl.textContent = "No tanks left to watch";
            this.nameEl.className = "spectate-name";
            this.infoEl.textContent = "";
            return;
        }
        const ally = focus.team === this.player.team;
        this.nameEl.textContent = focus.name;
        this.nameEl.className = `spectate-name team-${focus.team}`;
        const speed = Math.abs(Math.round((focus.drive?.speed || focus.tank?.speed || 0) * 3.6));
        const status = focus.alive ? `${speed} km/h` : "knocked out";
        this.infoEl.textContent = `${ally ? "Teammate" : "Enemy"} · ${focus.type.name} · ${status} · ${focus.kills} kill${focus.kills === 1 ? "" : "s"}`;
    }

    dispose() {
        this.root.remove();
    }
}
