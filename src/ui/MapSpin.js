// A slot-machine reel that spins through the map names and stops on the
// map chosen for the battle, then shows its weather. Resolves when done.

const SPIN_MS = 3200;
const HOLD_MS = 1500;
const ROW = 64;

export function spinMap(maps, chosen, weather) {
    return new Promise(resolve => {
        if (typeof document === "undefined" || !document.body?.appendChild) return resolve();

        const root = document.createElement("div");
        root.id = "map-spin";
        root.innerHTML = `
            <div class="spin-title">CHOOSING THE BATTLEFIELD</div>
            <div class="spin-window">
                <div class="spin-strip"></div>
                <div class="spin-line top"></div>
                <div class="spin-line bottom"></div>
            </div>
            <div class="spin-result"></div>`;
        document.body.appendChild(root);

        // A long strip of names that ends on the chosen map.
        const strip = root.querySelector(".spin-strip");
        const names = [];
        const turns = Math.max(4, Math.ceil(24 / maps.length));
        for (let t = 0; t < turns; t++) for (const m of maps) names.push(m);
        names.push(...maps.slice(0, maps.indexOf(chosen) + 1));
        // One more below so the window shows a name under the winner.
        names.push(maps[(maps.indexOf(chosen) + 1) % maps.length]);
        for (const m of names) {
            const row = document.createElement("div");
            row.className = "spin-row";
            row.textContent = m.name.toUpperCase();
            strip.appendChild(row);
        }

        const stopIndex = names.length - 2;
        // The window is three rows tall; the winner sits in the middle row.
        const target = -(stopIndex - 1) * ROW;
        strip.style.transform = "translateY(0px)";
        // Next frame: let the reel run, slowing to a stop.
        setTimeout(() => {
            strip.style.transition = `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.7, 0.18, 1)`;
            strip.style.transform = `translateY(${target}px)`;
        }, 30);

        setTimeout(() => {
            strip.children[stopIndex]?.classList.add("winner");
            root.querySelector(".spin-result").innerHTML =
                `<b>${chosen.name}</b> · ${chosen.size}<br><span>${weather.name}</span>`;
            root.classList.add("done");
        }, SPIN_MS + 60);

        setTimeout(() => {
            root.remove();
            resolve();
        }, SPIN_MS + HOLD_MS);
    });
}
