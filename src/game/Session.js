import { Match } from "./Match.js";
import { Objectives } from "./Objectives.js";
import { PlayerController } from "./PlayerController.js";
import { Bot } from "./Bot.js";
import { Hud } from "../ui/Hud.js";
import { CombatFeed } from "../ui/CombatFeed.js";
import { ObjectiveHud } from "../ui/ObjectiveHud.js";
import { NameTags } from "../ui/NameTags.js";
import { Minimap } from "../ui/Minimap.js";
import { KillCam } from "./KillCam.js";
import { Spectator } from "./Spectator.js";

// One battle from start to finish: builds the match, the player's tank,
// the bots and the screen pieces, runs them every frame and tidies up.

const BOT_NAMES = [
    "Falcon", "Viper", "Badger", "Cobra", "Jackal", "Hawk", "Lynx", "Wolf",
    "Raven", "Mamba", "Orca", "Kestrel", "Fox", "Bison", "Puma", "Heron",
    "Gecko", "Ibex", "Oryx", "Saker", "Caracal", "Mongoose", "Scorpion", "Vulture",
    "Adder", "Bear", "Condor", "Dingo", "Eagle", "Ferret"
];

// Start slots for a team: rows across the start area, facing the battle.
export function spawnSlot(team, index, layout) {
    const spawn = layout.SPAWNS[team];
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
    // roster: [{ id, name, team, kind: "player" | "bot" | "remote", vehicle }]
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

        const match = new Match(this.world, { authoritative: !options.net || options.net.isHost, grace: options.grace });
        this.match = match;
        this.objectives = new Objectives(match, this.playerTeam, options.objectives, { scoring: options.scoring ?? true, finish: options.finish ?? true });

        // Tanks.
        this.bots = [];
        const slots = [0, 0];
        let nameIndex = Math.floor(Math.random() * BOT_NAMES.length);
        for (const entry of options.roster) {
            const slot = entry.slot ?? spawnSlot(entry.team, slots[entry.team], this.world.layout);
            slots[entry.team]++;
            const vehicle = match.addVehicle({
                id: entry.id,
                name: entry.kind === "bot" ? (entry.name || BOT_NAMES[nameIndex++ % BOT_NAMES.length]) : entry.name,
                team: entry.team,
                isPlayer: entry.kind === "player",
                isRemote: entry.kind === "remote",
                vehicle: entry.vehicle,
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

        if (options.spawnProtection === false) for (const v of match.vehicles) v.spawnProtected = false;
        this.world.followTarget = this.player.hull.position;

        // Screen.
        this.hud = new Hud();
        this.edgeWarning = document.createElement("div");
        this.edgeWarning.className = "edge-warning";
        this.edgeWarning.textContent = "Edge of the battle area";
        this.edgeWarning.style.display = "none";
        document.body.appendChild(this.edgeWarning);
        this.feed = new CombatFeed();
        this.objectiveHud = new ObjectiveHud(this.objectives, this.world.camera);
        this.nameTags = new NameTags(match, this.world.camera);
        this.minimap = new Minimap(this.world, this.objectives);
        this.controller = new PlayerController(match, this.player, this.input, this.hud);
        this.hud.setLocked(this.input.locked);

        this.wireEvents();
        options.net?.attach(this);
        this.graceShown = -1;
        if (match.graceLeft <= 0) this.feed.showBanner("Capture points A, B and C", 4);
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
            if (target === player) {
                // Shots into the wreck don't count; the fatal hit is kept
                // for the kill camera.
                if (report.destroyed) this.fatalIncoming = { report, attacker };
                if (this.deathTime === undefined) {
                    feed.showIncoming(report, attacker ? attacker.name : "Something");
                    this.lastIncoming = { report, attacker };
                }
            }
        });
        match.on("destroyed", (vehicle, attacker, cause) => {
            feed.kill(attacker, vehicle, cause, attacker === player || vehicle === player);
            if (attacker === player && vehicle.team !== player.team) this.stats.kills++;
            if (vehicle === player) {
                feed.showBanner("Your tank was destroyed", 2, "bad");
                this.killedBy = attacker || null;
                this.deathTime = this.match.time;
                this.deathCause = cause;
                // A moment to see it happen, then the kill camera.
                this.deathTimer = 1.2;
            }
        });
        match.on("pointCaptured", (point, team) => {
            const ours = team === player.team;
            feed.showBanner(ours ? `Point ${point.id} captured` : `The enemy captured point ${point.id}`, 3, ours ? "good" : "bad");
        });
        match.on("pointCapturing", (point, team) => {
            const ours = team === player.team;
            feed.showPopup(point.id, ours ? `Allies are capturing ${point.id}` : `Enemies are capturing ${point.id}`, ours ? "ally" : "enemy");
        });
        // Towing and crew actions.
        const controller = this.controller;
        controller.notify = (key, text, kind) => feed.showPopup(key, text, kind);
        match.on("towRequest", (from, to) => {
            if (to !== player || from === player) return;
            controller.towOffer = { from, until: match.time + 10 };
            feed.showPopup("0", `${from.name} wants to tow you. Press 0 to agree`, "ally", 8);
        });
        match.on("towDeclined", (from, to) => {
            if (from === player) feed.showPopup("0", `${to.name} didn't agree to a tow`, "enemy");
        });
        match.on("towStart", (tower, towed) => {
            if (tower === player) feed.showPopup("0", `Towing ${towed.name}. Press 0 to let go`, "ally", 5);
            else if (towed === player) feed.showPopup("0", `${tower.name} is towing you. Press 0 to let go`, "ally", 5);
        });
        match.on("towEnd", (tower, towed, reason) => {
            if (tower !== player && towed !== player) return;
            feed.showPopup("0", reason === "snapped" ? "The tow cable snapped" : "Tow cable let go", "");
        });
        match.on("action", (vehicle, name) => {
            if (vehicle !== player) return;
            if (name === "ext") feed.showPopup("6", "Putting out the fire", "ally", 2.5);
            if (name === "crew") feed.showPopup("=", "New crew climbing in. Stay in the point for 8 s", "ally", 4);
        });
        match.on("actionDone", (vehicle, name) => {
            if (vehicle !== player) return;
            if (name === "ext") feed.showPopup("6", "Fire is out", "ally");
            if (name === "crew") feed.showPopup("=", "Crew back to full strength", "ally");
        });
        match.on("rearmStart", vehicle => {
            if (vehicle === player) feed.showPopup("1", "Rearming: stay still in the point", "ally", 3);
        });
        match.on("rearmDone", vehicle => {
            if (vehicle === player) feed.showPopup("1", "Ammunition full", "ally");
        });
        match.on("actionCancelled", (vehicle, name) => {
            if (vehicle === player && name === "crew") feed.showPopup("=", "Crew change stopped: you left the point", "enemy");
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

        const watching = !this.paused || !!this.options.net;
        if (this.killCam) {
            this.killCam.update(dt, !this.paused);
            if (this.killCam.done) {
                this.killCam.dispose();
                this.killCam = null;
                // If the battle ended meanwhile, go straight to the result.
                if (this.result) {
                    this.end(this.result);
                    return;
                }
                this.startSpectating();
            }
        } else if (this.spectator) {
            if (watching) this.spectator.update(dt, !this.paused);
            if (this.spectator.leave) {
                this.spectator.leave = false;
                if (!this.result) this.end(this.deathResult());
                return;
            }
        } else {
            controller.rig.update(dt);
            controller.updateAim();
            controller.draw();
        }
        // Countdown to the start of the shooting.
        const grace = Math.ceil(this.match.graceLeft);
        if (grace !== this.graceShown && this.graceShown !== 0) {
            if (grace > 0) this.feed.showBanner(`Guns free in ${grace}`, 1.2);
            else this.feed.showBanner("Capture points A, B and C", 4);
            this.graceShown = grace;
        }

        const viewed = this.spectator?.viewed;
        const view = viewed && viewed.team === this.player.team ? viewed : this.player;
        this.feed.update(dt);
        this.objectiveHud.update(view);
        // No tags while the kill cam replays the shot that got you.
        this.nameTags.update(this.killCam && !this.spectator ? null : view);
        this.minimap.update(dt, view, this.match.vehicles);
        this.updateEdgeWarning();

        if (this.deathTimer > 0) {
            this.deathTimer -= dt;
            if (this.deathTimer <= 0) this.startKillCam();
        }
        if (this.finishTimer > 0) {
            // Let the kill camera finish first: losing your last tank ends
            // the battle at once, but you still get to see the shot.
            const replaying = this.deathTimer > 0 || this.killCam;
            this.finishTimer = Math.max(replaying ? 0.01 : 0, this.finishTimer - dt);
            if (this.finishTimer <= 0) this.end(this.result);
        }
    }

    // The fatal shell's flight, if it can be found.
    findFatalShell() {
        const killer = this.killedBy;
        if (!killer) return null;
        const match = this.match;
        const mine = entry => entry.owner === killer &&
            (entry.endVehicle === this.player || entry.path[entry.path.length - 1].distanceTo(this.player.centre) < 8);
        // The last shell from the killer to reach us by the time we died
        // (a little later on a client, whose shells land after the host's).
        let found = null;
        for (const entry of match.recentShells) {
            if (entry.endedAt > this.deathTime + 1 || this.deathTime - entry.endedAt > 20) continue;
            if (!mine(entry)) continue;
            if (!found || Math.abs(entry.endedAt - this.deathTime) < Math.abs(found.endedAt - this.deathTime)) found = entry;
        }
        if (found) return found;
        // Still in the air on this computer (multiplayer delay).
        const flying = match.shells.filter(e => e.owner === killer).pop();
        if (flying && flying.path.length > 1) {
            return { owner: killer, shell: flying.shell, path: flying.path.slice(), times: flying.times.slice() };
        }
        return null;
    }

    startKillCam() {
        this.hud.setVisible(false);
        this.feed.banner.classList.add("hidden");
        this.feed.bannerTimer = 0;
        const status = document.getElementById("vehicle-status");
        if (status) status.style.display = "none";
        this.player.hull.visible = true;
        const last = this.fatalIncoming || this.lastIncoming;
        const incoming = last && last.attacker === this.killedBy ? last.report : null;
        this.killCam = new KillCam(this.match, this.world.camera, this.input, {
            victim: this.player,
            killer: this.killedBy,
            flight: this.findFatalShell(),
            report: incoming,
            cause: this.deathCause
        });
    }

    startSpectating() {
        this.spectator = new Spectator(this.match, this.world.camera, this.input, {
            player: this.player,
            leaveLabel: this.options.net ? "back to lobby" : "back to menu"
        });
    }

    deathResult() {
        return { outcome: "destroyed", reason: this.player.destroyCause ? `Cause: ${this.player.destroyCause}` : "" };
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
        this.player.controls.mgFire = false;
        this.hud.setVisible(!paused && this.player.alive);
        this.objectiveHud.setVisible(!paused);
        this.nameTags.setVisible(!paused);
    }

    updateEdgeWarning() {
        const p = this.player;
        const area = this.world.playArea;
        let text = "";
        if (p.alive && !this.killCam && !this.spectator && area && !this.paused) {
            const { x, z } = p.hull.position;
            const d = Math.min(x - area.minX, area.maxX - x, z - area.minZ, area.maxZ - z);
            const depth = this.world.waterDepthAt?.(x, z) ?? 0;
            if (depth > 1.4) text = "Water too deep: the engine is flooding";
            else if (depth > 1.0) text = "Deep water ahead";
            else if (d < 30) text = "Edge of the battle area";
        }
        if (this.edgeWarning.textContent !== text && text) this.edgeWarning.textContent = text;
        this.edgeWarning.style.display = text ? "" : "none";
    }

    // Host keeps the battle running after leaving it: nothing on screen.
    hideScreen() {
        this.edgeWarning.style.display = "none";
        this.killCam?.dispose();
        this.spectator?.dispose();
        this.killCam = this.spectator = null;
        this.hud.setVisible(false);
        this.objectiveHud.setVisible(false);
        this.nameTags.setVisible(false);
        for (const e of [this.feed.root, this.feed.incoming, this.feed.kills, this.feed.banner, this.feed.popups]) e.style.display = "none";
    }

    dispose() {
        this.edgeWarning.remove();
        this.killCam?.dispose();
        this.spectator?.dispose();
        this.killCam = this.spectator = null;
        this.options.net?.detach();
        this.controller.dispose();
        this.hud.dispose();
        this.feed.dispose();
        this.objectiveHud.dispose();
        this.nameTags.dispose();
        this.objectives.dispose();
        this.match.dispose();
        const status = document.getElementById("vehicle-status");
        if (status) {
            status.innerHTML = "";
            status.style.display = "";
        }
    }
}
