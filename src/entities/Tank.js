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
        this.rotationSpeed = 0.055;

        this.health = 100;
        this.width = 48;
        this.height = 70;
    }

    update(keys, mouse, camera, canvas) {
        if (keys["w"]) this.speed += this.acceleration;
        if (keys["s"]) this.speed -= this.acceleration;

        this.speed = Math.max(
            -this.maxSpeed * 0.5,
            Math.min(this.speed, this.maxSpeed)
        );

        this.speed *= this.friction;

        if (keys["a"]) this.angle -= this.rotationSpeed;
        if (keys["d"]) this.angle += this.rotationSpeed;

        this.x += Math.sin(this.angle) * this.speed;
        this.y -= Math.cos(this.angle) * this.speed;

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

        ctx.rotate(this.angle);

        // Left and right tracks
        ctx.fillStyle = "#20251f";
        ctx.fillRect(-25, -35, 12, 70);
        ctx.fillRect(13, -35, 12, 70);

        // Track details
        ctx.strokeStyle = "#788071";
        ctx.lineWidth = 2;

        for (let i = -28; i <= 28; i += 8) {
            ctx.beginPath();
            ctx.moveTo(-24, i);
            ctx.lineTo(-14, i);
            ctx.moveTo(14, i);
            ctx.lineTo(24, i);
            ctx.stroke();
        }

        // Main hull
        ctx.fillStyle = "#526746";
        ctx.fillRect(-16, -32, 32, 64);

        // Front armor plate
        ctx.fillStyle = "#71845b";
        ctx.beginPath();
        ctx.moveTo(-16, -32);
        ctx.lineTo(16, -32);
        ctx.lineTo(12, -20);
        ctx.lineTo(-12, -20);
        ctx.closePath();
        ctx.fill();

        // Front headlights
        ctx.fillStyle = "#e3d69b";
        ctx.fillRect(-12, -29, 5, 4);
        ctx.fillRect(7, -29, 5, 4);

        // Rear engine vents
        ctx.fillStyle = "#303a2c";
        for (let i = 0; i < 4; i++) {
            ctx.fillRect(-10, 13 + i * 5, 20, 2);
        }

        // Hull outline
        ctx.strokeStyle = "#263c27";
        ctx.lineWidth = 2;
        ctx.strokeRect(-16, -32, 32, 64);

        // Independent turret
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
