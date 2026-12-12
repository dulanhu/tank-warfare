
export class Tank {
    constructor(x, y) {
        this.x = x;
        this.y = y;

        this.angle = 0;
        this.turretAngle = 0;

        this.speed = 0;
        this.maxSpeed = 3;
        this.acceleration = 0.12;
        this.friction = 0.96;

        // Improved steering
        this.rotationSpeed = 0.055;

        this.health = 100;
        this.width = 48;
        this.height = 70;
    }

    update(keys, mouse, camera, canvas) {
        // Acceleration
        if (keys["w"]) {
            this.speed += this.acceleration;
        }

        if (keys["s"]) {
            this.speed -= this.acceleration;
        }

        this.speed = Math.max(
            -this.maxSpeed * 0.5,
            Math.min(this.speed, this.maxSpeed)
        );

        this.speed *= this.friction;

        // Steering: rotate even when stationary
        if (keys["a"]) {
            this.angle -= this.rotationSpeed;
        }

        if (keys["d"]) {
            this.angle += this.rotationSpeed;
        }

        // Movement follows tank orientation
        this.x += Math.sin(this.angle) * this.speed;
        this.y -= Math.cos(this.angle) * this.speed;

        // Turret independently follows mouse
        const worldMouseX = mouse.x + camera.x;
        const worldMouseY = mouse.y + camera.y;

        this.turretAngle = Math.atan2(
            worldMouseX - this.x,
            -(worldMouseY - this.y)
        );
    }

    render(ctx, camera) {
        ctx.save();

        ctx.translate(
            this.x - camera.x,
            this.y - camera.y
        );

        // Rotate entire hull and tracks
        ctx.rotate(this.angle);

        // Tracks
        ctx.fillStyle = "#252a22";
        ctx.fillRect(-25, -34, 12, 68);
        ctx.fillRect(13, -34, 12, 68);

        // Track details
        ctx.strokeStyle = "#77806c";
        ctx.lineWidth = 2;

        for (let i = -28; i <= 28; i += 8) {
            ctx.beginPath();
            ctx.moveTo(-24, i);
            ctx.lineTo(-14, i);
            ctx.moveTo(14, i);
            ctx.lineTo(24, i);
            ctx.stroke();
        }

        // Hull
        ctx.fillStyle = "#526746";
        ctx.fillRect(-16, -32, 32, 64);

        ctx.strokeStyle = "#263c27";
        ctx.lineWidth = 2;
        ctx.strokeRect(-16, -32, 32, 64);

        // Turret
        ctx.save();

        ctx.rotate(this.turretAngle - this.angle);

        ctx.fillStyle = "#71835b";
        ctx.fillRect(-13, -16, 26, 32);

        // Cannon
        ctx.fillStyle = "#30382c";
        ctx.fillRect(-4, -48, 8, 35);

        ctx.fillStyle = "#171c17";
        ctx.fillRect(-5, -49, 10, 5);

        ctx.restore();
        ctx.restore();
    }
}
