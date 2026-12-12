
import { Shell } from "../entities/Shell.js";

export class EnemyAI {
    constructor(x, y) {
        this.x = x;
        this.y = y;

        this.angle = Math.random() * Math.PI * 2;
        this.turretAngle = this.angle;

        this.speed = 1.2;
        this.health = 100;

        this.detectionRange = 550;
        this.fireRange = 400;

        this.reload = 0;
        this.active = true;
    }

    update(player, shells) {
        const dx = player.x - this.x;
        const dy = player.y - this.y;

        const distance = Math.hypot(dx, dy);

        // Detect player
        if (distance < this.detectionRange) {
            const targetAngle = Math.atan2(dx, -dy);

            // Aim turret
            this.turretAngle = targetAngle;

            // Move toward player
            if (distance > 230) {
                this.angle = targetAngle;

                this.x += Math.sin(this.angle) * this.speed;
                this.y -= Math.cos(this.angle) * this.speed;
            }

            // Fire at player
            if (distance < this.fireRange && this.reload <= 0) {
                const spawnDistance = 48;

                shells.push(
                    new Shell(
                        this.x + Math.sin(this.turretAngle) * spawnDistance,
                        this.y - Math.cos(this.turretAngle) * spawnDistance,
                        this.turretAngle,
                        "enemy"
                    )
                );

                this.reload = 100;
            }
        }

        if (this.reload > 0) {
            this.reload--;
        }
    }

    render(ctx, camera) {
        ctx.save();

        ctx.translate(
            this.x - camera.x,
            this.y - camera.y
        );

        // Tracks
        ctx.fillStyle = "#252a22";
        ctx.fillRect(-25, -34, 12, 68);
        ctx.fillRect(13, -34, 12, 68);

        // Hull
        ctx.fillStyle = "#765044";
        ctx.fillRect(-16, -32, 32, 64);

        ctx.strokeStyle = "#30251f";
        ctx.lineWidth = 2;
        ctx.strokeRect(-16, -32, 32, 64);

        // Turret
        ctx.save();

        ctx.rotate(this.turretAngle - this.angle);

        ctx.fillStyle = "#9b6654";
        ctx.fillRect(-13, -16, 26, 32);

        // Barrel
        ctx.fillStyle = "#292c29";
        ctx.fillRect(-4, -48, 8, 35);

        ctx.restore();

        // Health bar
        ctx.fillStyle = "#333";
        ctx.fillRect(-20, -48, 40, 5);

        ctx.fillStyle = "#d44738";
        ctx.fillRect(-20, -48, 40 * (this.health / 100), 5);

        ctx.restore();
    }
}
