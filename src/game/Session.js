import { Match } from "./Match.js";
import { Objectives } from "./Objectives.js";
import { PlayerController } from "./PlayerController.js";
import { Bot } from "./Bot.js";
import { Hud } from "../ui/Hud.js";
import { CombatFeed } from "../ui/CombatFeed.js";
import { ObjectiveHud } from "../ui/ObjectiveHud.js";
import { Minimap } from "../ui/Minimap.js";
import { SPAWNS } from "../world/layout.js";

// One battle from start to finish: builds the match, the player's tank,
// the bots and the screen pieces, runs them every frame and tidies up.

const BOT_NAMES = [
    "Falcon", "Viper", "Badger", "Cobra", "Jackal", "Hawk", "Lynx", "Wolf",
    "Raven", "Mamba", "Orca", "Kestrel", "Fox", "Bison", "Puma", "Heron",
    "Gecko", "Ibex", "Oryx", "Saker", "Caracal", "Mongoose", "Scorpion", "Vulture",
    "Adder", "Bear", "Condor", "Dingo", "Eagle", "Ferret"
];

// Start slots for a team: rows across the start area, facing the battle.
export function spawnSlot(team, index) {
    const spawn = SPAWNS[team];
    const row = Math.floor(index / 4);
    const col = (index % 4) - 1.5;
    const forward = { x: Math.sin(spawn.yaw), z: Math.cos(spawn.yaw) };
    const side = { x: forward.z, z: -forward.x };
    return {
        x: spawn.x + side.x * col * 13 - forward.x * row * 15,
        z: spawn.z + side.z * col * 13 - forward.z * row * 15,
        yaw: spawn.yaw
    };
}

export class Session {
    // options: { world, input, playerTeam, playerName, roster, difficulty,
    //            objectives (custom list), onEnd(result), net }
    // roster: [{ id, name, team, kind: "player" | "bot" | "remote" }]
    constructor(options) {
        this.options = options;
        this.world = options.world;
        this.input = options.input;
        this.playerTeam = options.playerTeam ?? 0;
        this.ended = false;
        this.paused = false;
        this.time = 0;
        this.deathTimer = -1;
        this.stats = { shots: 0, hits: 0, penetrations: 0, kills: 0 };

        const match = new Match(this.world, { authoritative: !options.net || options.net.isHost });
        this.match = match;
        this.objectives = new Objectives(match, this.playerTeam, options.objectives, { scoring: options.scoring ?? true, finish: options.finish ?? true });

        // Tanks.
        this.bots = [];
        const slots = [0, 0];
        let nameIndex = Math.floor(Math.random() * BOT_NAMES.length);
        for (const entry of options.roster) {
            const slot = entry.slot ?? spawnSlot(entry.team, slots[entry.team]);
            slots[entry.team]++;
            const vehicle = match.addVehicle({
                id: entry.id,
                name: entry.kind === "bot" ? (entry.name || BOT_NAMES[nameIndex++ % BOT_NAMES.length]) : entry.name,
                team: entry.team,
                isPlayer: entry.kind === "player",
                isRemote: entry.kind === "remote",
                x: slot.x,
                z: slot.z,
                yaw: slot.yaw
            });
            vehicle.kind = entry.kind;
            vehicle.justFired = 0;
            if (entry.kind === "player") this.player = vehicle;
            if (entry.kind === "bot" && !entry.passive) {
                const lane = this.bots.filter(b => b.vehicle.team === entry.team).length;
                this.bots.push(new Bot(match, vehicle, this.objectives, options.difficulty, Math.random, lane + entry.team));
            }
        }

        this.world.followTarget = this.player.hull.position;

        // Screen.
        this.hud = new Hud();
        this.feed = new CombatFeed();
        this.objectiveHud = new ObjectiveHud(this.objectives, this.world.camera);
        this.minimap = new Minimap(this.world, this.objectives);
        this.controller = new PlayerController(match, this.player, this.input, this.hud);
        this.hud.setLocked(this.input.locked);

        this.wireEvents();
        options.net?.attach(this);
        this.feed.showBanner("Capture points A, B and C", 4);
    }

    wireEvents() {
        const match = this.match;
        const player = this.player;
        const feed = this.feed;

        match.on("fired", owner => {
            owner.justFired = 3;
            if (owner === player) this.stats.shots++;
        });
        match.on("hit", (report, point, attacker, target) => {
            if (attacker === player && target !== player) {
                feed.showHit(report, point);
                this.stats.hits++;
                if (report.outcome === "penetration") this.stats.penetrations++;
            }
            if (target === player) feed.showIncoming(report, attacker ? attacker.name : "Something");
        });
        match.on("destroyed", (vehicle, attacker, cause) => {
            feed.kill(attacker, vehicle, cause, attacker === player || vehicle === player);
            if (attacker === player && vehicle.team !== player.team) this.stats.kills++;
            if (vehicle === player) {
                feed.showBanner("Your tank was destroyed", 5, "bad");
                this.deathTimer = 4.5;
            }
        });
        match.on("pointCaptured", (point, team) => {
            const ours = team === player.team;
            feed.showBanner(ours ? `Point ${point.id} captured` : `The enemy captured point ${point.id}`, 3, ours ? "good" : "bad");
        });
        match.on("pointNeutral", (point, lostTeam) => {
            if (lostTeam === player.team) feed.showBanner(`We are losing point ${point.id}`, 3, "bad");
        });
        match.on("matchOver", (winner, reason) => {
            this.finishTimer = 3.5;
            if (winner < 0) {
                feed.showBanner("Battle ended", 5);
                this.result = { outcome: "ended", reason: "The host ended the battle." };
                return;
            }
            const won = winner === player.team;
            const why = reason === "tanks"
                ? (won ? "Every enemy tank was destroyed." : "Every tank on your team was destroyed.")
                : (won ? "The enemy's score reached 0." : "Your team's score reached 0.");
            feed.showBanner(won ? "VICTORY" : "DEFEAT", 6, won ? "good" : "bad");
            this.finishTimer = 3.5;
            this.result = { outcome: won ? "victory" : "defeat", reason: why };
        });
    }

    update(dt) {
        // A multiplayer host keeps running the battle for everyone else
        // after its own tank is gone, until the battle ends.
        if (this.ended && !this.background) return;
        this.time += dt;

        const controller = this.controller;
        if (this.player.alive && !this.paused && !this.ended) controller.update(dt);
        else this.player.controls.throttle = this.player.controls.steer = 0;

        for (const bot of this.bots) bot.update(dt);
        this.options.net?.beforeUpdate?.(this, dt);
        this.match.update(dt);
        if (!this.options.net || this.options.net.isHost) this.objectives.update(dt, this.time);
        else this.objectives.updateVisuals(this.time);
        this.options.net?.afterUpdate?.(this, dt);

        for (const v of this.match.vehicles) v.justFired = Math.max(0, v.justFired - dt);

        if (this.ended) {
            if (this.finishTimer > 0) {
                this.finishTimer -= dt;
                if (this.finishTimer <= 0) {
                    this.background = false;
                    this.options.onBackgroundEnd?.();
                }
            }
            return;
        }

        controller.rig.update(dt);
        controller.updateAim();
        controller.draw();
        this.feed.update(dt);
        this.objectiveHud.update(this.player);
        this.minimap.update(dt, this.player, this.match.vehicles);

        if (this.deathTimer > 0) {
            this.deathTimer -= dt;
            if (this.deathTimer <= 0 && !this.result) {
                this.end({ outcome: "destroyed", reason: this.player.destroyCause ? `Cause: ${this.player.destroyCause}` : "" });
            }
        }
        if (this.finishTimer > 0) {
            this.finishTimer -= dt;
            if (this.finishTimer <= 0) this.end(this.result);
        }
    }

    end(result) {
        if (this.ended) return;
        this.ended = true;
        result.stats = [
            ["Shots fired", this.stats.shots],
            ["Hits", this.stats.hits],
            ["Penetrations", this.stats.penetrations],
            ["Tanks destroyed", this.stats.kills],
            ["Time", `${Math.floor(this.time / 60)}:${String(Math.floor(this.time % 60)).padStart(2, "0")}`]
        ];
        if (this.objectives.over) {
            const o = this.objectives;
            result.stats.unshift(["Score (you : enemy)", `${Math.ceil(o.score[this.playerTeam])} : ${Math.ceil(o.score[1 - this.playerTeam])}`]);
        }
        this.options.onEnd?.(result);
    }

    setPaused(paused) {
        this.paused = paused;
        this.hud.setVisible(!paused);
        this.objectiveHud.setVisible(!paused);
    }

    // Host keeps the battle running after leaving it: nothing on screen.
    hideScreen() {
        this.hud.setVisible(false);
        this.objectiveHud.setVisible(false);
        for (const e of [this.feed.root, this.feed.incoming, this.feed.kills, this.feed.banner]) e.style.display = "none";
    }

    dispose() {
        this.options.net?.detach();
        this.controller.dispose();
        this.hud.dispose();
        this.feed.dispose();
        this.objectiveHud.dispose();
        this.objectives.dispose();
        this.match.dispose();
        const status = document.getElementById("vehicle-status");
        if (status) status.innerHTML = "";
    }
}
