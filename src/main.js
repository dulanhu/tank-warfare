import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { World } from "./world.js";
import { Tank3D } from "./entities/Tank3D.js";
import { resolveCircle, raycastSegment } from "./systems/Collision.js";
import { Input } from "./controls/Input.js";
import { CameraRig } from "./controls/CameraRig.js";
import {
    SHELL_TYPES,
    RELOAD_TIME,
    dragFactor,
    stepShell
} from "./weapons/Ballistics.js";
import { Hud } from "./ui/Hud.js";

const container = document.getElementById("game-container");
const world = new World(container);
const player = new Tank3D(world.scene);
world.followTarget = player.hull.position;

const camera = world.camera;
const scene = world.scene;

player.setPosition(0, 0);

const input = new Input(world.renderer.domElement);
const rig = new CameraRig(camera, world, player);
const hud = new Hud();

input.onLockChange = locked => hud.setLocked(locked);

// ---------------------------------------------------------------------------
// Tuning

// Turret and gun drive. The real T-54 used an electric turret drive; these
// speeds are estimates in line with tanks of the period.
const TURRET_SPEED = THREE.MathUtils.degToRad(16);
const GUN_SPEED = THREE.MathUtils.degToRad(4.5);

const MAX_FORWARD_SPEED = 13.9; // about 50 km/h on the road
const MAX_REVERSE_SPEED = 2.5;  // about 9 km/h
const ACCELERATION = 2.6;
const BRAKING = 7;
const PIVOT_TURN_RATE = 0.42;   // rad/s when stopped
const DRIVING_TURN_RATE = 0.62; // rad/s at speed

const SHELL_LIFETIME = 6;
const MAX_AIM_DISTANCE = 2500;

// Tank footprint for collisions: three overlapping circles along the hull.
const TANK_COLLISION_RADIUS = 1.9;
const TANK_COLLISION_OFFSETS = [-1.6, 0, 1.6];

// Where the ground is sampled to tilt the hull.
const TANK_HALF_LENGTH = 2.6;
const TANK_HALF_WIDTH = 1.7;
const TILT_SMOOTHING = 8;
const HILL_DRAG = 4.5;
const WALL_STOP_THRESHOLD = 0.7;
const WALL_SCRAPE_FRICTION = 3;

// ---------------------------------------------------------------------------
// State

let turretYaw = 0;
let gunElevation = 0;
let speed = 0;

let selectedShell = SHELL_TYPES[0];
let loadedShell = null;
let loadingShell = SHELL_TYPES[0];
let reloadTimer = 3; // the first round goes in as the match starts

const ammo = Object.fromEntries(
    SHELL_TYPES.map(shell => [shell.id, shell.ammo])
);
ammo[loadingShell.id] -= 1;

let aimPoint = new THREE.Vector3(0, 0, 100);
let aimDistance = 0;

const clock = new THREE.Clock();
const shells = [];
const effects = [];

const shellGeometry = new THREE.SphereGeometry(0.06, 8, 8);
const trailGeometry = new THREE.CylinderGeometry(0.03, 0.03, 1, 6);

// ---------------------------------------------------------------------------
// World ray casts

function heightAt(x, z) {
    return world.getHeightAt ? world.getHeightAt(x, z) : 0;
}

// First point along a straight ray that meets the ground or an object.
function castRay(origin, direction, maxDistance) {
    const end = origin.clone().addScaledVector(direction, maxDistance);
    let best = maxDistance;

    const objectHit = raycastSegment(world.colliders, origin, end);
    if (objectHit) best = objectHit.t * maxDistance;

    // March along the ray to find the ground, then refine.
    const step = 2;
    let previous = 0;

    for (let t = step; t <= best; t += step) {
        const p = origin.clone().addScaledVector(direction, t);

        if (p.y <= heightAt(p.x, p.z)) {
            let low = previous;
            let high = t;

            for (let i = 0; i < 12; i++) {
                const mid = (low + high) / 2;
                const q = origin.clone().addScaledVector(direction, mid);
                if (q.y > heightAt(q.x, q.z)) low = mid;
                else high = mid;
            }

            best = (low + high) / 2;
            break;
        }

        previous = t;
    }

    return {
        point: origin.clone().addScaledVector(direction, best),
        distance: best,
        hit: best < maxDistance
    };
}

// ---------------------------------------------------------------------------
// Aiming

const freeLook = { active: false };

function updateAim() {
    // While free look is held, the turret keeps its last target.
    freeLook.active = input.isDown("KeyC");
    if (freeLook.active) return;

    const result = castRay(rig.position, rig.forward, MAX_AIM_DISTANCE);
    aimPoint = result.point;
    aimDistance = result.hit ? result.distance : 0;
}

function angleTowards(current, target, maxStep) {
    const difference = Math.atan2(
        Math.sin(target - current),
        Math.cos(target - current)
    );

    return current + THREE.MathUtils.clamp(difference, -maxStep, maxStep);
}

function updateTurret(deltaTime) {
    // Direction from the gun's pivot to the aim point, in hull space.
    const pivot = new THREE.Vector3();
    player.gun.getWorldPosition(pivot);

    const hullQuaternion = new THREE.Quaternion();
    player.hull.getWorldQuaternion(hullQuaternion);

    const local = aimPoint.clone().sub(pivot)
        .applyQuaternion(hullQuaternion.invert());

    const desiredYaw = Math.atan2(local.x, local.z);
    const desiredElevation = Math.atan2(
        local.y,
        Math.hypot(local.x, local.z)
    );

    turretYaw = angleTowards(turretYaw, desiredYaw, TURRET_SPEED * deltaTime);

    const clampedElevation = THREE.MathUtils.clamp(
        desiredElevation,
        player.minGunElevation,
        player.maxGunElevation
    );

    gunElevation = angleTowards(
        gunElevation,
        clampedElevation,
        GUN_SPEED * deltaTime
    );

    player.turret.rotation.y = turretYaw;
    player.setGunElevation(gunElevation);
}

// Where on screen the gun currently points.
function gunScreenPosition() {
    const muzzle = player.getMuzzlePosition();
    const direction = player.getShotDirection();
    const result = castRay(muzzle, direction, MAX_AIM_DISTANCE);

    const projected = result.point.clone().project(camera);
    if (projected.z > 1) return null;

    return {
        x: (projected.x + 1) / 2 * window.innerWidth,
        y: (1 - projected.y) / 2 * window.innerHeight
    };
}

// ---------------------------------------------------------------------------
// Weapons

function selectShell(index) {
    const shell = SHELL_TYPES[index];
    if (!shell || shell === selectedShell) return;

    selectedShell = shell;

    // Switching with a round already loaded swaps it out: the loader
    // unloads it and loads the new type, which takes a full reload.
    if (loadedShell && loadedShell !== shell && ammo[shell.id] > 0) {
        ammo[loadedShell.id] += 1;
        loadedShell = null;
        startReload();
    }
}

function startReload() {
    const shell = ammo[selectedShell.id] > 0
        ? selectedShell
        : SHELL_TYPES.find(s => ammo[s.id] > 0);

    if (!shell) {
        loadingShell = null;
        return;
    }

    ammo[shell.id] -= 1;
    loadingShell = shell;
    reloadTimer = RELOAD_TIME;
}

function updateReload(deltaTime) {
    if (!loadingShell) return;

    reloadTimer = Math.max(0, reloadTimer - deltaTime);

    if (reloadTimer === 0) {
        loadedShell = loadingShell;
        loadingShell = null;
    }
}

function fire() {
    if (!loadedShell) return;

    const shell = loadedShell;
    loadedShell = null;

    const start = player.getMuzzlePosition();
    const direction = player.getShotDirection();

    const mesh = new THREE.Mesh(
        shellGeometry,
        new THREE.MeshBasicMaterial({ color: shell.tracerColor })
    );
    mesh.position.copy(start);
    scene.add(mesh);

    const trail = new THREE.Mesh(
        trailGeometry,
        new THREE.MeshBasicMaterial({
            color: shell.tracerColor,
            transparent: true,
            opacity: 0.55
        })
    );
    scene.add(trail);

    shells.push({
        shell,
        mesh,
        trail,
        velocity: direction.multiplyScalar(shell.velocity),
        drag: dragFactor(shell),
        age: 0
    });

    player.fireEffect();

    // The hull rocks back a little from the recoil.
    player.hull.rotation.x -= 0.03;

    startReload();
}

function createImpact(position, explosive) {
    const material = new THREE.MeshBasicMaterial({
        color: explosive ? 0xff7b22 : 0xd9c39a,
        transparent: true,
        opacity: 0.85
    });

    const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(explosive ? 0.6 : 0.3, 16, 12),
        material
    );

    mesh.position.copy(position);
    scene.add(mesh);

    effects.push({
        mesh,
        age: 0,
        duration: explosive ? 0.6 : 0.35,
        growth: explosive ? 7 : 4
    });
}

function removeShell(index) {
    const entry = shells[index];

    scene.remove(entry.mesh);
    scene.remove(entry.trail);
    entry.mesh.material.dispose();
    entry.trail.material.dispose();
    shells.splice(index, 1);
}

function updateShells(deltaTime) {
    for (let i = shells.length - 1; i >= 0; i--) {
        const entry = shells[i];
        const start = entry.mesh.position.clone();

        stepShell(entry.mesh.position, entry.velocity, entry.drag, deltaTime);
        entry.age += deltaTime;

        const end = entry.mesh.position;
        const travel = end.clone().sub(start);
        const length = travel.length();

        // Tracer streak behind the shell.
        const streak = Math.min(length, 30);
        entry.trail.position.copy(end).addScaledVector(travel, -streak / length / 2);
        entry.trail.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            travel.clone().normalize()
        );
        entry.trail.scale.set(1, Math.max(streak, 0.01), 1);

        // Buildings, tree trunks and rocks.
        const objectHit = raycastSegment(world.colliders, start, end);

        if (objectHit) {
            createImpact(start.clone().lerp(end, objectHit.t), entry.shell.explosive);
            removeShell(i);
            continue;
        }

        // The ground, checked along the whole step so fast shells can't
        // skip through a hill.
        const groundHit = castRay(start, travel.clone().normalize(), length);

        if (groundHit.hit) {
            createImpact(groundHit.point, entry.shell.explosive);
            removeShell(i);
            continue;
        }

        if (entry.age >= SHELL_LIFETIME) removeShell(i);
    }
}

function updateEffects(deltaTime) {
    for (let i = effects.length - 1; i >= 0; i--) {
        const effect = effects[i];

        effect.age += deltaTime;
        const progress = effect.age / effect.duration;

        effect.mesh.scale.setScalar(1 + progress * effect.growth);
        effect.mesh.material.opacity = 0.85 * (1 - progress);

        if (progress >= 1) {
            scene.remove(effect.mesh);
            effect.mesh.geometry.dispose();
            effect.mesh.material.dispose();
            effects.splice(i, 1);
        }
    }
}

// ---------------------------------------------------------------------------
// Driving

function updateMovement(deltaTime) {
    const throttle =
        (input.isDown("KeyW") ? 1 : 0) -
        (input.isDown("KeyS") ? 1 : 0);

    const steer =
        (input.isDown("KeyD") ? 1 : 0) -
        (input.isDown("KeyA") ? 1 : 0);

    if (throttle !== 0 && Math.sign(throttle) !== Math.sign(speed) && Math.abs(speed) > 0.3) {
        // Pressing the other way brakes first.
        speed -= Math.sign(speed) * BRAKING * deltaTime;
    } else if (throttle !== 0) {
        speed += throttle * ACCELERATION * deltaTime;

        // Climbing is slower than driving downhill.
        speed -= Math.sin(-player.hull.rotation.x) * HILL_DRAG * deltaTime;
    } else {
        speed *= Math.pow(0.94, deltaTime * 60);
        if (Math.abs(speed) < 0.05) speed = 0;
    }

    speed = THREE.MathUtils.clamp(speed, -MAX_REVERSE_SPEED, MAX_FORWARD_SPEED);

    // Tracked steering: the tank can pivot on the spot, and turns a little
    // faster while moving.
    const moving = Math.min(1, Math.abs(speed) / 4);
    const turnRate = THREE.MathUtils.lerp(PIVOT_TURN_RATE, DRIVING_TURN_RATE, moving);
    const reverseSteer = speed < -0.3 ? -1 : 1;

    player.hull.rotation.y -= steer * turnRate * reverseSteer * deltaTime;

    const forward = new THREE.Vector3(
        Math.sin(player.hull.rotation.y),
        0,
        Math.cos(player.hull.rotation.y)
    );

    const before = player.hull.position.clone();
    const intendedDistance = Math.abs(speed) * deltaTime;

    player.hull.position.addScaledVector(forward, speed * deltaTime);

    if (resolveTankCollisions(forward) && intendedDistance > 1e-5) {
        // How much of the move the obstacle blocked:
        // 0 = scraping along a wall, 1 = driving straight into it.
        const moved = player.hull.position.clone().sub(before);
        moved.y = 0;
        const blocked = THREE.MathUtils.clamp(
            1 - moved.length() / intendedDistance,
            0,
            1
        );

        if (blocked > WALL_STOP_THRESHOLD) {
            speed = 0;
        } else {
            speed *= 1 - Math.min(1, blocked * WALL_SCRAPE_FRICTION * deltaTime);
        }
    }

    const limit = world.mapLimit;
    player.hull.position.x = THREE.MathUtils.clamp(player.hull.position.x, -limit, limit);
    player.hull.position.z = THREE.MathUtils.clamp(player.hull.position.z, -limit, limit);

    // Tracks spin when pivoting too.
    player.speed = Math.abs(speed) > 0.1 ? speed : steer * 1.2;

    updateTilt(forward, deltaTime);
}

// Pushes the tank out of buildings, tree trunks and large rocks.
function resolveTankCollisions(forward) {
    let collided = false;

    for (let pass = 0; pass < 3; pass++) {
        let pushedThisPass = false;

        for (const offset of TANK_COLLISION_OFFSETS) {
            const push = resolveCircle(
                world.colliders,
                player.hull.position.x + forward.x * offset,
                player.hull.position.z + forward.z * offset,
                TANK_COLLISION_RADIUS
            );

            if (push.hit) {
                player.hull.position.x += push.x;
                player.hull.position.z += push.z;
                pushedThisPass = true;
                collided = true;
            }
        }

        if (!pushedThisPass) break;
    }

    return collided;
}

// Sits the hull on the ground and tilts it to match the slope.
function updateTilt(forward, deltaTime) {
    const position = player.hull.position;

    // The hull's local +X axis in world space.
    const side = new THREE.Vector3(forward.z, 0, -forward.x);

    const front = heightAt(
        position.x + forward.x * TANK_HALF_LENGTH,
        position.z + forward.z * TANK_HALF_LENGTH
    );
    const back = heightAt(
        position.x - forward.x * TANK_HALF_LENGTH,
        position.z - forward.z * TANK_HALF_LENGTH
    );
    const sideA = heightAt(
        position.x + side.x * TANK_HALF_WIDTH,
        position.z + side.z * TANK_HALF_WIDTH
    );
    const sideB = heightAt(
        position.x - side.x * TANK_HALF_WIDTH,
        position.z - side.z * TANK_HALF_WIDTH
    );
    const centre = heightAt(position.x, position.z);

    // Nose up is a negative X rotation with this model.
    const targetPitch = -Math.atan2(front - back, TANK_HALF_LENGTH * 2);
    const targetRoll = Math.atan2(sideA - sideB, TANK_HALF_WIDTH * 2);

    const smoothing = 1 - Math.exp(-TILT_SMOOTHING * deltaTime);

    player.hull.rotation.x += (targetPitch - player.hull.rotation.x) * smoothing;
    player.hull.rotation.z += (targetRoll - player.hull.rotation.z) * smoothing;

    position.y = Math.max(centre, (front + back + sideA + sideB) / 4);
}

// ---------------------------------------------------------------------------
// Input handling each frame

function handleInput() {
    rig.handleInput(input.consumeMouse(), input.consumeWheel());

    if (input.wasPressed("ShiftLeft") || input.wasPressed("ShiftRight") || input.wasPressed("Mouse2")) {
        rig.toggleSight(aimPoint);
    }

    if (input.wasPressed("Mouse0") || input.wasPressed("Space")) {
        fire();
    }

    SHELL_TYPES.forEach((shell, i) => {
        if (input.wasPressed(`Digit${i + 1}`)) selectShell(i);
    });
}

// ---------------------------------------------------------------------------
// Main loop

function animate() {
    requestAnimationFrame(animate);

    const deltaTime = Math.min(clock.getDelta(), 0.05);

    handleInput();
    updateMovement(deltaTime);
    updateReload(deltaTime);

    rig.update(deltaTime);
    updateAim();
    updateTurret(deltaTime);

    player.update(deltaTime);

    updateShells(deltaTime);
    updateEffects(deltaTime);

    const gunScreen = gunScreenPosition();
    const centre = { x: window.innerWidth / 2, y: window.innerHeight / 2 };

    hud.draw({
        mode: rig.mode,
        zoom: rig.zoom,
        fov: rig.verticalFov,
        gunScreen,
        gunAligned: gunScreen
            ? Math.hypot(gunScreen.x - centre.x, gunScreen.y - centre.y) < 6
            : false,
        aimDistance,
        reloadFraction: loadingShell ? reloadTimer / RELOAD_TIME : 0,
        reloadSeconds: reloadTimer,
        loadedShell,
        selectedShell,
        ammo,
        speedKmh: Math.abs(speed) * 3.6
    });

    input.endFrame();
    world.render();
}

animate();
