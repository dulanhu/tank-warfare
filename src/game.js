
import { Tank } from "./entities/Tank.js";

export class Game {
    constructor(canvas, ctx) {
        this.canvas = canvas;
        this.ctx = ctx;

        this.world = {
            width: 2000,
            height: 2000
        };

        this.camera = { x: 0, y: 0 };

        this.player = new Tank(1000, 1000);

        this.keys = {};
        this.mouse = { x: 0, y: 0 };

        window.addEventListener("keydown", e => {
            this.keys[e.key.toLowerCase()] = true;
        });

        window.addEventListener("keyup", e => {
            this.keys[e.key.toLowerCase()] = false;
        });

        canvas.addEventListener("mousemove", e => {
            const rect = canvas.getBoundingClientRect();

            this.mouse.x = e.clientX - rect.left;
            this.mouse.y = e.clientY - rect.top;
        });
    }

    update(timestamp) {
        this.player.update(
            this.keys,
            this.mouse,
            this.camera,
            this.canvas
        );

        // Camera follows player
        this.camera.x = this.player.x -
            this.canvas.width / 2;

        this.camera.y = this.player.y -
            this.canvas.height / 2;

        // Keep camera within world boundaries
        this.camera.x = Math.max(
            0,
            Math.min(
                this.camera.x,
                this.world.width - this.canvas.width
            )
        );

        this.camera.y = Math.max(
            0,
            Math.min(
                this.camera.y,
                this.world.height - this.canvas.height
            )
        );
    }

    render() {
        const ctx = this.ctx;

        ctx.clearRect(
            0, 0,
            this.canvas.width,
            this.canvas.height
        );

        // Terrain
        ctx.fillStyle = "#46553b";
        ctx.fillRect(
            0, 0,
            this.canvas.width,
            this.canvas.height
        );

        // Terrain grid
        ctx.strokeStyle = "rgba(20,30,15,0.2)";
        ctx.lineWidth = 1;

        const gridSize = 100;

        for (let x = -this.camera.x % gridSize;
             x < this.canvas.width;
             x += gridSize) {

            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, this.canvas.height);
            ctx.stroke();
        }

        for (let y = -this.camera.y % gridSize;
             y < this.canvas.height;
             y += gridSize) {

            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(this.canvas.width, y);
            ctx.stroke();
        }

        this.player.render(ctx, this.camera);
    }
}
