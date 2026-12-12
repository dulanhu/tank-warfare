
import { Tank } from "./entities/Tank.js";
import { Shell } from "./entities/Shell.js";
import { EnemyAI } from "./ai/EnemyAI.js";
import { Obstacle } from "./entities/Obstacle.js";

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

        this.enemies = [
            new EnemyAI(600, 600),
            new EnemyAI(1400, 700),
            new EnemyAI(700, 1400),
            new EnemyAI(1500, 1400)
        ];

        this.shells = [];

        this.ammo = 50;
        this.reloadTime = 0;
        this.reloadDelay = 25;

        this.keys = {};
        this.mouse = { x: 0, y: 0 };

        // Battlefield obstacles
        this.obstacles = [
            new Obstacle(350, 350, "tree", 35),
            new Obstacle(450, 400, "tree", 30),
            new Obstacle(500, 300, "rock", 25),

            new Obstacle(1250, 350, "building", 55),
            new Obstacle(1450, 450, "rock", 35),

            new Obstacle(350, 1100, "building", 60),
            new Obstacle(550, 1200, "tree", 35),

            new Obstacle(1450, 1100, "tree", 40),
            new Obstacle(1600, 1200, "rock", 35),

            new Obstacle(1000, 500, "tree", 40),
            new Obstacle(850, 700, "rock", 30),
            new Obstacle(1200, 1500, "building", 50),

            new Obstacle(1750, 650, "tree", 40),
            new Obstacle(300, 1650, "tree", 45)
        ];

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

    // Check tank collision with obstacles
    collidesWithObstacle(x, y, tankRadius = 27) {
        return this.obstacles.some(obstacle => {
            const distance = Math.hypot(
                x - obstacle.x,
                y - obstacle.y
            );

            return distance <
                tankRadius + obstacle.radius;
        });
    }

    fire() {
        if (this.reloadTime > 0 || this.ammo <= 0) {
            return;
        }

        const angle = this.player.turretAngle;
        const distance = 48;

        const x = this.player.x +
            Math.sin(angle) * distance;

        const y = this.player.y -
            Math.cos(angle) * distance;

        this.shells.push(
            new Shell(x, y, angle, "player")
        );

        this.ammo--;
        this.reloadTime = this.reloadDelay;

        document.getElementById("ammo").textContent =
            this.ammo;
    }

    update(timestamp) {
        // Save previous player position
        const oldPlayerX = this.player.x;
        const oldPlayerY = this.player.y;

        // Update player
        this.player.update(
            this.keys,
            this.mouse,
            this.camera,
            this.canvas
        );

        // Prevent player from entering obstacles
        if (this.collidesWithObstacle(
            this.player.x,
            this.player.y
        )) {
            this.player.x = oldPlayerX;
            this.player.y = oldPlayerY;
            this.player.speed = 0;
        }

        // World boundaries
        this.player.x = Math.max(
            30,
            Math.min(this.player.x, this.world.width - 30)
        );

        this.player.y = Math.max(
            30,
            Math.min(this.player.y, this.world.height - 30)
        );

        if (this.reloadTime > 0) {
            this.reloadTime--;
        }

        // Update enemies
        for (const enemy of this.enemies) {
            const oldX = enemy.x;
            const oldY = enemy.y;

            enemy.update(this.player, this.shells);

            if (this.collidesWithObstacle(
                enemy.x,
                enemy.y
            )) {
                enemy.x = oldX;
                enemy.y = oldY;
            }
        }

        // Update shells
        for (const shell of this.shells) {
            shell.update();

            // Shells disappear when hitting obstacles
            if (this.obstacles.some(obstacle => {
                const distance = Math.hypot(
                    shell.x - obstacle.x,
                    shell.y - obstacle.y
                );

                return distance < obstacle.radius;
            })) {
                shell.active = false;
            }

            // Remove shells outside the world
            if (
                shell.x < 0 ||
                shell.y < 0 ||
                shell.x > this.world.width ||
                shell.y > this.world.height
            ) {
                shell.active = false;
            }
        }

        // Projectile collisions
        for (const shell of this.shells) {
            if (!shell.active) continue;

            if (shell.owner === "player") {
                for (const enemy of this.enemies) {
                    if (!enemy.active) continue;

                    const distance = Math.hypot(
                        shell.x - enemy.x,
                        shell.y - enemy.y
                    );

                    if (distance < 30) {
                        enemy.health -= 25;
                        shell.active = false;

                        if (enemy.health <= 0) {
                            enemy.active = false;
                        }

                        break;
                    }
                }
            }

            if (shell.owner === "enemy") {
                const distance = Math.hypot(
                    shell.x - this.player.x,
                    shell.y - this.player.y
                );

                if (distance < 30) {
                    this.player.health = Math.max(
                        0,
                        this.player.health - 10
                    );

                    shell.active = false;

                    document.getElementById("health").textContent =
                        this.player.health;
                }
            }
        }

        this.shells = this.shells.filter(
            shell => shell.active
        );

        this.enemies = this.enemies.filter(
            enemy => enemy.active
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

        // Ground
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

        // Draw obstacles
        for (const obstacle of this.obstacles) {
            obstacle.render(ctx, this.camera);
        }

        // Draw enemies
        for (const enemy of this.enemies) {
            enemy.render(ctx, this.camera);
        }

        // Draw shells
        for (const shell of this.shells) {
            shell.render(ctx, this.camera);
        }

        // Draw player
        this.player.render(ctx, this.camera);
    }
}
