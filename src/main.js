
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

// Mouse sensitivity
const TURRET_SENSITIVITY = 0.0015;
const GUN_SENSITIVITY = 0.0015;

// Camera settings
const cameraOffset = new THREE.Vector3(0, 8, 13);
let previousTime = 0;

// Keyboard controls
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

    const deltaTime = Math.min(
        (timestamp - previousTime) / 1000,
        0.05
    );

    previousTime = timestamp;

    // Tank acceleration
    if (keys["w"]) {
        player.speed = Math.min(
            player.speed + 4 * deltaTime,
            12
        );
    } else if (keys["s"]) {
        player.speed = Math.max(
            player.speed - 7 * deltaTime,
            -4
        );
    } else {
        player.speed *= Math.pow(0.97, deltaTime * 60);
    }

    // Hull steering
    if (keys["a"]) {
        player.hull.rotation.y += 1.3 * deltaTime;
    }

    if (keys["d"]) {
        player.hull.rotation.y -= 1.3 * deltaTime;
    }

    const heading = player.hull.rotation.y;

    // Tank movement
    const forward = new THREE.Vector3(0, 0, -1);
    forward.applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        heading
    );

    player.hull.position.addScaledVector(
        forward,
        player.speed * deltaTime
    );

    const x = player.hull.position.x;
    const z = player.hull.position.z;

    // Terrain sampling
    const sample = 2.5;

    const frontHeight = world.getHeightAt(
        x + Math.sin(heading) * sample,
        z - Math.cos(heading) * sample
    );

    const backHeight = world.getHeightAt(
        x - Math.sin(heading) * sample,
        z + Math.cos(heading) * sample
    );

    const leftHeight = world.getHeightAt(
        x - Math.cos(heading) * sample,
        z - Math.sin(heading) * sample
    );

    const rightHeight = world.getHeightAt(
        x + Math.cos(heading) * sample,
        z + Math.sin(heading) * sample
    );

    const groundHeight = world.getHeightAt(x, z);

    // Tank pitch and roll
    const targetPitch = Math.atan2(
        backHeight - frontHeight,
        sample * 2
    );

    const targetRoll = Math.atan2(
        leftHeight - rightHeight,
        sample * 2
    );

    const smoothness = 1 - Math.exp(-5 * deltaTime);

    player.hull.rotation.x = THREE.MathUtils.lerp(
        player.hull.rotation.x,
        targetPitch,
        smoothness
    );

    player.hull.rotation.z = THREE.MathUtils.lerp(
        player.hull.rotation.z,
        targetRoll,
        smoothness
    );

    player.hull.position.y = groundHeight;

    // Independent turret rotation
    player.turret.rotation.y = turretYaw;

    // Gun elevation limits
    player.setGunElevation(gunElevation);

    // Camera follows turret direction
    const cameraHeading = heading + turretYaw;

    const offset = cameraOffset.clone();

    offset.applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        cameraHeading
    );

    world.camera.position.set(
        x + offset.x,
        groundHeight + offset.y,
        z + offset.z
    );

    world.camera.lookAt(
        x,
        groundHeight + 1.5,
        z
    );

    // HUD
    document.getElementById("speed").textContent =
        Math.round(Math.abs(player.speed) * 3.6);

    world.render();
}

requestAnimationFrame(animate);
