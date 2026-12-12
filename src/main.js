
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

window.addEventListener("keydown", event => {
    keys[event.key.toLowerCase()] = true;
});

window.addEventListener("keyup", event => {
    keys[event.key.toLowerCase()] = false;
});

container.addEventListener("click", () => {
    if (!mouseLocked) {
        world.renderer.domElement.requestPointerLock();
    }
});

document.addEventListener("pointerlockchange", () => {
    mouseLocked =
        document.pointerLockElement === world.renderer.domElement;
});

document.addEventListener("mousemove", event => {
    if (!mouseLocked) return;

    // Horizontal mouse: turret rotation
    turretYaw -= event.movementX * 0.003;

    // Vertical mouse: gun elevation
    gunElevation -= event.movementY * 0.0015;

    gunElevation = THREE.MathUtils.clamp(
        gunElevation,
        THREE.MathUtils.degToRad(-4),
        THREE.MathUtils.degToRad(17)
    );
});

const cameraOffset = new THREE.Vector3(0, 8, 13);

let previousTime = 0;

function animate(timestamp) {
    requestAnimationFrame(animate);

    const deltaTime = Math.min(
        (timestamp - previousTime) / 1000,
        0.05
    );

    previousTime = timestamp;

    // Acceleration and braking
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

    // Move tank
    const forward = new THREE.Vector3(0, 0, -1);
    forward.applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        player.hull.rotation.y
    );

    player.hull.position.addScaledVector(
        forward,
        player.speed * deltaTime
    );

    const x = player.hull.position.x;
    const z = player.hull.position.z;
    const heading = player.hull.rotation.y;

    // Sample terrain around the tank
    const sample = 2.5;

    const frontX = x + Math.sin(heading) * sample;
    const frontZ = z - Math.cos(heading) * sample;

    const backX = x - Math.sin(heading) * sample;
    const backZ = z + Math.cos(heading) * sample;

    const leftX = x - Math.cos(heading) * sample;
    const leftZ = z - Math.sin(heading) * sample;

    const rightX = x + Math.cos(heading) * sample;
    const rightZ = z + Math.sin(heading) * sample;

    const frontHeight = world.getHeightAt(frontX, frontZ);
    const backHeight = world.getHeightAt(backX, backZ);
    const leftHeight = world.getHeightAt(leftX, leftZ);
    const rightHeight = world.getHeightAt(rightX, rightZ);

    const groundHeight = world.getHeightAt(x, z);

    // Calculate pitch and roll from terrain
    const targetPitch = Math.atan2(
        backHeight - frontHeight,
        sample * 2
    );

    const targetRoll = Math.atan2(
        leftHeight - rightHeight,
        sample * 2
    );

    // Smooth the tank's suspension-like movement
    player.hull.rotation.x = THREE.MathUtils.lerp(
        player.hull.rotation.x,
        targetPitch,
        1 - Math.exp(-5 * deltaTime)
    );

    player.hull.rotation.z = THREE.MathUtils.lerp(
        player.hull.rotation.z,
        targetRoll,
        1 - Math.exp(-5 * deltaTime)
    );

    player.hull.position.y = groundHeight;

    // Independent turret and gun
    player.turret.rotation.y = turretYaw;
    player.setGunElevation(gunElevation);

    // Follow camera
    const offset = cameraOffset.clone();

    offset.applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        heading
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

    document.getElementById("speed").textContent =
        Math.round(Math.abs(player.speed) * 3.6);

    world.render();
}

requestAnimationFrame(animate);
