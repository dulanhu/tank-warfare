
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { World } from "./world.js";
import { Tank3D } from "./entities/Tank3D.js";
import { resolveCircle, raycastSegment } from "./systems/Collision.js";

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

let mouseX = 0;
let mouseY = 0;
let cameraYawOffset = 0;

const CAMERA_BASE_PITCH = 0.30;
let cameraPitch = CAMERA_BASE_PITCH;

const RELOAD_TIME = 5;
const SHELL_SPEED = 110;
const SHELL_LIFETIME = 4;

const TURRET_SPEED = THREE.MathUtils.degToRad(7);
const GUN_SPEED = THREE.MathUtils.degToRad(3.1);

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

const CAMERA_DISTANCE = 16;
const CAMERA_YAW_RANGE = 2.2;
const CAMERA_PITCH_RANGE = 0.65;

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2(0, 0);

const shells = [];
const effects = [];

const shellGeometry = new THREE.SphereGeometry(0.09, 12, 12);
const shellMaterial = new THREE.MeshBasicMaterial({ color: 0xffd28a });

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
#center-crosshair {
    position: fixed;
    left: 50%;
    top: 50%;
    width: 18px;
    height: 18px;
    transform: translate(-50%, -50%);
    pointer-events: none;
    z-index: 101;
}
#center-crosshair:before,
#center-crosshair:after {
    content: "";
    position: absolute;
    background: white;
    box-shadow: 0 0 3px black;
}
#center-crosshair:before {
    width: 2px;
    height: 18px;
    left: 8px;
}
#center-crosshair:after {
    width: 18px;
    height: 2px;
    top: 8px;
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

<div id="center-crosshair"></div>

<div id="reload-container">
    <div id="reload-ring"></div>
    <div id="reload-label">READY</div>
</div>

<div id="shoot-help">
    MOVE MOUSE TO AIM · LEFT CLICK TO FIRE · WASD TO DRIVE
</div>
`;

document.body.appendChild(ui);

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
    mouseX = (e.clientX / window.innerWidth) * 2 - 1;
    mouseY = -(e.clientY / window.innerHeight) * 2 + 1;
});

// Aim through the center of the screen.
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

    if (ray.intersectPlane(plane, hit)) return hit;

    return ray.origin.clone().addScaledVector(ray.direction, 200);
}

// Turret and cannon aiming
function updateMouseAim() {
    const target = getMouseWorldPosition();

    const turretPosition = new THREE.Vector3();
    player.turret.getWorldPosition(turretPosition);

    const worldDirection = target.clone()
        .sub(turretPosition)
        .normalize();

    const hullQuaternion = new THREE.Quaternion();
    player.hull.getWorldQuaternion(hullQuaternion);

    const localDirection = worldDirection.clone()
        .applyQuaternion(hullQuaternion.clone().invert());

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
        turretDirection.x ** 2 +
        turretDirection.z ** 2
    );

    targetGunElevation = THREE.MathUtils.clamp(
        Math.atan2(-turretDirection.y, horizontal),
        player.minGunElevation,
        player.maxGunElevation
    );
}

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

// Camera
function updateCamera(deltaTime) {
    const tankPosition = new THREE.Vector3();
    player.hull.getWorldPosition(tankPosition);

    const hullYaw = player.hull.rotation.y;

    const desiredYaw = mouseX * CAMERA_YAW_RANGE;

    const desiredPitch = THREE.MathUtils.clamp(
        CAMERA_BASE_PITCH - mouseY * CAMERA_PITCH_RANGE,
        -0.20,
        0.85
    );

    const smoothing = 1 - Math.exp(-7 * deltaTime);

    cameraYawOffset +=
        (desiredYaw - cameraYawOffset) * smoothing;

    cameraPitch +=
        (desiredPitch - cameraPitch) * smoothing;

    const cameraYaw = hullYaw + cameraYawOffset;

    const horizontalDistance =
        CAMERA_DISTANCE * Math.cos(cameraPitch);

    const verticalDistance =
        CAMERA_DISTANCE * Math.sin(cameraPitch);

    const desiredPosition = new THREE.Vector3(
        tankPosition.x - Math.sin(cameraYaw) * horizontalDistance,
        tankPosition.y + verticalDistance + 2,
        tankPosition.z - Math.cos(cameraYaw) * horizontalDistance
    );

    camera.position.lerp(desiredPosition, smoothing);

    // Look toward the terrain and aiming direction.
    const aimDirection = new THREE.Vector3(
        Math.sin(cameraYaw) * Math.cos(cameraPitch),
        -Math.sin(cameraPitch),
        Math.cos(cameraYaw) * Math.cos(cameraPitch)
    );

    const lookTarget = tankPosition.clone()
        .addScaledVector(aimDirection, 200);

    lookTarget.y += 1.7;

    camera.up.set(0, 1, 0);
    camera.lookAt(lookTarget);
    camera.updateMatrixWorld();
}

// Shooting
document.addEventListener("mousedown", e => {
    if (e.button !== 0 || reloadTimer > 0) return;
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

function updateShells(deltaTime) {
    for (let i = shells.length - 1; i >= 0; i--) {
        const shell = shells[i];
        const oldPosition = shell.mesh.position.clone();
        const shellStart = oldPosition.clone();

        shell.mesh.position.addScaledVector(shell.velocity, deltaTime);
        shell.velocity.y -= 9.81 * deltaTime;
        shell.age += deltaTime;

        const direction = shell.mesh.position.clone().sub(oldPosition);
        const distance = direction.length();

        shell.trail.position.copy(
            oldPosition.add(shell.mesh.position).multiplyScalar(0.5)
        );

        shell.trail.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            direction.clone().normalize()
        );

        shell.trail.scale.set(1, Math.max(distance, 0.01), 1);

        // Did the shell hit a building, tree trunk or rock on the way?
        const objectHit = raycastSegment(
            world.colliders,
            shellStart,
            shell.mesh.position
        );

        if (objectHit) {
            const hitPoint = shellStart.clone().lerp(
                shell.mesh.position,
                objectHit.t
            );

            createImpact(hitPoint);
            removeShell(i);
            continue;
        }

        const terrainY = world.getHeightAt
            ? world.getHeightAt(shell.mesh.position.x, shell.mesh.position.z)
            : 0;

        if (shell.mesh.position.y <= terrainY || shell.age >= SHELL_LIFETIME) {
            if (shell.mesh.position.y <= terrainY) {
                createImpact(shell.mesh.position);
            }

            removeShell(i);
        }
    }
}

function removeShell(index) {
    const shell = shells[index];

    scene.remove(shell.mesh);
    scene.remove(shell.trail);
    shell.trail.geometry.dispose();
    shells.splice(index, 1);
}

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

    speed += forwardInput * 4.8 * deltaTime;

    // Climbing is slower than driving downhill.
    if (forwardInput) {
        speed -= Math.sin(-player.hull.rotation.x) * HILL_DRAG * deltaTime;
    }

    if (!forwardInput) {
        speed *= Math.pow(0.94, deltaTime * 60);
    }

    speed = THREE.MathUtils.clamp(speed, -4, 13);

    const turnRate = 0.65 * Math.min(1, Math.abs(speed) / 3);

    player.hull.rotation.y -= turnInput * turnRate * deltaTime;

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
            // Nearly head-on: stop dead.
            speed = 0;
        } else {
            // Glancing: keep sliding, but scraping slows the tank.
            speed *= 1 - Math.min(1, blocked * WALL_SCRAPE_FRICTION * deltaTime);
        }
    }

    // Stay on the map.
    const limit = world.mapLimit;
    player.hull.position.x = THREE.MathUtils.clamp(player.hull.position.x, -limit, limit);
    player.hull.position.z = THREE.MathUtils.clamp(player.hull.position.z, -limit, limit);

    player.speed = speed;

    updateTilt(forward, deltaTime);
}

// Pushes the tank out of buildings, tree trunks and large rocks.
function resolveTankCollisions(forward) {
    let collided = false;

    // A few passes settle corners where two objects meet.
    for (let pass = 0; pass < 3; pass++) {
        let pushedThisPass = false;

        for (const offset of TANK_COLLISION_OFFSETS) {
            const x = player.hull.position.x + forward.x * offset;
            const z = player.hull.position.z + forward.z * offset;

            const push = resolveCircle(
                world.colliders,
                x,
                z,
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

    // The tank's right side (its local +X axis) in world space.
    const right = new THREE.Vector3(forward.z, 0, -forward.x);

    const heightAt = (x, z) => world.getHeightAt
        ? world.getHeightAt(x, z)
        : 0;

    const front = heightAt(
        position.x + forward.x * TANK_HALF_LENGTH,
        position.z + forward.z * TANK_HALF_LENGTH
    );
    const back = heightAt(
        position.x - forward.x * TANK_HALF_LENGTH,
        position.z - forward.z * TANK_HALF_LENGTH
    );
    const sideA = heightAt(
        position.x + right.x * TANK_HALF_WIDTH,
        position.z + right.z * TANK_HALF_WIDTH
    );
    const sideB = heightAt(
        position.x - right.x * TANK_HALF_WIDTH,
        position.z - right.z * TANK_HALF_WIDTH
    );
    const centre = heightAt(position.x, position.z);

    // Nose up is a negative X rotation with this model.
    const targetPitch = -Math.atan2(front - back, TANK_HALF_LENGTH * 2);
    const targetRoll = Math.atan2(sideA - sideB, TANK_HALF_WIDTH * 2);

    const smoothing = 1 - Math.exp(-TILT_SMOOTHING * deltaTime);

    player.hull.rotation.x += (targetPitch - player.hull.rotation.x) * smoothing;
    player.hull.rotation.z += (targetRoll - player.hull.rotation.z) * smoothing;

    // Rest on the tracks rather than the single point under the centre.
    position.y = Math.max(centre, (front + back + sideA + sideB) / 4);
}

function updateHUD() {
    const fraction = Math.max(0, reloadTimer / RELOAD_TIME);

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

    camera.updateMatrixWorld();

    updateShells(deltaTime);
    updateEffects(deltaTime);
    updateHUD();

    world.render();
}

animate();

// Resize
window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();

    world.renderer.setSize(
        window.innerWidth,
        window.innerHeight
    );
});
