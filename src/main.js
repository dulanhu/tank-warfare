
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { World } from "./world.js";
import { Tank3D } from "./entities/Tank3D.js";

const container = document.getElementById("game-container");

const world = new World(container);
const player = new Tank3D(world.scene);

player.setPosition(0, 0);

const keys = {};

let mouseX = 0;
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

    // Horizontal mouse movement rotates turret
    mouseX -= event.movementX * 0.003;

    // Vertical mouse movement raises and lowers cannon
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

    // Tank acceleration
    if (keys["w"]) {
        player.speed = Math.min(
            player.speed + 5 * deltaTime,
            12
        );
    } else if (keys["s"]) {
        player.speed = Math.max(
            player.speed - 5 * deltaTime,
            -5
        );
    } else {
        player.speed *= Math.pow(0.94, deltaTime * 60);
    }

    // Hull steering
    if (keys["a"]) {
        player.hull.rotation.y += 1.5 * deltaTime;
    }

    if (keys["d"]) {
        player.hull.rotation.y -= 1.5 * deltaTime;
    }

    // Move tank
    const forward = new THREE.Vector3(0, 0, -1);
    forward.applyQuaternion(player.hull.quaternion);

    player.hull.position.addScaledVector(
        forward,
        player.speed * deltaTime
    );

    // Independent turret rotation
    player.turret.rotation.y = mouseX;

    // Limited cannon elevation
    player.setGunElevation(gunElevation);

    // Follow camera
    const offset = cameraOffset.clone();

    offset.applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        player.hull.rotation.y
    );

    world.camera.position.set(
        player.hull.position.x + offset.x,
        player.hull.position.y + offset.y,
        player.hull.position.z + offset.z
    );

    world.camera.lookAt(
        player.hull.position.x,
        1.5,
        player.hull.position.z
    );

    document.getElementById("speed").textContent =
        Math.round(Math.abs(player.speed) * 3.6);

    world.render();
}

requestAnimationFrame(animate);
