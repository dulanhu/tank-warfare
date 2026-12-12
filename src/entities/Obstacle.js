

export class Obstacle {
    constructor(x, y, type, size = 30) {
        this.x = x;
        this.y = y;
        this.type = type;
        this.size = size;

        // Collision radius
        this.radius = type === "building"
            ? size * 0.8
            : size * 0.65;
    }

    render(ctx, camera) {
        const x = this.x - camera.x;
        const y = this.y - camera.y;

        ctx.save();

        if (this.type === "tree") {
            // Tree shadow
            ctx.fillStyle = "rgba(0,0,0,0.25)";
            ctx.beginPath();
            ctx.arc(x + 5, y + 7, this.size, 0, Math.PI * 2);
            ctx.fill();

            // Tree canopy
            ctx.fillStyle = "#263d25";
            ctx.beginPath();
            ctx.arc(x, y, this.size, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = "#405b32";
            ctx.beginPath();
            ctx.arc(
                x - this.size * 0.2,
                y - this.size * 0.2,
                this.size * 0.7,
                0,
                Math.PI * 2
            );
            ctx.fill();

            ctx.fillStyle = "#526c3c";
            ctx.beginPath();
            ctx.arc(
                x - this.size * 0.25,
                y - this.size * 0.3,
                this.size * 0.3,
                0,
                Math.PI * 2
            );
            ctx.fill();

        } else if (this.type === "rock") {
            ctx.fillStyle = "#343a32";

            ctx.beginPath();
            ctx.moveTo(x - this.size, y);
            ctx.lineTo(x - this.size * 0.5, y - this.size * 0.8);
            ctx.lineTo(x + this.size * 0.6, y - this.size * 0.7);
            ctx.lineTo(x + this.size, y + this.size * 0.3);
            ctx.lineTo(x, y + this.size);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = "#596052";
            ctx.beginPath();
            ctx.moveTo(x - this.size * 0.5, y - this.size * 0.5);
            ctx.lineTo(x + this.size * 0.5, y - this.size * 0.6);
            ctx.lineTo(x + this.size * 0.5, y);
            ctx.lineTo(x - this.size * 0.3, y + this.size * 0.2);
            ctx.closePath();
            ctx.fill();

        } else if (this.type === "building") {
            // Building shadow
            ctx.fillStyle = "rgba(0,0,0,0.3)";
            ctx.fillRect(
                x - this.size + 6,
                y - this.size + 6,
                this.size * 2,
                this.size * 2
            );

            // Main structure
            ctx.fillStyle = "#777568";
            ctx.fillRect(
                x - this.size,
                y - this.size,
                this.size * 2,
                this.size * 2
            );

            // Roof details
            ctx.strokeStyle = "#aaa596";
            ctx.lineWidth = 3;
            ctx.strokeRect(
                x - this.size + 5,
                y - this.size + 5,
                this.size * 2 - 10,
                this.size * 2 - 10
            );

            // Roof center
            ctx.fillStyle = "#625f54";
            ctx.fillRect(
                x - 5,
                y - 5,
                10,
                10
            );
        }

        ctx.restore();
    }
}
