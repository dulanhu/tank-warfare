
import { Game } from "./game.js";

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();

const game = new Game(canvas, ctx);

function loop(timestamp) {
    game.update(timestamp);
    game.render();

    requestAnimationFrame(loop);
}

requestAnimationFrame(loop);

