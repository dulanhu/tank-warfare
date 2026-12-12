
import { Tank } from "./entities/Tank.js";
import { Shell } from "./entities/Shell.js";
import { EnemyAI } from "./ai/EnemyAI.js";
import { Obstacle } from "./entities/Obstacle.js";

export class Game {
    constructor(canvas, ctx) {
        this.canvas = canvas;
        this.ctx = ctx;

        this.world = { width: 2000, height: 2000 };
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

        // Fixed terrain details
        this.grass = [];
        this.craters = [];

        let seed = 12345;
        const random = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };

        for (let i = 0; i < 450; i++) {
            this.grass.push({
                x: random() * this.world.width,
                y: random() * this.world.height,
                size: 3 + random() * 7,
                shade: random()
            });
        }

        for (let i = 0; i < 35; i++) {
            this.craters.push({
                x: 80 + random() * 1840,
                y: 80 + random() * 1840,
                size: 12 + random() * 22
            });
        }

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
            if (e.button === 0) this.fire();
        });
    }

    collidesWithObstacle(x, y, tankRadius = 27) {
        return this.obstacles.some(obstacle => {
            const distance = Math.hypot(
                x - obstacle.x,
                y - obstacle.y
            );

            return distance < tankRadius + obstacle.radius;
        });
    }

    fire() {
        if (this.reloadTime > 0 || this.ammo <= 0) return;

        const angle = this.player.turretAngle;
        const distance = 48;

        const x = this.player.x + Math.sin(angle) * distance;
        const y = this.player.y - Math.cos(angle) * distance;

        this.shells.push(new Shell(x, y, angle, "player"));

        this.ammo--;
        this.reloadTime = this.reloadDelay;

        document.getElementById("ammo").textContent = this.ammo;
    }

    update(timestamp) {
        const oldPlayerX = this.player.x;
        const oldPlayerY = this.player.y;

        this.player.update(
            this.keys,
            this.mouse,
            this.camera,
            this.canvas
        );

        if (this.collidesWithObstacle(this.player.x, this.player.y)) {
            this.player.x = oldPlayerX;
            this.player.y = oldPlayerY;
            this.player.speed = 0;
        }

        this.player.x = Math.max(
            30,
            Math.min(this.player.x, this.world.width - 30)
        );

        this.player.y = Math.max(
            30,
            Math.min(this.player.y, this.world.height - 30)
        );

        if (this.reloadTime > 0) this.reloadTime--;

        for (const enemy of this.enemies) {
            const oldX = enemy.x;
            const oldY = enemy.y;

            enemy.update(this.player, this.shells);

            if (this.collidesWithObstacle(enemy.x, enemy.y)) {
                enemy.x = oldX;
                enemy.y = oldY;
            }
        }

        for (const shell of this.shells) {
            shell.update();

            if (this.obstacles.some(obstacle => {
                const distance = Math.hypot(
                    shell.x - obstacle.x,
                    shell.y - obstacle.y
                );

                return distance < obstacle.radius;
            })) {
                shell.active = false;
            }

            if (
                shell.x < 0 ||
                shell.y < 0 ||
                shell.x > this.world.width ||
                shell.y > this.world.height
            ) {
                shell.active = false;
            }
        }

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

        this.shells = this.shells.filter(shell => shell.active);
        this.enemies = this.enemies.filter(enemy => enemy.active);

        this.camera.x = this.player.x - this.canvas.width / 2;
        this.camera.y = this.player.y - this.canvas.height / 2;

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

    renderTerrain(ctx) {
        // Base ground
        ctx.fillStyle = "#46553b";
        ctx.fillRect(
            0,
            0,
            this.canvas.width,
            this.canvas.height
        );

        // Dirt roads
        ctx.fillStyle = "#756b50";

        ctx.fillRect(
            700 - this.camera.x,
            -this.camera.y,
            120,
            this.world.height
        );

        ctx.fillRect(
            -this.camera.x,
            1150 - this.camera.y,
            this.world.width,
            100
        );

        // Road edges
        ctx.strokeStyle = "#988668";
        ctx.lineWidth = 3;

        const roadX = 700 - this.camera.x;
        const roadY = 1150 - this.camera.y;

        ctx.beginPath();
        ctx.moveTo(roadX, -this.camera.y);
        ctx.lineTo(roadX, this.canvas.height);
        ctx.moveTo(roadX + 120, -this.camera.y);
        ctx.lineTo(roadX + 120, this.canvas.height);
        ctx.moveTo(-this.camera.x, roadY);
        ctx.lineTo(this.canvas.width, roadY);
        ctx.moveTo(-this.camera.x, roadY + 100);
        ctx.lineTo(this.canvas.width, roadY + 100);
        ctx.stroke();

        // Grass patches
        for (const grass of this.grass) {
            const x = grass.x - this.camera.x;
            const y = grass.y - this.camera.y;

            if (
                x < -15 || x > this.canvas.width + 15 ||
                y < -15 || y > this.canvas.height + 15
            ) continue;

            ctx.fillStyle = grass.shade > 0.5
                ? "#35472e"
                : "#526744";

            ctx.beginPath();
            ctx.ellipse(
                x,
                y,
                grass.size,
                grass.size * 0.45,
                grass.shade,
                0,
                Math.PI * 2
            );
            ctx.fill();
        }

        // Craters
        for (const crater of this.craters) {
            const x = crater.x - this.camera.x;
            const y = crater.y - this.camera.y;

            if (
                x < -50 || x > this.canvas.width + 50 ||
                y < -50 || y > this.canvas.height + 50
            ) continue;

            ctx.fillStyle = "#30392d";
            ctx.beginPath();
            ctx.ellipse(
                x,
                y,
                crater.size,
                crater.size * 0.7,
                0,
                0,
                Math.PI * 2
            );
            ctx.fill();

            ctx.strokeStyle = "#657052";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(
                x,
                y,
                crater.size * 0.75,
                crater.size * 0.5,
                0,
                Math.PI,
                Math.PI * 2
            );
            ctx.stroke();
        }
    }

    render() {
        const ctx = this.ctx;

        ctx.clearRect(
            0,
            0,
            this.canvas.width,
            this.canvas.height
        );

        this.renderTerrain(ctx);

        // Grid overlay
        ctx.strokeStyle = "rgba(20,30,15,0.12)";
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

        for (const obstacle of this.obstacles) {
            obstacle.render(ctx, this.camera);
        }

        for (const enemy of this.enemies) {
            enemy.render(ctx, this.camera);
        }

        for (const shell of this.shells) {
            shell.render(ctx, this.camera);
        }

        this.player.render(ctx, this.camera);
    }
}
