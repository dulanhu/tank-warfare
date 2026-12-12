
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { World } from "./world.js";
import { Tank3D } from "./entities/Tank3D.js";

const container = document.getElementById("game-container");

const world = new World(container);
const player = new Tank3D(world.scene);

player.setPosition(0, 0);

const keys = {};

let turretYaw = 0;
let gunElevation = 0;
let mouseLocked = false;

const GRAVITY = 9.81;
const ENGINE_ACCELERATION = 4.8;
const MAX_SPEED = 13;
const MAX_REVERSE_SPEED = 4;
const ROLLING_RESISTANCE = 0.55;

const TURRET_SENSITIVITY = 0.0015;
const GUN_SENSITIVITY = 0.0015;

const cameraOffset = new THREE.Vector3(0, 8, 13);
const cameraTarget = new THREE.Vector3();

let previousTime = 0;

// Keyboard
window.addEventListener("keydown", event => {
    keys[event.key.toLowerCase()] = true;
});

window.addEventListener("keyup", event => {
    keys[event.key.toLowerCase()] = false;
});

// Mouse pointer lock
container.addEventListener("click", () => {
    if (!mouseLocked) {
        world.renderer.domElement.requestPointerLock();
    }
});

document.addEventListener("pointerlockchange", () => {
    mouseLocked =
        document.pointerLockElement === world.renderer.domElement;
});

// Mouse aiming
document.addEventListener("mousemove", event => {
    if (!mouseLocked) return;

    turretYaw -= event.movementX * TURRET_SENSITIVITY;
    gunElevation -= event.movementY * GUN_SENSITIVITY;

    gunElevation = THREE.MathUtils.clamp(
        gunElevation,
        THREE.MathUtils.degToRad(-4),
        THREE.MathUtils.degToRad(17)
    );
});

function animate(timestamp) {
    requestAnimationFrame(animate);

    const deltaTime = previousTime === 0
        ? 0
        : Math.min((timestamp - previousTime) / 1000, 0.04);

    previousTime = timestamp;

    const heading = player.hull.rotation.y;

    // Tank forward direction
    const forward = new THREE.Vector3(
        0, 0, -1
    ).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        heading
    );

    const x = player.hull.position.x;
    const z = player.hull.position.z;

    // Sample the ground in front of and behind the tank.
    const sampleDistance = 3;

    const aheadHeight = world.getHeightAt(
        x + forward.x * sampleDistance,
        z + forward.z * sampleDistance
    );

    const behindHeight = world.getHeightAt(
        x - forward.x * sampleDistance,
        z - forward.z * sampleDistance
    );

    // Positive grade means the tank is facing uphill.
    const grade = (aheadHeight - behindHeight) /
        (sampleDistance * 2);

    const slopeAngle = Math.atan(grade);

    // Gravity component along the tank's forward direction.
    const gravityAcceleration =
        -GRAVITY * Math.sin(slopeAngle);

    // Engine input
    let engineAcceleration = 0;

    if (keys["w"]) {
        engineAcceleration = ENGINE_ACCELERATION;
    }

    if (keys["s"]) {
        engineAcceleration = -ENGINE_ACCELERATION * 0.8;
    }

    // Limit engine traction on very steep slopes.
    const availableTraction =
        0.8 * GRAVITY * Math.cos(slopeAngle);

    engineAcceleration = THREE.MathUtils.clamp(
        engineAcceleration,
        -availableTraction,
        availableTraction
    );

    // Rolling resistance opposes existing motion.
    let resistance = 0;

    if (Math.abs(player.speed) > 0.05) {
        resistance =
            -Math.sign(player.speed) * ROLLING_RESISTANCE;
    }

    // Braking when pressing the opposite direction.
    if (
        (player.speed > 0 && keys["s"]) ||
        (player.speed < 0 && keys["w"])
    ) {
        resistance *= 2;
    }

    // Total acceleration includes engine, gravity and resistance.
    const totalAcceleration =
        engineAcceleration +
        gravityAcceleration +
        resistance;

    player.speed += totalAcceleration * deltaTime;

    // Speed limits
    player.speed = THREE.MathUtils.clamp(
        player.speed,
        -MAX_REVERSE_SPEED,
        MAX_SPEED
    );

    if (
        !keys["w"] &&
        !keys["s"] &&
        Math.abs(player.speed) < 0.04 &&
        Math.abs(gravityAcceleration) < 0.4
    ) {
        player.speed = 0;
    }

    // Hull steering becomes less responsive at higher speeds.
    const steeringStrength =
        1.3 / (1 + Math.abs(player.speed) * 0.09);

    if (keys["a"]) {
        player.hull.rotation.y +=
            steeringStrength * deltaTime;
    }

    if (keys["d"]) {
        player.hull.rotation.y -=
            steeringStrength * deltaTime;
    }

    // Move tank
    const movement = new THREE.Vector3(
        0, 0, -1
    ).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        player.hull.rotation.y
    );

    player.hull.position.addScaledVector(
        movement,
        player.speed * deltaTime
    );

    const newX = player.hull.position.x;
    const newZ = player.hull.position.z;
    const newHeading = player.hull.rotation.y;

    // Four-point terrain sampling for hull tilt.
    const sample = 2.5;

    const frontX = newX + Math.sin(newHeading) * sample;
    const frontZ = newZ - Math.cos(newHeading) * sample;

    const backX = newX - Math.sin(newHeading) * sample;
    const backZ = newZ + Math.cos(newHeading) * sample;

    const leftX = newX - Math.cos(newHeading) * sample;
    const leftZ = newZ - Math.sin(newHeading) * sample;

    const rightX = newX + Math.cos(newHeading) * sample;
    const rightZ = newZ + Math.sin(newHeading) * sample;

    const frontHeight = world.getHeightAt(frontX, frontZ);
    const backHeight = world.getHeightAt(backX, backZ);
    const leftHeight = world.getHeightAt(leftX, leftZ);
    const rightHeight = world.getHeightAt(rightX, rightZ);

    const groundHeight = world.getHeightAt(newX, newZ);

    const targetPitch = Math.atan2(
        backHeight - frontHeight,
        sample * 2
    );

    const targetRoll = Math.atan2(
        leftHeight - rightHeight,
        sample * 2
    );

    const suspensionSmoothness =
        1 - Math.exp(-4 * deltaTime);

    player.hull.rotation.x = THREE.MathUtils.lerp(
        player.hull.rotation.x,
        targetPitch,
        suspensionSmoothness
    );

    player.hull.rotation.z = THREE.MathUtils.lerp(
        player.hull.rotation.z,
        targetRoll,
        suspensionSmoothness
    );

    // Follow the terrain height.
    player.hull.position.y = THREE.MathUtils.lerp(
        player.hull.position.y,
        groundHeight,
        1 - Math.exp(-12 * deltaTime)
    );

    // Turret and gun controls.
    player.turret.rotation.y = turretYaw;
    player.setGunElevation(gunElevation);

    // Camera follows turret direction.
    const cameraHeading = newHeading + turretYaw;

    const offset = cameraOffset.clone();
    offset.applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        cameraHeading
    );

    cameraTarget.set(
        newX + offset.x,
        player.hull.position.y + offset.y,
        newZ + offset.z
    );

    world.camera.position.lerp(
        cameraTarget,
        1 - Math.exp(-5 * deltaTime)
    );

    world.camera.lookAt(
        newX,
        player.hull.position.y + 1.5,
        newZ
    );

    // HUD
    document.getElementById("speed").textContent =
        Math.round(Math.abs(player.speed) * 3.6);

    world.render();
}

requestAnimationFrame(animate);
