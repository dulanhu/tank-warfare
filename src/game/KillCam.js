import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// Kill camera: after your tank is knocked out, the camera goes to the
// tank that got you, then follows the fatal shell from its gun to your
// tank in slow motion, and shows what the shell did. The battle keeps
// running underneath; this only moves the camera and replays the shell's
// recorded flight with a stand-in shell. Design and layout are original
// to this game.

const BASE_FOV = 65;
const INTRO_TIME = 1.4;
const IMPACT_TIME = 2.8;
const NO_SHELL_TIME = 3.5;
// The last stretch of flight slows right down and is watched from the side.
const SLOW_RANGE = 26;
const MIN_SLOW = 0.06;
// Longest the replayed flight may take on screen.
const MAX_FLIGHT_TIME = 4;

const OUTCOME_TEXT = {
    penetration: "PENETRATION",
    ricochet: "RICOCHET",
    "non-penetration": "NON-PENETRATION",
    hit: "HIT"
};

const DEG = 180 / Math.PI;
const UP = new THREE.Vector3(0, 1, 0);

function el(tag, className, parent, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
}

function smoothstep(a, b, x) {
    const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
}

export class KillCam {
    // options: { victim, killer, flight: { path, times, shell } | null,
    //            report (last hit on the victim) | null, cause }
    constructor(match, camera, input, options) {
        this.match = match;
        this.camera = camera;
        this.input = input;
        this.world = match.world;
        this.victim = options.victim;
        this.killer = options.killer || null;
        this.flight = options.flight && options.flight.path.length > 1 ? options.flight : null;
        this.report = options.report || null;
        this.cause = options.cause || "";
        this.done = false;
        this.time = 0;
        this.phase = this.killer ? "intro" : "linger";

        this.camPos = new THREE.Vector3();
        this.camLook = new THREE.Vector3();
        this.firstFrame = true;

        if (this.flight) {
            const path = this.flight.path;
            this.duration = this.flight.times[this.flight.times.length - 1];
            this.impact = path[path.length - 1].clone();
            this.incoming = path[path.length - 1].clone().sub(path[path.length - 2]).normalize();
            this.distance = 0;
            for (let i = 1; i < path.length; i++) this.distance += path[i].distanceTo(path[i - 1]);
            // Normal speed for most of the flight is slowed so it lasts a
            // couple of seconds, whatever the range.
            const playTime = THREE.MathUtils.clamp(1.0 + this.duration * 3, 1.6, 3.2);
            this.rate = this.duration / playTime;
            this.tau = 0;
            this.buildShell();
        }

        this.buildOverlay();
    }

    // ------------------------------------------------------------------

    buildShell() {
        const color = this.flight.shell?.tracerColor ?? 0xffb24a;
        this.shellMesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.11, 10, 8),
            new THREE.MeshBasicMaterial({ color: 0xfff2d0 })
        );
        this.trail = new THREE.Mesh(
            new THREE.CylinderGeometry(0.05, 0.02, 1, 8),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false })
        );
        this.shellMesh.visible = this.trail.visible = false;
        this.match.scene.add(this.shellMesh);
        this.match.scene.add(this.trail);
    }

    buildOverlay() {
        const root = el("div", "killcam", document.body);
        this.root = root;
        el("div", "killcam-bar top", root);
        el("div", "killcam-bar bottom", root);

        const head = el("div", "killcam-head", root);
        el("div", "killcam-label", head, "KILL CAM");
        const who = el("div", "killcam-killer", head);
        if (this.killer) {
            el("span", "", who, "Knocked out by ");
            el("span", `team-${this.killer.team}`, who, this.killer.name);
        } else {
            who.textContent = "Your tank was knocked out";
        }
        const facts = [];
        if (this.killer) facts.push(this.killer.type.name);
        const range = this.report?.distance || this.distance;
        if (this.killer && range) facts.push(`${Math.round(range)} m`);
        const shellId = this.flight?.shell?.id || this.report?.shell?.id;
        if (shellId) facts.push(shellId);
        el("div", "killcam-facts", head, facts.join(" · "));

        this.slowEl = el("div", "killcam-slow hidden", root);
        this.flash = el("div", "killcam-flash", root);

        this.card = el("div", "killcam-card hidden", root);
        el("div", "killcam-hint", root, "Space: skip");
    }

    fillCard() {
        const card = this.card;
        card.innerHTML = "";
        const report = this.report;
        const outcome = report?.outcome;
        el("div", "killcam-card-title", card, OUTCOME_TEXT[outcome] || "KNOCKED OUT");
        if (report) {
            if (report.spaced?.length) el("div", "killcam-line", card, `Through ${report.spaced.join(", ")}`);
            if (report.plate && report.effective) {
                el("div", "killcam-line", card, `${report.plate}: ${Math.round(report.thickness)} mm at ${Math.round(report.angle * DEG)}°`);
                el("div", "killcam-line", card, `${Math.round(report.effective)} mm effective against ${Math.round(report.penetration)} mm penetration`);
            } else if (report.plate) {
                el("div", "killcam-line", card, report.plate);
            }
            for (const event of report.events || []) {
                el("div", `killcam-event ${String(event.state).replace(/\s/g, "-")}`, card, `${event.name} ${event.state}`);
            }
        }
        if (this.cause) el("div", "killcam-event destroyed", card, `Knocked out: ${this.cause}`);
        card.classList.remove("hidden");
    }

    // ------------------------------------------------------------------

    sample(tau, out, dir) {
        const { path, times } = this.flight;
        let low = 0;
        let high = times.length - 1;
        if (tau >= times[high]) {
            out.copy(path[high]);
            dir.copy(this.incoming);
            return;
        }
        while (high - low > 1) {
            const mid = (low + high) >> 1;
            if (times[mid] <= tau) low = mid;
            else high = mid;
        }
        const span = Math.max(times[high] - times[low], 1e-6);
        out.copy(path[low]).lerp(path[high], (tau - times[low]) / span);
        dir.copy(path[high]).sub(path[low]);
        if (dir.lengthSq() < 1e-8) dir.copy(this.incoming);
        else dir.normalize();
    }

    setCamera(position, look, dt, sharpness = 6) {
        const ground = this.world.getHeightAt(position.x, position.z) + 0.6;
        position.y = Math.max(position.y, ground);
        if (this.firstFrame || sharpness <= 0) {
            this.camPos.copy(position);
            this.camLook.copy(look);
            this.firstFrame = false;
        } else {
            const k = 1 - Math.exp(-sharpness * dt);
            this.camPos.lerp(position, k);
            this.camLook.lerp(look, k);
        }
        const camera = this.camera;
        camera.position.copy(this.camPos);
        camera.up.set(0, 1, 0);
        camera.lookAt(this.camLook);
        if (Math.abs(camera.fov - BASE_FOV) > 0.01) {
            camera.fov = BASE_FOV;
            camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
    }

    // Behind and above the killer's turret, looking along its gun.
    killerView(dt, sharpness) {
        const tank = this.killer.tank;
        tank.turret.updateWorldMatrix(true, false);
        const from = new THREE.Vector3(-1.2, 3.0, -7).applyMatrix4(tank.turret.matrixWorld);
        const target = this.victim.centre.clone();
        const look = this.flight ? this.impact.clone() : target;
        this.setCamera(from, look, dt, sharpness);
    }

    // Beside the end of the flight, where the shell will strike.
    impactView(angle = 0, distance = 7) {
        const side = new THREE.Vector3().crossVectors(this.incoming, UP);
        if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
        side.normalize();
        const back = this.incoming.clone().negate().applyAxisAngle(UP, angle);
        return this.impact.clone()
            .addScaledVector(back, distance * 0.8)
            .addScaledVector(side, distance * 0.55)
            .addScaledVector(UP, 1.8);
    }

    skip() {
        this.done = true;
    }

    update(dt, inputEnabled = true) {
        if (this.done) return;
        if (inputEnabled && (this.input.wasPressed("Space") || this.input.wasPressed("Enter"))) {
            this.skip();
            return;
        }
        this.input.consumeMouse();
        this.time += dt;

        if (this.phase === "linger") return this.updateLinger(dt);
        if (this.phase === "intro") {
            this.killerView(dt, this.time < 0.05 ? 0 : 5);
            if (this.time >= INTRO_TIME) {
                this.phase = this.flight ? "flight" : "linger";
                this.time = 0;
            }
            return;
        }
        if (this.phase === "flight") return this.updateFlight(dt);
        if (this.phase === "impact") return this.updateImpact(dt);
    }

    updateLinger(dt) {
        // No shell to replay: circle the tank that got you, or your wreck.
        const focus = this.killer || this.victim;
        const centre = focus.centre.clone();
        const angle = this.time * 0.25;
        const from = centre.clone().add(new THREE.Vector3(Math.sin(angle) * 11, 4.5, Math.cos(angle) * 11));
        this.setCamera(from, centre, dt, this.time < 0.05 ? 0 : 4);
        if (this.time > 0.6 && !this.cardShown) {
            this.fillCard();
            this.cardShown = true;
        }
        if (this.time >= NO_SHELL_TIME) this.done = true;
    }

    updateFlight(dt) {
        const position = new THREE.Vector3();
        const direction = new THREE.Vector3();
        this.sample(this.tau, position, direction);
        const remaining = position.distanceTo(this.impact);
        const late = this.time > MAX_FLIGHT_TIME;
        const slow = late ? 1 : THREE.MathUtils.clamp(remaining / SLOW_RANGE, MIN_SLOW, 1);
        this.tau = Math.min(this.duration, this.tau + dt * (late ? this.duration : this.rate * slow));
        this.sample(this.tau, position, direction);

        // Stand-in shell and a streak behind it.
        this.shellMesh.visible = this.trail.visible = true;
        this.shellMesh.position.copy(position);
        const streak = THREE.MathUtils.clamp(this.distance * 0.02, 2, 6) * (0.4 + 0.6 * slow);
        this.trail.position.copy(position).addScaledVector(direction, -streak / 2);
        this.trail.quaternion.setFromUnitVectors(UP, direction);
        this.trail.scale.set(1, streak, 1);

        const factor = this.rate * slow;
        this.slowEl.classList.remove("hidden");
        this.slowEl.textContent = `SLOW MOTION 1/${Math.max(1, Math.round(1 / factor))}`;

        // Chase the shell, then cut to a view from beside the target.
        const side = new THREE.Vector3().crossVectors(direction, UP);
        if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
        side.normalize();
        const chase = position.clone().addScaledVector(direction, -5).addScaledVector(UP, 1.0).addScaledVector(side, 1.3);
        const chaseLook = position.clone().addScaledVector(direction, 10);
        const k = smoothstep(SLOW_RANGE * 1.6, SLOW_RANGE * 0.7, remaining);
        const from = chase.lerp(this.impactView(), k);
        const look = chaseLook.lerp(position.clone().lerp(this.impact, 0.3), k);
        this.setCamera(from, look, dt, this.tau < 1e-4 ? 0 : 9);

        if (this.tau >= this.duration) this.strike();
    }

    strike() {
        this.phase = "impact";
        this.time = 0;
        this.shellMesh.visible = this.trail.visible = false;
        this.slowEl.classList.add("hidden");
        const effects = this.match.effects;
        const back = this.incoming.clone().negate();
        const outcome = this.report?.outcome;
        if (outcome === "ricochet" || outcome === "non-penetration") effects.sparks(this.impact, back, 22);
        else {
            effects.sparks(this.impact, back, 14);
            effects.explosion(this.impact.clone().addScaledVector(back, 0.3), 0.6);
        }
        this.flash.classList.add("on");
        setTimeout(() => this.flash.classList.remove("on"), 120);
        this.fillCard();
    }

    updateImpact(dt) {
        const angle = this.time * 0.18;
        const distance = 7 - Math.min(this.time, 3) * 0.5;
        this.setCamera(this.impactView(angle, distance), this.impact, dt, 3);
        if (this.time >= IMPACT_TIME) this.done = true;
    }

    dispose() {
        this.root.remove();
        if (this.shellMesh) {
            for (const mesh of [this.shellMesh, this.trail]) {
                this.match.scene.remove(mesh);
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
        }
    }
}
