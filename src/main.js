import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { World } from "./world.js";
import { Input } from "./controls/Input.js";
import { Hud } from "./ui/Hud.js";
import { CombatFeed } from "./ui/CombatFeed.js";
import { Match } from "./game/Match.js";
import { PlayerController } from "./game/PlayerController.js";

const container = document.getElementById("game-container");
const world = new World(container);
const input = new Input(world.renderer.domElement);
const hud = new Hud();
const feed = new CombatFeed();

input.onLockChange = locked => hud.setLocked(locked);

const match = new Match(world);
const player = match.addVehicle({ name: "You", team: 0, isPlayer: true, x: 0, z: 0, yaw: 0 });
world.followTarget = player.hull.position;

// Practice targets: enemy tanks parked at different ranges and angles.
const targets = [
    { x: -20, z: 160, yaw: Math.PI },
    { x: 40, z: 260, yaw: Math.PI * 0.6 },
    { x: -60, z: 420, yaw: Math.PI * 1.25 },
    { x: 25, z: 620, yaw: 0.3 }
];
targets.forEach((t, i) => match.addVehicle({ name: `Target ${i + 1}`, team: 1, ...t }));

const controller = new PlayerController(match, player, input, hud);

match.on("hit", (report, point, attacker, target) => {
    if (attacker === player && target !== player) feed.showHit(report, point);
    if (target === player) feed.showIncoming(report, attacker ? attacker.name : "Something");
});
match.on("destroyed", (vehicle, attacker, cause) => {
    feed.kill(attacker, vehicle, cause, attacker === player || vehicle === player);
});

const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    controller.update(dt);
    match.update(dt);
    controller.rig.update(dt);
    controller.updateAim();
    controller.draw();
    feed.update(dt);

    input.endFrame();
    world.render();
}

animate();

