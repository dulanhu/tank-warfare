import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { World } from "./world.js";
import { Input } from "./controls/Input.js";
import { Menu } from "./ui/Menu.js";
import { Session } from "./game/Session.js";
import { Tutorial } from "./game/Tutorial.js";
import { Lobby } from "./net/Lobby.js";
import { NetBattle } from "./net/NetBattle.js";
import { VILLAGE } from "./world/layout.js";

// Starts the game: the world is built once, then the menu leads into
// practice battles, the tutorial or multiplayer, and back again.

const container = document.getElementById("game-container");
const world = new World(container);
const input = new Input(world.renderer.domElement);
const canvas = world.renderer.domElement;

let session = null;      // the battle being played
let tutorial = null;     // set while the tutorial runs (wraps a session)
let lobby = null;        // multiplayer lobby, if in one
let lobbyError = "";
let backgroundSession = null; // host: battle still running for others

const menu = new Menu({
    onPractice: settings => startPractice(settings),
    onTutorial: () => startTutorial(),
    onCreateLobby: name => createLobby(name),
    onJoinLobby: (code, name) => joinLobby(code, name),
    onLobbyTeam: team => lobby?.setTeam(team),
    onLobbyBots: (blue, red, difficulty) => lobby?.setBots(blue, red, difficulty),
    onLobbyStart: () => {
        lobbyError = lobby?.start() || "";
        if (lobbyError) showLobby();
    },
    onLobbyEndBattle: () => endHostedBattle(),
    onLeaveLobby: () => leaveLobby(),
    onResume: () => resume(),
    onLeave: () => leaveBattle(),
    onMainMenu: result => {
        if (result.toLobby && lobby && !lobby.closed) showLobby();
        else menu.showMain();
    }
});

// ----------------------------------------------------------------------
// Battles

function lockPointer() {
    canvas.requestPointerLock?.();
}

function startPractice(settings) {
    const roster = [{ id: "you", name: "You", team: 0, kind: "player" }];
    for (let i = 0; i < settings.allies; i++) roster.push({ id: `ally-${i}`, team: 0, kind: "bot" });
    for (let i = 0; i < settings.enemies; i++) roster.push({ id: `enemy-${i}`, team: 1, kind: "bot" });

    session = new Session({
        world,
        input,
        playerTeam: 0,
        roster,
        difficulty: settings.difficulty,
        onEnd: result => {
            result.again = () => startPractice(settings);
            result.againLabel = "Play again";
            finishBattle(result);
        }
    });
    menu.hide();
    lockPointer();
}

function startTutorial() {
    tutorial = new Tutorial(world, input, () => {
        finishBattle({
            outcome: tutorial?.finished ? "tutorial" : "destroyed",
            reason: tutorial?.finished ? "You know the basics. Try a practice battle against bots next." : "Your tank was destroyed during the tutorial.",
            again: () => startTutorial(),
            againLabel: tutorial?.finished ? "Repeat tutorial" : "Try again"
        });
    });
    session = tutorial.session;
    menu.hide();
    lockPointer();
}

function finishBattle(result) {
    document.exitPointerLock?.();
    const ending = session;
    const endingTutorial = tutorial;
    session = null;
    tutorial = null;

    // In multiplayer the host's computer runs the battle for everyone, so
    // it keeps going in the background until the battle is over.
    if (ending.options.net?.isHost && lobby && !lobby.closed && !ending.objectives.over && result.outcome !== "ended") {
        ending.background = true;
        ending.hideScreen();
        backgroundSession = ending;
    } else if (endingTutorial) {
        endingTutorial.dispose();
    } else {
        ending.dispose();
        if (ending.options.net?.isHost) lobby?.battleOver();
    }
    if (result.stats && result.outcome === "tutorial") result.stats = null;
    if (ending.options.net) {
        result.toLobby = true;
        result.backLabel = "Back to lobby";
        result.again = null;
    }
    resetMenuCamera();
    menu.showResult(result);
}

function resume() {
    menu.hide();
    session?.setPaused(false);
    tutorial?.setPaused(false);
    lockPointer();
}

function leaveBattle() {
    if (!session) return menu.showMain();
    if (session.options.net) {
        session.end({ outcome: "destroyed", reason: "You left the battle." });
        return;
    }
    if (tutorial) tutorial.dispose();
    else session.dispose();
    session = null;
    tutorial = null;
    resetMenuCamera();
    menu.showMain();
}

input.onLockChange = locked => {
    session?.hud.setLocked(locked);
    // Losing the mouse (Esc) pauses a practice battle; a multiplayer
    // battle keeps running, so it only shows the menu.
    if (!locked && session && !session.ended && !menu.visible) {
        session.setPaused(true);
        tutorial?.setPaused(true);
        menu.showPause();
    }
};

// ----------------------------------------------------------------------
// Multiplayer

function showLobby() {
    if (!lobby) return menu.showMultiplayer();
    menu.showLobby({ ...lobby.view(), error: lobbyError });
}

function setupLobby(newLobby) {
    lobby = newLobby;
    lobbyError = "";
    lobby.onChange = () => {
        // Refresh the lobby screen only while it is showing.
        if (!session && menu.visible && menu.root.querySelector(".lobby-code")) showLobby();
    };
    lobby.onStart = (roster, difficulty) => startNetBattle(roster, difficulty);
    lobby.onClosed = reason => {
        const closing = lobby;
        lobby = null;
        if (backgroundSession) {
            backgroundSession.dispose();
            backgroundSession = null;
        }
        if (session?.options.net && !session.ended) {
            session.end({ outcome: "disconnected", reason });
        } else if (closing && !session) {
            menu.showMultiplayer(reason);
        }
    };
    showLobby();
}

async function createLobby(name) {
    menu.showMessage("MULTIPLAYER", "Creating a lobby…", null);
    try {
        setupLobby(await Lobby.create(name));
    } catch (error) {
        menu.showMultiplayer(error.message);
    }
}

async function joinLobby(code, name) {
    menu.showMessage("MULTIPLAYER", `Joining lobby ${code}…`, null);
    try {
        setupLobby(await Lobby.join(code, name));
    } catch (error) {
        menu.showMultiplayer(error.message);
    }
}

function leaveLobby() {
    const leaving = lobby;
    lobby = null;
    if (backgroundSession) {
        backgroundSession.dispose();
        backgroundSession = null;
    }
    leaving?.leave();
    menu.showMultiplayer();
}

function startNetBattle(rosterIn, difficulty) {
    if (backgroundSession) {
        backgroundSession.dispose();
        backgroundSession = null;
    }
    if (session) leaveBattle();

    const net = new NetBattle(lobby);
    const me = rosterIn.find(e => e.id === lobby.selfId);
    if (!me) return; // joined after the start: wait in the lobby
    const roster = rosterIn.map(e => ({
        id: e.id,
        name: e.id === lobby.selfId ? `${e.name}` : e.name,
        team: e.team,
        kind: e.id === lobby.selfId ? "player" : (lobby.isHost && !e.human ? "bot" : "remote")
    }));

    session = new Session({
        world,
        input,
        playerTeam: me.team,
        roster,
        difficulty,
        net,
        onEnd: result => finishBattle(result),
        onBackgroundEnd: () => {
            if (backgroundSession) {
                backgroundSession.dispose();
                backgroundSession = null;
            }
            lobby?.battleOver();
        }
    });
    menu.hide();
    lockPointer();
}

// Host: stop the battle for everyone.
function endHostedBattle() {
    const running = session?.options.net ? session : backgroundSession;
    if (!running || !lobby?.isHost) return;
    running.objectives.finish(-1, "host");
}

// ----------------------------------------------------------------------
// Menu background: a slow flight around the village.

const menuTarget = new THREE.Vector3(VILLAGE.x, 0, VILLAGE.z);
let menuAngle = 0.6;

function resetMenuCamera() {
    world.followTarget = menuTarget;
    world.camera.fov = 55;
    world.camera.updateProjectionMatrix();
}

function updateMenuCamera(dt) {
    menuAngle += dt * 0.025;
    const radius = 240;
    const x = VILLAGE.x + Math.cos(menuAngle) * radius;
    const z = VILLAGE.z + Math.sin(menuAngle) * radius;
    const ground = world.getHeightAt(x, z);
    world.camera.position.set(x, Math.max(ground + 40, 70), z);
    world.camera.lookAt(VILLAGE.x, 8, VILLAGE.z);
}

resetMenuCamera();

// ----------------------------------------------------------------------

const clock = new THREE.Clock();
const hudElement = document.getElementById("hud");
let hudShown = true;

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    // A practice battle stops while paused; a multiplayer one can't.
    const paused = session && session.paused && !session.options.net;
    if (tutorial && !paused) tutorial.update(dt);
    else if (session && !paused) session.update(dt);
    if (backgroundSession) backgroundSession.update(dt);
    if (!session) updateMenuCamera(dt);
    const showHud = !!session;
    if (showHud !== hudShown) {
        hudShown = showHud;
        hudElement.style.display = showHud ? "" : "none";
    }

    input.endFrame();
    world.render();
}

animate();

// For testing from the browser console.
window.tankGame = { world, input, menu, get session() { return session; }, get lobby() { return lobby; }, get tutorial() { return tutorial; } };
