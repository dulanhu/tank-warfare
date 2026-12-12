
import { Tank } from "./entities/Tank.js";
import { Shell } from "./entities/Shell.js";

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

        this.shells = [];
        this.ammo = 50;
        this.reloadTime = 0;
        this.reloadDelay = 25;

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

        canvas.addEventListener("mousedown", e => {
            if (e.button === 0) {
                this.fire();
            }
        });
    }

    fire() {
        if (this.reloadTime > 0 || this.ammo <= 0) {
            return;
        }

        const angle = this.player.turretAngle;

        // Spawn shell in front of the turret
        const spawnDistance = 48;

        const x = this.player.x +
            Math.sin(angle) * spawnDistance;

        const y = this.player.y -
            Math.cos(angle) * spawnDistance;

        this.shells.push(
            new Shell(x, y, angle)
        );

        this.ammo--;
        this.reloadTime = this.reloadDelay;

        document.getElementById("ammo").textContent =
            this.ammo;
    }

    update(timestamp) {
        this.player.update(
            this.keys,
            this.mouse,
            this.camera,
            this.canvas
        );

        if (this.reloadTime > 0) {
            this.reloadTime--;
        }

        // Update projectiles
        for (const shell of this.shells) {
            shell.update();
        }

        this.shells = this.shells.filter(
            shell => shell.active
        );

        // Camera follows player
        this.camera.x = this.player.x -
            this.canvas.width / 2;

        this.camera.y = this.player.y -
            this.canvas.height / 2;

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

        for (
            let x = -this.camera.x % gridSize;
            x < this.canvas.width;
            x += gridSize
        ) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, this.canvas.height);
            ctx.stroke();
        }

        for (
            let y = -this.camera.y % gridSize;
            y < this.canvas.height;
            y += gridSize
        ) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(this.canvas.width, y);
            ctx.stroke();
        }

        // Render shells
        for (const shell of this.shells) {
            shell.render(ctx, this.camera);
        }

        // Render player
        this.player.render(ctx, this.camera);
    }
}
