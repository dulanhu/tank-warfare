import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { Session, spawnSlot } from "./Session.js";
import { SPAWNS } from "../world/layout.js";

// A short guided practice in the blue start area: drive, use the sight,
// shoot a tank's side, see what the sloped front does, and capture a point.

function el(tag, className, parent, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    parent.appendChild(e);
    return e;
}

export class Tutorial {
    constructor(world, input, onEnd) {
        const spawn = SPAWNS[0];
        const start = spawnSlot(0, 1);
        this.marker = new THREE.Vector3(start.x, 0, start.z + 70);

        this.session = new Session({
            world,
            input,
            playerTeam: 0,
            scoring: false,
            finish: false,
            grace: 0,
            spawnProtection: false,
            difficulty: "easy",
            objectives: [{ id: "A", name: "Practice point", x: spawn.x, z: spawn.z + 250, r: 20 }],
            roster: [
                { id: "you", name: "You", team: 0, kind: "player", slot: start },
                { id: "side", name: "Side target", team: 1, kind: "bot", passive: true,
                    slot: { x: start.x + 45, z: start.z + 200, yaw: Math.PI / 2 } },
                { id: "front", name: "Front target", team: 1, kind: "bot", passive: true,
                    slot: { x: start.x - 35, z: start.z + 210, yaw: Math.PI + 0.25 } }
            ],
            onEnd: () => onEnd()
        });
        this.world = world;
        this.input = input;
        this.onEnd = onEnd;
        this.sideTarget = this.session.match.vehicles.find(v => v.id === "side");
        this.frontTarget = this.session.match.vehicles.find(v => v.id === "front");
        this.frontHits = 0;
        this.frontPenetrations = 0;
        this.sidePenetrations = 0;

        this.session.match.on("hit", (report, point, attacker, target) => {
            if (attacker !== this.session.player) return;
            if (target === this.sideTarget && report.outcome === "penetration") this.sidePenetrations++;
            if (target === this.frontTarget) {
                this.frontHits++;
                if (report.outcome === "penetration") this.frontPenetrations++;
                this.lastFrontOutcome = report.outcome;
            }
        });

        this.buildBeacon();
        this.panel = el("div", "tutorial-panel", document.body);
        this.stepLabel = el("div", "tutorial-step", this.panel);
        this.title = el("div", "tutorial-title", this.panel);
        this.text = el("div", "tutorial-text", this.panel);
        this.hint = el("div", "tutorial-hint", this.panel);

        this.steps = this.makeSteps();
        this.index = -1;
        this.next();
        this.session.feed.showBanner("Tutorial", 2);
    }

    buildBeacon() {
        const ground = this.world.getHeightAt(this.marker.x, this.marker.z);
        const group = new THREE.Group();
        const pillar = new THREE.Mesh(
            new THREE.CylinderGeometry(2.5, 2.5, 30, 24, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide })
        );
        pillar.position.y = 15;
        group.add(pillar);
        group.position.set(this.marker.x, ground, this.marker.z);
        this.world.scene.add(group);
        this.beacon = group;
    }

    makeSteps() {
        const s = this.session;
        const player = () => s.player;
        const rig = () => s.controller.rig;
        return [
            {
                title: "Welcome, commander",
                text: "This short tutorial covers driving, aiming, armour and capturing points. Click the game to take control, then press Enter to begin.",
                done: () => this.enter()
            },
            {
                title: "Drive",
                text: "Hold W to drive forward and S to brake or reverse. A and D turn the tank. Drive into the glowing yellow marker ahead.",
                hint: "A T-54 weighs 36 tonnes, so it takes a few seconds to build up speed.",
                done: () => Math.hypot(player().position.x - this.marker.x, player().position.z - this.marker.z) < 9,
                leave: () => { this.beacon.visible = false; }
            },
            {
                title: "Aim with the gunner's sight",
                text: "Move the mouse to look around. The turret turns to follow where you look. Look at the two tanks ahead, press Shift to open the gunner's sight, then right click to switch to the stronger zoom.",
                done: () => rig().mode === "sight" && rig().zoomIndex === 1
            },
            {
                title: "Measure and set the range",
                text: "Shells drop over distance, so the sight has a range drum on the left. Put the centre on a target and press R: after a moment the distance shows at the bottom. Then turn the mouse wheel until the drum's pointer sits on that distance (each number is 100 m). The gun lifts to match.",
                hint: "The rangefinder needs 5 seconds before it can measure again.",
                done: () => {
                    const c = s.controller;
                    return c.rangefinder.value > 0 && Math.abs(c.range - c.rangefinder.value) <= 50;
                }
            },
            {
                title: "Shoot the side",
                text: "The tank on the right shows you its side, which has only 80 mm of armour. Put the centre of the sight on the front half of its hull side, where the crew and ammunition sit, and left click to fire.",
                hint: "Reloading takes about 8 seconds. Watch the hit card on the right after each shot.",
                done: () => !this.sideTarget.alive || this.sidePenetrations >= 3,
                tick: () => {
                    if (this.sidePenetrations > 0 && this.sideTarget.alive) this.hint.textContent = "Good, the shell went in. The card shows what it broke. Fire again to finish it.";
                }
            },
            {
                title: "The sloped front",
                text: "The tank on the left faces you. Its upper front plate is 100 mm thick but sloped at 60 degrees, so a shell has to go through far more steel, or it bounces off. Shoot its upper front plate and read the hit card.",
                done: () => this.frontHits > 0
            },
            {
                title: "Find a weak spot",
                text: "Now destroy it. Try the lower front plate below the sloped one, or the hull side if you drive around it. Avoid the gun mantlet in the middle of the turret: it is the thickest armour.",
                enter: () => {
                    const o = this.lastFrontOutcome;
                    this.hint.textContent = o === "ricochet" ? "Your last shell bounced off the slope."
                        : o === "non-penetration" ? "Your last shell was stopped by the armour."
                            : o === "penetration" ? "That one went through. Finish the job." : "";
                },
                done: () => !this.frontTarget.alive || this.frontPenetrations >= 3
            },
            {
                title: "Machine gun",
                text: "Hold Space to fire the 12.7 mm machine gun on the turret roof. It follows your mouse on its own, so you can watch one way and fire the main gun another. It can't hurt tank armour, but its tracers show where you aim. The count above the shells is the rounds left in the box.",
                done: () => player().mg.shots >= 15
            },
            {
                title: "Capture a point",
                text: "Battles are won by holding capture points. Drive into the circle marked A ahead and stay inside until the circle turns blue. The bar at the top shows your progress.",
                hint: "In battle, more tanks on a point capture it faster, and any enemy inside stops the capture.",
                done: () => s.objectives.points[0].owner === player().team
            },
            {
                title: "You're ready",
                text: "In a battle both teams race for A, B and C. Each point you hold drains the enemy's score; bring it to 0 or destroy every enemy tank to win. Angle your front armour, use cover, and aim for weak spots. Press Enter to go back to the menu.",
                done: () => this.enter(),
                leave: () => this.finish()
            }
        ];
    }

    enter() {
        return this.input.wasPressed("Enter") || this.input.wasPressed("NumpadEnter");
    }

    next() {
        const current = this.steps[this.index];
        current?.leave?.();
        this.index++;
        const step = this.steps[this.index];
        if (!step) return;
        this.stepLabel.textContent = `Step ${this.index + 1} of ${this.steps.length}`;
        this.title.textContent = step.title;
        this.text.textContent = step.text;
        this.hint.textContent = step.hint || "";
        step.enter?.();
    }

    update(dt) {
        const step = this.steps[this.index];
        if (step && !this.finished) {
            step.tick?.();
            if (step.done()) this.next();
        }
        // Keep the targets alive long enough to learn on: they never shoot.
        this.session.update(dt);
    }

    finish() {
        if (this.finished) return;
        this.finished = true;
        this.session.end({ outcome: "tutorial" });
    }

    setPaused(paused) {
        this.session.setPaused(paused);
        this.panel.style.display = paused ? "none" : "";
    }

    dispose() {
        this.panel.remove();
        this.world.scene.remove(this.beacon);
        this.session.dispose();
    }
}
