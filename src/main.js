
import { World } from "./world.js";
import { Tank3D } from "./entities/Tank3D.js";

const container = document.getElementById("game-container");

// Initialize 3D world
const world = new World(container);

// Create T-54
const player = new Tank3D(world.scene);
player.setPosition(0, 0);

// Keyboard controls
const keys = {};

window.addEventListener("keydown", (event) => {
    keys[event.key.toLowerCase()] = true;
});

window.addEventListener("keyup", (event) => {
    keys[event.key.toLowerCase()] = false;
});

// Camera settings
const cameraOffset = new THREE.Vector3(0, 8, 13);

// Animation loop
let previousTime = 0;

function animate(timestamp) {
    requestAnimationFrame(animate);

    const deltaTime = Math.min(
        (timestamp - previousTime) / 1000,
        0.05
    );

    previousTime = timestamp;

    // Tank movement
    if (keys["w"]) {
        player.speed = Math.min(player.speed + 5 * deltaTime, 12);
    } else if (keys["s"]) {
        player.speed = Math.max(player.speed - 5 * deltaTime, -5);
    } else {
        player.speed *= Math.pow(0.94, deltaTime * 60);
    }

    if (keys["a"]) {
        player.hull.rotation.y += 1.5 * deltaTime;
    }

    if (keys["d"]) {
        player.hull.rotation.y -= 1.5 * deltaTime;
    }

    // Move in the direction the hull faces
    const forward = new THREE.Vector3(0, 0, -1);
    forward.applyQuaternion(player.hull.quaternion);

    player.hull.position.addScaledVector(
        forward,
        player.speed * deltaTime
    );

    // Follow camera
    const offset = cameraOffset.clone();
    offset.applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        player.hull.rotation.y
    );

    world.camera.position.copy(
        player.hull.position.clone().add(offset)
    );

    world.camera.lookAt(
        player.hull.position.x,
        1.5,
        player.hull.position.z
    );

    // Update speed display
    document.getElementById("speed").textContent =
        Math.round(Math.abs(player.speed) * 3.6);

    world.render();
}

// Three.js reference for camera and movement vectors
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

requestAnimationFrame(animate);
