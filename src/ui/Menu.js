// Main menu, battle setup, lobby, pause and result screens. Plain DOM.

import { MAPS, getMap } from "../maps/maps.js";
import { WEATHER } from "../world/weather.js";
import { VEHICLE_LIST, getVehicleType } from "../vehicles/types.js";

const VEHICLE_CHOICES = VEHICLE_LIST.map(t => [t.id, t.name]);
const BOT_VEHICLE_CHOICES = [["mixed", "Mixed"], ...VEHICLE_CHOICES];

export const HOW_TO_WIN = [
    "Win the fight for the three capture points: A, B and C.",
    "Drive into a point's circle with no enemy inside to capture it. More tanks capture faster. An enemy point turns neutral first, then yours.",
    "Both teams start with 600 points. A team loses 1 point every 2 seconds for each capture point the other team holds, and twice as fast if the other team holds all three.",
    "Every vehicle a team loses costs it 40 points.",
    "A team loses when its points reach 0 or all its tanks are destroyed.",
    "You have one tank. If it is destroyed, the kill cam replays the shot that got you, then you can watch your team or go back to the menu."
];

export const TIPS = [
    "Turn your front armour slightly towards the enemy. The angled front stops many shells; the flat sides and rear do not.",
    "Aim for weak spots: the hull side, the lower front plate and the rear. The gun mantlet is the thickest armour.",
    "Use cover: walls, rocks, wrecks and the low earth banks. Park behind a bank so only your turret shows.",
    "Watch the hit card after every shot. It tells you if the shell went in, bounced or was stopped, and what it broke."
];

export const CONTROLS = [
    ["Mouse", "Aim (turret and machine gun follow)"],
    ["Left click", "Fire the main gun"],
    ["Space (hold)", "Fire the machine gun (R3: the spotting rifle)"],
    ["Shift", "Gunner's sight on or off"],
    ["Right click", "Sight: change zoom. Outside: hold to zoom"],
    ["Mouse wheel", "Sight: set the range. Outside: camera distance"],
    ["R", "Rangefinder: measure the distance to what you aim at"],
    ["W / S", "Forward / brake and reverse"],
    ["A / D", "Turn (the wheeled R3 can't turn on the spot)"],
    ["1 / 2 / 3", "Choose the shell (the bar at the bottom shows which is which)"],
    ["6", "Fire extinguisher, when your tank is burning"],
    ["0", "Ask a teammate close by for a tow, agree to one, or let go"],
    ["=", "New crew, inside a capture point your team holds"],
    ["Sit still", "Rearm: stop inside a capture point your team holds"],
    ["C (hold)", "Look around without moving the gun"],
    ["Esc", "Pause"]
];

function el(tag, className, parent, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
}

function button(parent, text, onClick, className = "") {
    const b = el("button", `menu-button ${className}`, parent, text);
    b.addEventListener("click", e => {
        e.stopPropagation();
        onClick();
    });
    return b;
}

export class Menu {
    constructor(handlers) {
        this.handlers = handlers;
        this.root = el("div", "menu-root", document.body);
        this.root.addEventListener("mousedown", e => e.stopPropagation());
        this.settings = this.loadSettings();
        this.showMain();
    }

    loadSettings() {
        try {
            return { enemies: 6, allies: 3, difficulty: "normal", name: "", map: "random", weather: "random", vehicle: "t54", botVehicles: "mixed", ...JSON.parse(localStorage.getItem("tw-settings") || "{}") };
        } catch {
            return { enemies: 6, allies: 3, difficulty: "normal", name: "", map: "random", weather: "random", vehicle: "t54", botVehicles: "mixed" };
        }
    }

    saveSettings() {
        try {
            localStorage.setItem("tw-settings", JSON.stringify(this.settings));
        } catch { /* private mode */ }
    }

    clear(className = "") {
        this.root.innerHTML = "";
        this.root.className = `menu-root ${className}`;
        this.root.style.display = "";
        const panel = el("div", "menu-panel", this.root);
        return panel;
    }

    hide() {
        this.root.style.display = "none";
    }

    get visible() {
        return this.root.style.display !== "none";
    }

    header(panel, title, subtitle) {
        el("div", "menu-title", panel, title);
        if (subtitle) el("div", "menu-subtitle", panel, subtitle);
    }

    // --- Screens ----------------------------------------------------------

    showMain() {
        const panel = this.clear("main");
        this.header(panel, "TANK WARFARE", "T-54 or R3 T106 FA · five maps · capture the points");
        const goal = el("div", "menu-goal", panel);
        el("b", "", goal, "Goal: ");
        goal.append("capture and hold points A, B and C. Each point you hold drains the enemy's score. Bring their score to 0 or destroy all their tanks to win.");

        const list = el("div", "menu-buttons", panel);
        button(list, "Practice vs bots", () => this.showPractice(), "primary");
        button(list, "Multiplayer", () => this.showMultiplayer());
        button(list, "Tutorial", () => this.handlers.onTutorial());
        button(list, "How to win", () => this.showHowTo());
        button(list, "Controls", () => this.showControls());
        el("div", "menu-footer", panel, "New here? Start with the tutorial. It takes about three minutes.");
    }

    showHowTo() {
        const panel = this.clear();
        this.header(panel, "HOW TO WIN");
        const ol = el("ol", "menu-list", panel);
        for (const line of HOW_TO_WIN) el("li", "", ol, line);
        el("div", "menu-section", panel, "Tips");
        const ul = el("ul", "menu-list", panel);
        for (const line of TIPS) el("li", "", ul, line);
        const row = el("div", "menu-buttons row", panel);
        button(row, "Back", () => this.showMain());
    }

    showControls() {
        const panel = this.clear();
        this.header(panel, "CONTROLS");
        const table = el("table", "menu-table", panel);
        for (const [key, what] of CONTROLS) {
            const tr = el("tr", "", table);
            el("td", "key", tr, key);
            el("td", "", tr, what);
        }
        const row = el("div", "menu-buttons row", panel);
        button(row, "Back", () => this.showMain());
    }

    numberField(parent, label, key, min, max) {
        const row = el("div", "menu-field", parent);
        el("label", "", row, label);
        const minus = el("button", "step", row, "−");
        const value = el("span", "value", row, String(this.settings[key]));
        const plus = el("button", "step", row, "+");
        const set = v => {
            this.settings[key] = Math.max(min, Math.min(max, v));
            value.textContent = String(this.settings[key]);
            this.saveSettings();
        };
        minus.addEventListener("click", () => set(this.settings[key] - 1));
        plus.addEventListener("click", () => set(this.settings[key] + 1));
        return set;
    }

    choiceField(parent, label, key, options, onChange = null) {
        const row = el("div", "menu-field", parent);
        el("label", "", row, label);
        const group = el("div", "choices", row);
        const buttons = options.map(([value, text]) => {
            const b = el("button", "choice", group, text);
            b.addEventListener("click", () => {
                this.settings[key] = value;
                this.saveSettings();
                buttons.forEach(x => x.classList.toggle("selected", x === b));
                onChange?.(value);
            });
            if (this.settings[key] === value) b.classList.add("selected");
            return b;
        });
    }

    // Your vehicle, with a line about it.
    vehicleField(panel, onChange) {
        const s = this.settings;
        if (!VEHICLE_CHOICES.some(([id]) => id === s.vehicle)) s.vehicle = "t54";
        this.choiceField(panel, "Your vehicle", "vehicle", VEHICLE_CHOICES, value => onChange(value));
        const type = getVehicleType(s.vehicle);
        el("div", "menu-note", panel, `${type.fullName}: ${type.summary}`);
    }

    showPractice() {
        const panel = this.clear();
        this.header(panel, "PRACTICE VS BOTS", "You and your allied bots (blue) against enemy bots (red).");
        this.vehicleField(panel, () => this.showPractice());
        this.choiceField(panel, "Bot vehicles", "botVehicles", BOT_VEHICLE_CHOICES);
        this.numberField(panel, "Enemy bots", "enemies", 1, 15);
        this.numberField(panel, "Allied bots", "allies", 0, 14);
        this.choiceField(panel, "Bot skill", "difficulty", [["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]]);

        // Map and weather. Random spins the reel at the start.
        const s = this.settings;
        if (s.map !== "random" && !MAPS.some(m => m.id === s.map)) s.map = "random";
        this.choiceField(panel, "Map", "map", [["random", "Random"], ...MAPS.map(m => [m.id, m.name])], () => {
            this.settings.weather = "random";
            this.saveSettings();
            this.showPractice();
        });
        const weathers = s.map === "random" ? [] : getMap(s.map).weathers;
        if (s.weather !== "random" && !weathers.includes(s.weather)) s.weather = "random";
        this.choiceField(panel, "Weather", "weather", [["random", "Random"], ...weathers.map(id => [id, WEATHER[id].name])]);
        if (s.map !== "random") {
            const map = getMap(s.map);
            el("div", "menu-note", panel, `${map.name}, ${map.size}: ${map.description}`);
        }

        const row = el("div", "menu-buttons row", panel);
        button(row, "Back", () => this.showMain());
        button(row, "Start battle", () => this.handlers.onPractice({ ...this.settings }), "primary");
    }

    showMultiplayer(error = "") {
        const panel = this.clear();
        this.header(panel, "MULTIPLAYER", "Play with friends. One player creates a lobby and shares the code; the others join with it.");
        const nameRow = el("div", "menu-field", panel);
        el("label", "", nameRow, "Your name");
        const name = el("input", "text-input", nameRow);
        name.maxLength = 16;
        name.value = this.settings.name || "";
        name.placeholder = "Commander";
        name.addEventListener("input", () => {
            this.settings.name = name.value.trim();
            this.saveSettings();
        });

        const create = el("div", "menu-buttons", panel);
        button(create, "Create lobby", () => this.handlers.onCreateLobby(this.playerName()), "primary");

        el("div", "menu-section", panel, "Join a friend's lobby");
        const joinRow = el("div", "menu-field", panel);
        const code = el("input", "text-input code-input", joinRow);
        code.maxLength = 6;
        code.placeholder = "CODE";
        code.addEventListener("input", () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); });
        const join = () => {
            if (code.value.length < 4) return;
            this.handlers.onJoinLobby(code.value, this.playerName());
        };
        code.addEventListener("keydown", e => { if (e.key === "Enter") join(); });
        button(joinRow, "Join", join, "primary");

        if (error) el("div", "menu-error", panel, error);
        const row = el("div", "menu-buttons row", panel);
        button(row, "Back", () => this.showMain());
        button(row, "Check my connection", () => this.showConnectionCheck());
    }

    // Runs the connection check and lists each piece as it finishes.
    showConnectionCheck() {
        const panel = this.clear();
        this.header(panel, "CONNECTION CHECK", "Checks what multiplayer needs on this network. It takes about 20 seconds.");
        const list = el("div", "net-check", panel);
        const lines = new Map();
        const summary = el("div", "menu-text", panel, "");
        const row = el("div", "menu-buttons row", panel);
        const back = button(row, "Back", () => {
            this.checking = null;
            this.showMultiplayer();
        });
        const run = this.checking = {};
        const onStep = (id, state, text) => {
            if (this.checking !== run) return;
            let line = lines.get(id);
            if (!line) {
                line = el("div", "net-check-line", list);
                lines.set(id, line);
            }
            line.className = `net-check-line ${state}`;
            line.textContent = `${state === "ok" ? "✓" : state === "fail" ? "✗" : "…"} ${text}`;
        };
        this.handlers.onCheckConnection(onStep).then(result => {
            if (this.checking !== run) return;
            summary.textContent = result.text;
            summary.className = `menu-text ${result.ok ? "net-check-good" : "menu-error"}`;
        }).catch(() => {
            if (this.checking !== run) return;
            summary.textContent = "The check couldn't run in this browser.";
            summary.className = "menu-error";
        });
        back.focus?.();
    }

    playerName() {
        return (this.settings.name || "").slice(0, 16) || `Player ${Math.floor(100 + Math.random() * 900)}`;
    }

    showMessage(title, text, backLabel = "Back", onBack = () => this.showMain()) {
        const panel = this.clear();
        this.header(panel, title);
        el("div", "menu-text", panel, text);
        const row = el("div", "menu-buttons row", panel);
        if (backLabel) button(row, backLabel, onBack);
        return panel;
    }

    // Lobby: the code, the players by team and, for the host, bot settings.
    showLobby(lobby) {
        const panel = this.clear();
        this.header(panel, "LOBBY", lobby.isHost ? "Share this code with your friends:" : "Waiting for the host to start the battle.");
        const codeBox = el("div", "lobby-code", panel, lobby.code);
        if (navigator.clipboard) {
            const copy = button(panel, "Copy code", () => {
                navigator.clipboard.writeText(lobby.code).then(() => { copy.textContent = "Copied"; }).catch(() => {});
            }, "small");
        }
        codeBox.title = "Lobby code";

        const teams = el("div", "lobby-teams", panel);
        for (const team of [0, 1]) {
            const col = el("div", `lobby-team team-${team}`, teams);
            el("div", "lobby-team-title", col, team === 0 ? "Blue team" : "Red team");
            for (const p of lobby.players.filter(p => p.team === team)) {
                el("div", `lobby-player${p.id === lobby.selfId ? " me" : ""}`, col,
                    p.name + (p.host ? " (host)" : "") + ` · ${getVehicleType(p.vehicle).name}`);
            }
            const bots = lobby.bots ? lobby.bots[team] : 0;
            if (bots) el("div", "lobby-player bot", col, `+ ${bots} bot${bots === 1 ? "" : "s"}`);
            button(col, "Join this team", () => this.handlers.onLobbyTeam(team), "small");
        }

        this.vehicleField(panel, value => this.handlers.onLobbyVehicle?.(value));

        if (lobby.isHost) {
            el("div", "menu-section", panel, "Bots to fill the teams");
            this.settings.mpBlueBots ??= 0;
            this.settings.mpRedBots ??= 0;
            const blue = this.numberField(panel, "Blue bots", "mpBlueBots", 0, 12);
            const red = this.numberField(panel, "Red bots", "mpRedBots", 0, 12);
            const botStart = panel.querySelectorAll(".menu-field").length;
            this.choiceField(panel, "Bot skill", "difficulty", [["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]]);
            this.choiceField(panel, "Bot vehicles", "botVehicles", BOT_VEHICLE_CHOICES);
            [...panel.querySelectorAll(".menu-field")].slice(botStart - 2).forEach(row =>
                row.querySelectorAll(".step, .choice").forEach(b =>
                    b.addEventListener("click", () => this.handlers.onLobbyBots(this.settings.mpBlueBots, this.settings.mpRedBots,
                        this.settings.difficulty, this.settings.botVehicles))));
            void blue; void red;
        }
        el("div", "menu-note", panel, `Each battle is on a random map with random weather (${MAPS.length} map${MAPS.length === 1 ? "" : "s"} so far).`);

        if (lobby.status) el("div", "menu-text small", panel, lobby.status);
        if (lobby.error) el("div", "menu-error", panel, lobby.error);

        const row = el("div", "menu-buttons row", panel);
        button(row, "Leave", () => this.handlers.onLeaveLobby());
        if (lobby.isHost && lobby.inBattle) button(row, "End battle for everyone", () => this.handlers.onLobbyEndBattle(), "danger");
        if (lobby.isHost && !lobby.inBattle) button(row, "Start battle", () => this.handlers.onLobbyStart(), "primary");
    }

    showPause() {
        const panel = this.clear("overlay");
        this.header(panel, "PAUSED");
        const list = el("div", "menu-buttons", panel);
        button(list, "Resume", () => this.handlers.onResume(), "primary");
        button(list, "How to win", () => {
            const p = this.clear("overlay");
            this.header(p, "HOW TO WIN");
            const ol = el("ol", "menu-list", p);
            for (const line of HOW_TO_WIN) el("li", "", ol, line);
            button(el("div", "menu-buttons row", p), "Back", () => this.showPause());
        });
        button(list, "Leave battle", () => this.handlers.onLeave(), "danger");
        el("div", "menu-footer", panel, "Click Resume to take control again.");
    }

    showResult(result) {
        const panel = this.clear("overlay result");
        const title = {
            victory: "VICTORY", defeat: "DEFEAT", ended: "BATTLE ENDED", disconnected: "DISCONNECTED", tutorial: "TUTORIAL COMPLETE"
        }[result.outcome] || "TANK DESTROYED";
        this.header(panel, title, result.reason || "");
        const stats = el("div", "result-stats", panel);
        for (const [label, value] of result.stats || []) {
            const row = el("div", "result-row", stats);
            el("span", "", row, label);
            el("span", "value", row, String(value));
        }
        const row = el("div", "menu-buttons row", panel);
        button(row, result.backLabel || "Main menu", () => this.handlers.onMainMenu(result));
        if (result.again) button(row, result.againLabel || "Play again", () => result.again(), "primary");
    }
}
