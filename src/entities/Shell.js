
export class Shell {
    constructor(x, y, angle, owner = "player") {
        this.x = x;
        this.y = y;
        this.angle = angle;
        this.owner = owner;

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
        ctx.save();

        ctx.fillStyle = this.owner === "player"
            ? "#ffcc66"
            : "#ff7777";

        ctx.shadowColor = this.owner === "player"
            ? "#ff9900"
            : "#ff3333";

        ctx.shadowBlur = 10;

        ctx.beginPath();

        ctx.arc(
            this.x - camera.x,
            this.y - camera.y,
            this.radius,
            0,
            Math.PI * 2
        );

        ctx.fill();
        ctx.restore();
    }
}
