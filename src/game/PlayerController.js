import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { CameraRig } from "../controls/CameraRig.js";
import { SHELL_TYPES } from "../weapons/Ballistics.js";

// Turns the player's mouse and keyboard into orders for their tank, and
// keeps the camera, reticle and damage panel up to date.

const MAX_AIM_DISTANCE = 2500;

const MODULE_ROWS = [
    ["engine", "Engine"],
    ["transmission", "Gearbox"],
    ["trackL", "Left track"],
    ["trackR", "Right track"],
    ["barrel", "Barrel"],
    ["breech", "Breech"],
    ["turretDrive", "Turret drive"]
];
const CREW = [["driver", "DRV"], ["gunner", "GNR"], ["commander", "CDR"], ["loader", "LDR"]];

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

        this.statusEl = document.getElementById("vehicle-status");
        this.lastStatus = "";
    }

    update(dt) {
        const input = this.input;
        const vehicle = this.vehicle;
        const rig = this.rig;

        rig.handleInput(input.consumeMouse(), input.consumeWheel());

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

        const controls = vehicle.controls;
        controls.throttle = (input.isDown("KeyW") ? 1 : 0) - (input.isDown("KeyS") ? 1 : 0);
        controls.steer = (input.isDown("KeyD") ? 1 : 0) - (input.isDown("KeyA") ? 1 : 0);
        if (input.wasPressed("Mouse0") || input.wasPressed("Space")) controls.fire = true;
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
            gear: vehicle.drive.gearLabel
        });

        this.drawStatus();
    }

    drawStatus() {
        if (!this.statusEl) return;
        const vehicle = this.vehicle;
        const speed = Math.round(Math.abs(vehicle.speed) * 3.6);

        const rows = MODULE_ROWS.map(([id, label]) => {
            const m = vehicle.modules[id];
            const state = m.hp <= 0 ? "broken" : m.hp < 50 ? "damaged" : "ok";
            const text = m.hp <= 0 ? `REPAIR ${Math.max(0, Math.ceil(14 - m.repair))} s` : m.hp < 50 ? "DAMAGED" : "OK";
            return `<div class="mod ${state}"><span>${label}</span><span>${text}</span></div>`;
        }).join("");

        const crew = CREW.map(([id, label]) => {
            const hp = vehicle.modules[id].hp;
            const state = hp <= 0 ? "broken" : hp < 60 ? "damaged" : "ok";
            return `<span class="crew ${state}">${label}</span>`;
        }).join("");

        const fire = vehicle.fire > 0 ? `<div class="mod broken"><span>FIRE</span><span>${Math.ceil(vehicle.fire)} s</span></div>` : "";

        const html = `<div class="speed-row"><span class="big">${speed}</span> km/h · gear ${vehicle.drive.gearLabel}</div>
            <div class="crew-row">${crew}</div>${rows}${fire}`;

        if (html !== this.lastStatus) {
            this.statusEl.innerHTML = html;
            this.lastStatus = html;
        }
    }

    dispose() {
        this.vehicle.tank.hull.visible = true;
    }
}
