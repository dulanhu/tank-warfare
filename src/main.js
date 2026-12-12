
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

const TURRET_SPEED = THREE.MathUtils.degToRad(7);
const GUN_SPEED = THREE.MathUtils.degToRad(3.1);

const CAMERA_DISTANCE = 16;
const CAMERA_BASE_PITCH = 0.30;
const CAMERA_YAW_RANGE = 0.85;
const CAMERA_PITCH_RANGE = 0.20;

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2(0, 0);

const shells = [];
const effects = [];

const shellGeometry = new THREE.SphereGeometry(0.09, 12, 12);

const shellMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd28a
});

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
#mouse-reticle {
    position: fixed;
    left: 50%;
    top: 50%;
    width: 30px;
    height: 30px;
    transform: translate(-50%, -50%);
    pointer-events: none;
    z-index: 101;
}

#mouse-reticle:before,
#mouse-reticle:after {
    content: "";
    position: absolute;
    background: white;
    box-shadow: 0 0 4px black;
}

#mouse-reticle:before {
    width: 2px;
    height: 30px;
    left: 14px;
}

#mouse-reticle:after {
    width: 30px;
    height: 2px;
    top: 14px;
}

#gun-reticle {
    position: fixed;
    left: 50%;
    top: 50%;
    width: 38px;
    height: 38px;
    border: 2px solid #8cff91;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    pointer-events: none;
    z-index: 100;
    box-shadow: 0 0 5px rgba(0,0,0,.8);
}

#gun-reticle:before,
#gun-reticle:after {
    content: "";
    position: absolute;
    background: #8cff91;
}

#gun-reticle:before {
    width: 2px;
    height: 8px;
    left: 16px;
    top: -10px;
}

#gun-reticle:after {
    width: 8px;
    height: 2px;
    top: 16px;
    left: -10px;
}

#reload-container {
    position: fixed;
    bottom: 75px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    pointer-events: none;
    z-index: 100;
}

#reload-ring {
    width: 30px;
    height: 30px;
    border: 3px solid rgba(255,255,255,.75);
    border-radius: 50%;
}

#reload-label {
    color: white;
    font: bold 12px Arial;
    text-shadow: 1px 1px 3px black;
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

<div id="mouse-reticle"></div>
<div id="gun-reticle"></div>

<div id="reload-container">
    <div id="reload-ring"></div>
    <div id="reload-label">READY</div>
</div>

<div id="shoot-help">
    MOVE MOUSE TO AIM · LEFT CLICK TO FIRE · WASD TO DRIVE
</div>
`;

document.body.appendChild(ui);

const mouseReticle = document.getElementById("mouse-reticle");
const gunReticle = document.getElementById("gun-reticle");
const reloadRing = document.getElementById("reload-ring");
const reloadLabel = document.getElementById("reload-label");

container.style.cursor = "none";

// Keyboard
document.addEventListener("keydown", e => {
    keys[e.code] = true;
});

document.addEventListener("keyup", e => {
    keys[e.code] = false;
});

window.addEventListener("blur", () => {
    keys = {};
});

// Mouse
document.addEventListener("mousemove", e => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

    mouseReticle.style.left = e.clientX + "px";
    mouseReticle.style.top = e.clientY + "px";
});

// Find the terrain point underneath the mouse.
function getMouseWorldPosition() {
    raycaster.setFromCamera(mouse, camera);

    const ray = raycaster.ray;

    if (world.getHeightAt) {
        let previousT = 0;
        let previousAbove = true;

        for (let t = 1; t <= 500; t += 1) {
            const point = ray.origin.clone()
                .addScaledVector(ray.direction, t);

            const ground = world.getHeightAt(point.x, point.z);
            const above = point.y > ground;

            if (previousAbove && !above) {
                let low = previousT;
                let high = t;

                for (let i = 0; i < 14; i++) {
                    const mid = (low + high) / 2;

                    const p = ray.origin.clone()
                        .addScaledVector(ray.direction, mid);

                    if (p.y > world.getHeightAt(p.x, p.z)) {
                        low = mid;
                    } else {
                        high = mid;
                    }
                }

                const hit = ray.origin.clone()
                    .addScaledVector(ray.direction, (low + high) / 2);

                hit.y = world.getHeightAt(hit.x, hit.z);

                return hit;
            }

            previousAbove = above;
            previousT = t;
        }
    }

    const plane = new THREE.Plane(
        new THREE.Vector3(0, 1, 0),
        0
    );

    const hit = new THREE.Vector3();

    if (ray.intersectPlane(plane, hit)) {
        return hit;
    }

    return ray.origin.clone()
        .addScaledVector(ray.direction, 200);
}

// Aim turret and cannon toward mouse target.
function updateMouseAim() {
    const target = getMouseWorldPosition();

    const turretPosition = new THREE.Vector3();
    player.turret.getWorldPosition(turretPosition);

    const worldDirection = target.clone()
        .sub(turretPosition)
        .normalize();

    const hullQuaternion = new THREE.Quaternion();
    player.hull.getWorldQuaternion(hullQuaternion);

    const inverseHull = hullQuaternion.clone().invert();

    const localDirection = worldDirection.clone()
        .applyQuaternion(inverseHull);

    const desiredYaw = Math.atan2(
        localDirection.x,
        localDirection.z
    );

    const difference = Math.atan2(
        Math.sin(desiredYaw - turretYaw),
        Math.cos(desiredYaw - turretYaw)
    );

    targetTurretYaw = turretYaw + difference;

    const turretDirection = localDirection.clone()
        .applyAxisAngle(
            new THREE.Vector3(0, 1, 0),
            -desiredYaw
        );

    const horizontal = Math.sqrt(
        turretDirection.x * turretDirection.x +
        turretDirection.z * turretDirection.z
    );

    targetGunElevation = Math.atan2(
        -turretDirection.y,
        horizontal
    );

    targetGunElevation = THREE.MathUtils.clamp(
        targetGunElevation,
        player.minGunElevation,
        player.maxGunElevation
    );
}

// Smooth angle movement.
function moveTowardAngle(current, target, maxStep) {
    const difference = Math.atan2(
        Math.sin(target - current),
        Math.cos(target - current)
    );

    return current + THREE.MathUtils.clamp(
        difference,
        -maxStep,
        maxStep
    );
}

function updateTurret(deltaTime) {
    turretYaw = moveTowardAngle(
        turretYaw,
        targetTurretYaw,
        TURRET_SPEED * deltaTime
    );

    gunElevation = moveTowardAngle(
        gunElevation,
        targetGunElevation,
        GUN_SPEED * deltaTime
    );

    player.turret.rotation.y = turretYaw;
    player.setGunElevation(gunElevation);
}

// Camera follows mouse movement.
function updateCamera(deltaTime) {
    const tankPosition = new THREE.Vector3();
    player.hull.getWorldPosition(tankPosition);

    const hullYaw = player.hull.rotation.y;

    // Horizontal mouse movement rotates the camera around the tank.
    const cameraYaw = hullYaw + mouse.x * CAMERA_YAW_RANGE;

    // Vertical mouse movement changes camera elevation.
    const cameraPitch = THREE.MathUtils.clamp(
        CAMERA_BASE_PITCH - mouse.y * CAMERA_PITCH_RANGE,
        0.08,
        0.65
    );

    const horizontalDistance =
        CAMERA_DISTANCE * Math.cos(cameraPitch);

    const verticalDistance =
        CAMERA_DISTANCE * Math.sin(cameraPitch);

    const desiredPosition = new THREE.Vector3(
        tankPosition.x - Math.sin(cameraYaw) * horizontalDistance,
        tankPosition.y + verticalDistance + 2,
        tankPosition.z - Math.cos(cameraYaw) * horizontalDistance
    );

    const smoothing = 1 - Math.pow(0.001, deltaTime);

    camera.position.lerp(desiredPosition, smoothing);

    const forward = new THREE.Vector3(
        Math.sin(hullYaw),
        0,
        Math.cos(hullYaw)
    );

    const focusPoint = tankPosition.clone()
        .addScaledVector(forward, 12);

    focusPoint.y += 1.5;

    camera.up.set(0, 1, 0);
    camera.lookAt(focusPoint);
    camera.updateMatrixWorld();
}

// Project actual cannon direction onto the screen.
function updateGunReticle() {
    const muzzle = player.getMuzzlePosition();
    const direction = player.getShotDirection();

    const aimPoint = muzzle.clone()
        .addScaledVector(direction, 200);

    aimPoint.project(camera);

    if (
        aimPoint.z < -1 ||
        aimPoint.z > 1
    ) {
        gunReticle.style.display = "none";
        return;
    }

    gunReticle.style.display = "block";

    const screenX = (aimPoint.x + 1) * 0.5 * window.innerWidth;
    const screenY = (1 - aimPoint.y) * 0.5 * window.innerHeight;

    gunReticle.style.left = screenX + "px";
    gunReticle.style.top = screenY + "px";
}

// Shooting
document.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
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

// Impact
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

        const direction = shell.mesh.position.clone()
            .sub(oldPosition);

        const distance = direction.length();

        shell.trail.position.copy(
            oldPosition.add(shell.mesh.position)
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

// Effects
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

// Movement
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

    player.hull.rotation.y -=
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

// Reload indicator
function updateHUD() {
    const fraction = Math.max(
        0,
        reloadTimer / RELOAD_TIME
    );

    reloadRing.style.borderColor =
        reloadTimer > 0 ? "#ffb34c" : "#ffffff";

    reloadRing.style.background =
        `conic-gradient(rgba(255,180,70,.65) ${fraction * 360}deg, transparent 0deg)`;

    reloadLabel.textContent = reloadTimer > 0
        ? `RELOADING ${reloadTimer.toFixed(1)}s`
        : "READY";
}

// Main loop
function animate() {
    requestAnimationFrame(animate);

    const deltaTime = Math.min(clock.getDelta(), 0.05);

    reloadTimer = Math.max(0, reloadTimer - deltaTime);

    updateMovement(deltaTime);
    updateCamera(deltaTime);

    updateMouseAim();
    updateTurret(deltaTime);

    player.update(deltaTime);

    updateGunReticle();
    updateShells(deltaTime);
    updateEffects(deltaTime);
    updateHUD();

    world.render();
}

animate();

// Resize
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
