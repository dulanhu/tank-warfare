import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { CameraRig } from "../controls/CameraRig.js";
import { SHELL_TYPES, ballisticsAt } from "../weapons/Ballistics.js";
import { TOW_REACH } from "./Equipment.js";
import { StatusPanel } from "../ui/StatusPanel.js";

// Turns the player's mouse and keyboard into orders for their tank, and
// keeps the camera, reticle and damage panel up to date.

const MAX_AIM_DISTANCE = 2500;

// Gunner's sight range setting, in metres, changed with the mouse wheel.
const RANGE_STEP = 50;
const RANGE_MIN = 0;
const RANGE_MAX = 3000;
// Rangefinder: a short measuring time, then a wait before the next use.
const RANGEFINDER_MEASURE = 0.8;
const RANGEFINDER_COOLDOWN = 5;
const RANGEFINDER_SHOW = 8;


export class PlayerController {
    constructor(match, vehicle, input, hud) {
        this.match = match;
        this.vehicle = vehicle;
        this.input = input;
        this.hud = hud;
        this.camera = match.world.camera;
        this.rig = new CameraRig(this.camera, match.world, vehicle.tank);
        this.aimPoint = new THREE.Vector3(0, 0, 100);
        this.aimDistance = 0;
        this.aimVehicle = null;

        this.statusPanel = new StatusPanel(document.getElementById("vehicle-status"));
        this.lastDraw = performance.now();
        this.lastStatus = "";

        this.range = 400;
        this.rangefinder = { measuring: 0, cooldown: 0, value: null, shown: 0 };
        this.towOffer = null;      // { from, until } when a teammate asks to tow us
        this.notify = () => { };   // set by the session for pop-up messages
    }

    update(dt) {
        const input = this.input;
        const vehicle = this.vehicle;
        const rig = this.rig;

        // Mouse wheel: camera distance outside, range setting in the sight.
        // Wheel up raises the gun for a longer range.
        const wheel = input.consumeWheel();
        if (rig.mode === "sight" && wheel) {
            this.range = THREE.MathUtils.clamp(this.range - wheel * RANGE_STEP, RANGE_MIN, RANGE_MAX);
        }
        rig.handleInput(input.consumeMouse(), rig.mode === "sight" ? 0 : wheel);

        this.updateRangefinder(dt);
        if (input.wasPressed("KeyR")) this.startRangefinder();

        if (input.wasPressed("ShiftLeft") || input.wasPressed("ShiftRight")) {
            rig.toggleSight(this.aimPoint);
        }

        // Right mouse button: zoom. In the sight it switches between the
        // two magnifications; in third person it zooms while held.
        if (input.wasPressed("Mouse2") && rig.mode === "sight") rig.cycleSightZoom();
        rig.zoomHeld = rig.mode === "third" && input.isDown("Mouse2");

        SHELL_TYPES.forEach((_, i) => {
            if (input.wasPressed(`Digit${i + 1}`)) vehicle.selectShell(i);
        });

        // Field actions.
        if (input.wasPressed("Digit6")) this.useExtinguisher();
        if (input.wasPressed("Digit0")) this.useTow();
        if (input.wasPressed("Equal") || input.wasPressed("NumpadAdd")) this.useCrewRefill();

        const controls = vehicle.controls;
        controls.throttle = (input.isDown("KeyW") ? 1 : 0) - (input.isDown("KeyS") ? 1 : 0);
        controls.steer = (input.isDown("KeyD") ? 1 : 0) - (input.isDown("KeyA") ? 1 : 0);
        if (input.wasPressed("Mouse0")) controls.fire = true;
        // Space: the roof machine gun, for as long as it is held.
        controls.mgFire = input.isDown("Space");
        controls.mgAimPoint = this.aimPoint;
        // In the sight the gun is raised for the set range, so the shell
        // falls onto the aiming mark at that distance.
        const shell = vehicle.loadedShell || vehicle.selectedShell;
        controls.superElevation = rig.mode === "sight" ? ballisticsAt(shell, Math.max(1, this.range)).angle : 0;
    }

    // --- Rangefinder ------------------------------------------------------

    startRangefinder() {
        const rf = this.rangefinder;
        if (rf.measuring > 0 || rf.cooldown > 0) return;
        rf.measuring = RANGEFINDER_MEASURE;
        rf.cooldown = RANGEFINDER_COOLDOWN;
        rf.value = null;
        rf.shown = 0;
    }

    updateRangefinder(dt) {
        const rf = this.rangefinder;
        rf.cooldown = Math.max(0, rf.cooldown - dt);
        rf.shown = Math.max(0, rf.shown - dt);
        if (rf.measuring <= 0) return;
        rf.measuring -= dt;
        if (rf.measuring > 0) return;
        rf.measuring = 0;
        // Measure from the tank to whatever is under the crosshair now.
        const rig = this.rig;
        const hit = this.match.castRay(rig.position, rig.forward, MAX_AIM_DISTANCE, this.vehicle);
        rf.value = hit.hit ? Math.round(hit.point.distanceTo(this.vehicle.centre) / 5) * 5 : -1;
        rf.shown = RANGEFINDER_SHOW;
    }

    // --- Field actions ----------------------------------------------------

    useExtinguisher() {
        const v = this.vehicle;
        const a = v.actions;
        if (v.fire <= 0) return this.notify("6", "Nothing is burning", "");
        if (a.extTimer > 0) return;
        if (a.extCd > 0) return this.notify("6", `Extinguisher ready in ${Math.ceil(a.extCd)} s`, "enemy");
        v.requestAction("ext");
    }

    useCrewRefill() {
        const v = this.vehicle;
        const a = v.actions;
        if (a.crewTimer > 0) return;
        if (a.crewCd > 0) return this.notify("=", `New crew ready in ${Math.ceil(a.crewCd)} s`, "enemy");
        if (!v.crewHurt) return this.notify("=", "Your crew is all fit", "");
        if (!v.inFriendlyPoint) return this.notify("=", "Drive into a capture point your team holds to get new crew", "");
        v.requestAction("crew");
    }

    useTow() {
        const v = this.vehicle;
        const link = this.match.towOf(v);
        if (link) {
            v.requestAction("towEnd");
            return;
        }
        if (this.towOffer && this.towOffer.until > this.match.time && this.towOffer.from.alive) {
            v.requestAction("towAccept");
            this.towOffer = null;
            return;
        }
        let best = null;
        let bestDistance = TOW_REACH;
        for (const other of this.match.vehicles) {
            if (other === v || !other.alive || other.team !== v.team || this.match.towOf(other)) continue;
            const d = other.position.distanceTo(v.position);
            if (d < bestDistance) {
                best = other;
                bestDistance = d;
            }
        }
        if (!best) return this.notify("0", `No teammate within ${TOW_REACH} m to tow`, "");
        v.requestAction("tow", best);
        this.notify("0", `Asking ${best.name} to be towed`, "ally");
    }

    // After the camera has moved: find what's under the crosshair.
    updateAim() {
        const rig = this.rig;
        if (this.input.isDown("KeyC")) return; // free look keeps the last target

        const result = this.match.castRay(rig.position, rig.forward, MAX_AIM_DISTANCE, this.vehicle);
        this.aimPoint = result.point;
        this.aimDistance = result.hit ? result.distance : 0;
        this.aimVehicle = result.vehicle;
        this.vehicle.controls.aimPoint = this.aimPoint;
    }

    gunScreenPosition() {
        const tank = this.vehicle.tank;
        const muzzle = tank.getMuzzlePosition();
        const direction = tank.getShotDirection();
        // Take out the lift for the set range, so the marker shows where
        // the shell lands at that range, not where the barrel points.
        const lift = this.vehicle.controls.superElevation || 0;
        if (lift) {
            const axis = new THREE.Vector3().crossVectors(direction, new THREE.Vector3(0, 1, 0)).normalize();
            direction.applyAxisAngle(axis, -lift);
        }
        const result = this.match.castRay(muzzle, direction, MAX_AIM_DISTANCE, this.vehicle);
        const projected = result.point.clone().project(this.camera);
        if (projected.z > 1) return null;
        return {
            x: (projected.x + 1) / 2 * window.innerWidth,
            y: (1 - projected.y) / 2 * window.innerHeight
        };
    }

    draw() {
        const vehicle = this.vehicle;
        const rig = this.rig;
        const gunScreen = vehicle.alive ? this.gunScreenPosition() : null;
        const centre = { x: window.innerWidth / 2, y: window.innerHeight / 2 };

        this.hud.draw({
            mode: rig.mode,
            zoom: rig.zoom,
            fov: rig.verticalFov,
            gunScreen,
            gunAligned: gunScreen ? Math.hypot(gunScreen.x - centre.x, gunScreen.y - centre.y) < 6 : false,
            aimDistance: this.aimDistance,
            aimEnemy: this.aimVehicle && this.aimVehicle.team !== vehicle.team && this.aimVehicle.alive,
            reloadFraction: vehicle.loadingShell ? vehicle.reloadTimer / vehicle.reloadTime : 0,
            reloadSeconds: vehicle.reloadTimer,
            loadedShell: vehicle.loadedShell,
            selectedShell: vehicle.selectedShell,
            ammo: vehicle.ammo,
            speedKmh: Math.abs(vehicle.speed) * 3.6,
            gear: vehicle.drive.gearLabel,
            range: this.range,
            rangefinder: this.rangefinder,
            mg: vehicle.mg,
            vehicle,
            towing: this.match.towOf(vehicle),
            towOffer: this.towOffer && this.towOffer.until > this.match.time ? this.towOffer : null,
            canRefillCrew: vehicle.inFriendlyPoint && vehicle.crewHurt,
            nearTeammate: this.match.vehicles.some(o => o !== vehicle && o.alive && o.team === vehicle.team &&
                o.position.distanceTo(vehicle.position) < TOW_REACH)
        });

        const now = performance.now();
        this.statusPanel.update(Math.min(0.5, (now - this.lastDraw) / 1000), vehicle);
        this.lastDraw = now;
    }

    dispose() {
        this.vehicle.tank.hull.visible = true;
    }
}
