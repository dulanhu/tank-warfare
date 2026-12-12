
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

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2(0, 0);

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
    transform: translate(-50%, -50%);
    pointer-events: none;
    z-index: 100;
}
#tank-reticle:before, #tank-reticle:after {
    content: "";
    position: absolute;
    background: white;
    box-shadow: 0 0 3px black;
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
<div id="reload-label">READY</div>
<div id="shoot-help">MOVE MOUSE TO AIM · LEFT CLICK TO FIRE</div>
`;

document.body.appendChild(ui);

const reticle = document.getElementById("tank-reticle");
const reloadRing = document.getElementById("reload-ring");
const reloadLabel = document.getElementById("reload-label");

// Hide the normal cursor over the game.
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

// Mouse follows the actual cursor.
// No pointer lock required.
document.addEventListener("mousemove", e => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

    reticle.style.left = e.clientX + "px";
    reticle.style.top = e.clientY + "px";

    reloadRing.style.left = e.clientX + "px";
    reloadRing.style.top = e.clientY + "px";
    reloadLabel.style.left = e.clientX + "px";
    reloadLabel.style.top = (e.clientY + 43) + "px";
});

// Find where the mouse ray intersects the terrain.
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

    // Fallback if the ray doesn't hit the terrain.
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

// Aim the turret and gun toward the mouse.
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

    let desiredYaw = Math.atan2(
        localDirection.x,
        localDirection.z
    );

    // Keep rotation continuous.
    const difference = Math.atan2(
        Math.sin(desiredYaw - turretYaw),
        Math.cos(desiredYaw - turretYaw)
    );

    targetTurretYaw = turretYaw + difference;

    // Calculate elevation relative to the turret.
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

// Smoothly rotate turret and gun.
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

// Third-person camera
function updateCamera() {
    const tankPosition = new THREE.Vector3();
    player.hull.getWorldPosition(tankPosition);

    const forward = new THREE.Vector3();
    player.hull.getWorldDirection(forward);

    const desiredPosition = tankPosition.clone()
        .addScaledVector(forward, -16)
        .add(new THREE.Vector3(0, 8, 0));

    camera.position.lerp(desiredPosition, 0.15);

    camera.up.set(0, 1, 0);

    camera.lookAt(
        tankPosition.clone().add(
            new THREE.Vector3(0, 1.5, 0)
        )
    );

    camera.updateMatrixWorld();
}

// Movement
function updateMovement(deltaTime) {
    const forwardInput =
        (keys["KeyW"] ? 1 : 0) -
        (keys["KeyS"] ? 1 : 0);

    // Reversed steering direction to correct the observed controls.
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

    // Negative sign reverses the previous steering.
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

    reloadTimer = Math.max(0, reloadTimer - deltaTime);

    updateMovement(deltaTime);
    updateCamera();
    updateMouseAim();
    updateTurret(deltaTime);

    player.update(deltaTime);

    updateShells(deltaTime);
    updateEffects(deltaTime);
    updateHUD();

    world.render();
}

updateCamera();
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
