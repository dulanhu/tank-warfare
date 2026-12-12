
export class Shell {
    constructor(x, y, angle) {
        this.x = x;
        this.y = y;
        this.angle = angle;

        // Arcade projectile properties (game units)
        this.speed = 12;
        this.radius = 4;
        this.lifetime = 120;
        this.active = true;
    }

    update() {
        this.x += Math.sin(this.angle) * this.speed;
        this.y -= Math.cos(this.angle) * this.speed;

        this.lifetime--;

        if (this.lifetime <= 0) {
            this.active = false;
        }
    }

    render(ctx, camera) {
        const screenX = this.x - camera.x;
        const screenY = this.y - camera.y;

        ctx.save();

        ctx.fillStyle = "#ffcc66";
        ctx.shadowColor = "#ff9900";
        ctx.shadowBlur = 10;

        ctx.beginPath();
        ctx.arc(
            screenX,
            screenY,
            this.radius,
            0,
            Math.PI * 2
        );

        ctx.fill();
        ctx.restore();
    }
}
