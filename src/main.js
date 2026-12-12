
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { World } from "./world.js";
import { Tank3D } from "./entities/Tank3D.js";

const container = document.getElementById("game-container");
const world = new World(container);
const player = new Tank3D(world.scene);

const camera = world.camera;
const scene = world.scene;

player.setPosition(0, 0);

let keys = {};
let turretYaw = 0;
let targetTurretYaw = 0;
let gunElevation = 0;
let targetGunElevation = 0;
let speed = 0;
let reloadTimer = 0;

const RELOAD_TIME = 5;
const SHELL_SPEED = 110;
const SHELL_LIFETIME = 4;

// Basic crew rotation speeds
const TURRET_SPEED = THREE.MathUtils.degToRad(7);
const GUN_SPEED = THREE.MathUtils.degToRad(3.1);

// Mouse sensitivity controls how far the turret is asked to turn.
const MOUSE_SENSITIVITY = 0.002;
const GUN_SENSITIVITY = 0.0015;

const clock = new THREE.Clock();

const shells = [];
const effects = [];

const shellMaterial = new THREE.MeshBasicMaterial({ color: 0xffd28a });
const shellGeometry = new THREE.SphereGeometry(0.09, 12, 12);

const trailMaterial = new THREE.MeshBasicMaterial({
    color: 0xff9b43,
    transparent: true,
    opacity: 0.65
});

const effectMaterial = new THREE.MeshBasicMaterial({
    color: 0xff7b22,
    transparent: true,
    opacity: 0.85
});

// HUD
const ui = document.createElement("div");

ui.innerHTML = `
<style>
#tank-reticle {
    position: fixed;
    left: 50%;
    top: 50%;
    width: 34px;
    height: 34px;
    transform: translate(-50%,-50%);
    pointer-events: none;
    z-index: 100;
}
#tank-reticle:before, #tank-reticle:after {
    content: "";
    position: absolute;
    background: #fff;
    box-shadow: 0 0 3px #000;
}
#tank-reticle:before {
    width: 2px;
    height: 34px;
    left: 16px;
}
#tank-reticle:after {
    width: 34px;
    height: 2px;
    top: 16px;
}
#reload-ring {
    position: fixed;
    left: 50%;
    top: 50%;
    width: 56px;
    height: 56px;
    border: 3px solid rgba(255,255,255,.7);
    border-radius: 50%;
    transform: translate(-50%,-50%);
    pointer-events: none;
    z-index: 99;
}
#reload-label {
    position: fixed;
    left: 50%;
    top: calc(50% + 43px);
    transform: translateX(-50%);
    color: white;
    font: bold 14px Arial;
    text-shadow: 1px 1px 3px black;
    pointer-events: none;
}
#shoot-help {
    position: fixed;
    bottom: 25px;
    left: 50%;
    transform: translateX(-50%);
    color: white;
    font: 14px Arial;
    text-shadow: 1px 1px 3px black;
    pointer-events: none;
}
</style>

<div id="tank-reticle"></div>
<div id="reload-ring"></div>
<div id="reload-label"></div>
<div id="shoot-help">
CLICK TO LOCK MOUSE · LEFT CLICK TO FIRE · ESC TO UNLOCK
</div>
`;

document.body.appendChild(ui);

const reloadLabel = document.getElementById("reload-label");
const reloadRing = document.getElementById("reload-ring");

// Keyboard
document.addEventListener("keydown", e => {
    keys[e.code] = true;
});

document.addEventListener("keyup", e => {
    keys[e.code] = false;
});

// Mouse lock
container.addEventListener("click", () => {
    if (document.pointerLockElement !== container) {
        container.requestPointerLock();
    }
});

// Move target angles with mouse.
// Actual turret movement is limited in animate().
document.addEventListener("mousemove", e => {
    if (document.pointerLockElement !== container) return;

    targetTurretYaw -= e.movementX * MOUSE_SENSITIVITY;

    targetGunElevation -= e.movementY * GUN_SENSITIVITY;

    targetGunElevation = THREE.MathUtils.clamp(
        targetGunElevation,
        player.minGunElevation,
        player.maxGunElevation
    );
});

// Move an angle toward its target with a maximum speed.
function moveTowardAngle(current, target, maxStep) {
    let difference = target - current;

    difference = Math.atan2(
        Math.sin(difference),
        Math.cos(difference)
    );

    return current + THREE.MathUtils.clamp(
        difference,
        -maxStep,
        maxStep
    );
}

function updateTurret(deltaTime) {
    // Horizontal rotation: 7 degrees per second
    turretYaw = moveTowardAngle(
        turretYaw,
        targetTurretYaw,
        TURRET_SPEED * deltaTime
    );

    // Vertical rotation: 3.1 degrees per second
    gunElevation = moveTowardAngle(
        gunElevation,
        targetGunElevation,
        GUN_SPEED * deltaTime
    );

    gunElevation = THREE.MathUtils.clamp(
        gunElevation,
        player.minGunElevation,
        player.maxGunElevation
    );

    player.turret.rotation.y = turretYaw;
    player.setGunElevation(gunElevation);
}

// Shooting
document.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    if (document.pointerLockElement !== container) return;
    if (reloadTimer > 0) return;

    fireShell();
});

function fireShell() {
    const start = player.getMuzzlePosition();
    const direction = player.getShotDirection();

    const mesh = new THREE.Mesh(shellGeometry, shellMaterial);
    mesh.position.copy(start);
    scene.add(mesh);

    const trail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 1, 8),
        trailMaterial
    );

    scene.add(trail);

    shells.push({
        mesh,
        trail,
        velocity: direction.multiplyScalar(SHELL_SPEED),
        age: 0
    });

    player.fireEffect();

    reloadTimer = RELOAD_TIME;
}

// Impact effect
function createImpact(position) {
    const explosion = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 16, 16),
        effectMaterial.clone()
    );

    explosion.position.copy(position);
    scene.add(explosion);

    effects.push({
        mesh: explosion,
        age: 0,
        duration: 0.4
    });
}

// Shell physics
function updateShells(deltaTime) {
    for (let i = shells.length - 1; i >= 0; i--) {
        const shell = shells[i];

        const oldPosition = shell.mesh.position.clone();

        shell.mesh.position.addScaledVector(
            shell.velocity,
            deltaTime
        );

        shell.velocity.y -= 9.81 * deltaTime;
        shell.age += deltaTime;

        const direction = shell.mesh.position
            .clone()
            .sub(oldPosition);

        const distance = direction.length();

        shell.trail.position.copy(
            oldPosition
                .add(shell.mesh.position)
                .multiplyScalar(0.5)
        );

        shell.trail.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            direction.clone().normalize()
        );

        shell.trail.scale.set(
            1,
            Math.max(distance, 0.01),
            1
        );

        const terrainY = world.getHeightAt
            ? world.getHeightAt(
                shell.mesh.position.x,
                shell.mesh.position.z
            )
            : 0;

        if (
            shell.mesh.position.y <= terrainY ||
            shell.age >= SHELL_LIFETIME
        ) {
            if (shell.mesh.position.y <= terrainY) {
                createImpact(shell.mesh.position);
            }

            scene.remove(shell.mesh);
            scene.remove(shell.trail);

            shells.splice(i, 1);
        }
    }
}

// Explosion animation
function updateEffects(deltaTime) {
    for (let i = effects.length - 1; i >= 0; i--) {
        const effect = effects[i];

        effect.age += deltaTime;

        const progress = effect.age / effect.duration;

        effect.mesh.scale.setScalar(1 + progress * 5);

        effect.mesh.material.opacity = 0.85 * (1 - progress);

        if (progress >= 1) {
            scene.remove(effect.mesh);
            effect.mesh.material.dispose();

            effects.splice(i, 1);
        }
    }
}

// Camera
function updateCamera() {
    const target = new THREE.Vector3();

    player.turret.getWorldPosition(target);

    const forward = new THREE.Vector3(
        Math.sin(turretYaw),
        0,
        Math.cos(turretYaw)
    );

    const desiredPosition = target.clone()
        .add(forward.clone().multiplyScalar(-11))
        .add(new THREE.Vector3(0, 5, 0));

    camera.position.lerp(desiredPosition, 0.12);

    const aimDirection = player.getShotDirection();

    const aimPoint = player.getMuzzlePosition()
        .add(aimDirection.multiplyScalar(100));

    camera.lookAt(aimPoint);
}

// Tank movement
function updateMovement(deltaTime) {
    const forwardInput =
        (keys["KeyW"] ? 1 : 0) -
        (keys["KeyS"] ? 1 : 0);

    const turnInput =
        (keys["KeyD"] ? 1 : 0) -
        (keys["KeyA"] ? 1 : 0);

    const acceleration = 4.8;
    const maxSpeed = 13;
    const reverseSpeed = 4;

    speed += forwardInput * acceleration * deltaTime;

    if (!forwardInput) {
        speed *= Math.pow(0.94, deltaTime * 60);
    }

    speed = THREE.MathUtils.clamp(
        speed,
        -reverseSpeed,
        maxSpeed
    );

    player.speed = speed;

    const turnRate = 0.65 * Math.min(
        1,
        Math.abs(speed) / 3
    );

    player.hull.rotation.y +=
        turnInput * turnRate * deltaTime;

    const forward = new THREE.Vector3(
        Math.sin(player.hull.rotation.y),
        0,
        Math.cos(player.hull.rotation.y)
    );

    player.hull.position.addScaledVector(
        forward,
        speed * deltaTime
    );

    const ground = world.getHeightAt
        ? world.getHeightAt(
            player.hull.position.x,
            player.hull.position.z
        )
        : 0;

    player.hull.position.y = ground;
}

// Reload HUD
function updateHUD() {
    const fraction = Math.max(
        0,
        reloadTimer / RELOAD_TIME
    );

    reloadRing.style.borderColor =
        reloadTimer > 0 ? "#ffb34c" : "#ffffff";

    reloadRing.style.opacity =
        reloadTimer > 0 ? "1" : "0.35";

    reloadLabel.textContent = reloadTimer > 0
        ? `RELOADING ${reloadTimer.toFixed(1)}s`
        : "READY";

    reloadRing.style.background =
        `conic-gradient(rgba(255,180,70,.55) ${fraction * 360}deg, transparent 0deg)`;
}

// Main loop
function animate() {
    requestAnimationFrame(animate);

    const deltaTime = Math.min(clock.getDelta(), 0.05);

    reloadTimer = Math.max(
        0,
        reloadTimer - deltaTime
    );

    updateMovement(deltaTime);
    updateTurret(deltaTime);

    player.update(deltaTime);

    updateShells(deltaTime);
    updateEffects(deltaTime);
    updateCamera();
    updateHUD();

    world.render();
}

animate();

// Window resizing
window.addEventListener("resize", () => {
    if (world.renderer && world.camera) {
        world.camera.aspect =
            window.innerWidth / window.innerHeight;

        world.camera.updateProjectionMatrix();

        world.renderer.setSize(
            window.innerWidth,
            window.innerHeight
        );
    }
});
