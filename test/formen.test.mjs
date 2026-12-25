import { test } from "node:test";
import assert from "node:assert/strict";
import { MeshBuilder, emitBlock, emitEntity } from "../build/test/geometry.mjs";
import { parseBlock } from "../build/test/core.mjs";

// Sollmaße sind die offiziellen Blockmodelle von Minecraft (Paket minecraft-assets, Stand 26.1), in Pixeln:
// x nach Osten, y nach oben, z nach Süden, ein Block = 16.

// Texturseite ohne Atlas (kein DOM nötig)
const page = { find: () => null, rects: { __noise: [0, 0, 16, 16] }, W: 16, H: 16, hasAtlas: false };
const placed = (state) => ({ ...parseBlock(state), x: 0, y: 0, z: 0, phase: 1, seq: 1, note: "", name: "" });
const round = (n) => Math.round(n * 100) / 100 + 0;

/** Zeichnet und liefert je Teil die Eckpunkte in Pixeln. */
function draw(run) {
	const mb = new MeshBuilder(page);
	const parts = [];
	const box = mb.box;
	mb.box = (...args) => {
		const layer = args[9] ?? "opaque", from = mb.bufs[layer].pos.length;
		box.apply(mb, args);
		const pos = mb.bufs[layer].pos.slice(from).map((n) => n * 16);
		parts.push(Array.from({ length: pos.length / 3 }, (_, i) => pos.slice(i * 3, i * 3 + 3)));
	};
	run(mb);
	return { mb, parts };
}
const block = (state, solid = () => null) => draw((mb) => emitBlock(mb, placed(state), 0, 0, solid));
/** Begrenzung als „x0 y0 z0 → x1 y1 z1“. */
const extent = (points) => [Math.min, Math.max].map((f) => [0, 1, 2].map((k) => round(f(...points.map((p) => p[k])))).join(" ")).join(" → ");
const parts = (state) => block(state).parts.map(extent);
const whole = (state) => extent(block(state).parts.flat());

test("Stufen, Treppen, Schnee, Teppich und Druckplatten", () => {
	assert.deepEqual(parts("oak_slab"), ["0 0 0 → 16 8 16"]);
	assert.deepEqual(parts("oak_slab[type=top]"), ["0 8 0 → 16 16 16"]);
	assert.deepEqual(parts("oak_slab[type=double]"), ["0 0 0 → 16 16 16"]);
	for (const [facing, upper] of [["north", "0 8 0 → 16 16 8"], ["east", "8 8 0 → 16 16 16"], ["south", "0 8 8 → 16 16 16"], ["west", "0 8 0 → 8 16 16"]])
		assert.deepEqual(parts(`oak_stairs[facing=${facing},half=bottom]`), ["0 0 0 → 16 8 16", upper], facing);
	assert.deepEqual(parts("oak_stairs[facing=north,half=top]"), ["0 8 0 → 16 16 16", "0 0 0 → 16 8 8"]);
	assert.equal(whole("snow[layers=3]"), "0 0 0 → 16 6 16");
	assert.equal(whole("white_carpet"), "0 0 0 → 16 1 16");
	assert.equal(whole("oak_pressure_plate[powered=false]"), "1 0 1 → 15 1 15");
	assert.equal(whole("oak_pressure_plate[powered=true]"), "1 0 1 → 15 0.5 15");
});

// Wandseite je Blickrichtung: Der Block hängt an der Seite, von der er wegzeigt.
const SIDE = { north: "0 0 13 → 16 16 16", east: "0 0 0 → 3 16 16", south: "0 0 0 → 16 16 3", west: "13 0 0 → 16 16 16" };

test("Geschlossene Türen und Falltüren, offene Falltüren", () => {
	for (const [facing, side] of Object.entries(SIDE)) {
		for (const hinge of ["left", "right"]) assert.equal(whole(`oak_door[facing=${facing},half=lower,hinge=${hinge},open=false]`), side, `${facing} ${hinge}`);
		assert.equal(whole(`oak_trapdoor[facing=${facing},half=bottom,open=true]`), side, facing);
	}
	assert.equal(whole("oak_trapdoor[half=bottom,open=false]"), "0 0 0 → 16 3 16");
	assert.equal(whole("oak_trapdoor[half=top,open=false]"), "0 13 0 → 16 16 16");
});

for (const [hinge, turn] of [["left", { north: "east", east: "south", south: "west", west: "north" }], ["right", { north: "west", west: "south", south: "east", east: "north" }]]) {
	test(`Offene Türen mit hinge=${hinge} stehen an der Seite des Scharniers`, { todo: "BUG MD-8: links und rechts sind vertauscht, das Türblatt steht auf der falschen Seite" }, () => {
		for (const facing of Object.keys(SIDE)) assert.equal(whole(`oak_door[facing=${facing},half=lower,hinge=${hinge},open=true]`), SIDE[turn[facing]], facing);
	});
}

test("Knöpfe, Fackeln und Schilder hängen an der richtigen Wand", () => {
	for (const [facing, button] of [["north", "5 6 14 → 11 10 16"], ["east", "0 6 5 → 2 10 11"], ["south", "5 6 0 → 11 10 2"], ["west", "14 6 5 → 16 10 11"]]) {
		assert.equal(whole(`stone_button[face=wall,facing=${facing}]`), button, facing);
		const [axis, far] = { north: [2, 1], south: [2, -1], east: [0, -1], west: [0, 1] }[facing];
		const [stick, head] = block(`wall_torch[facing=${facing}]`).parts.map((p) => p.reduce((sum, c) => sum + c[axis] / p.length, 0));
		assert.ok((stick - 8) * far > 3 && (stick - head) * far > 1, `Fackel ${facing}`);
	}
	assert.equal(whole("stone_button[face=floor,facing=east]"), "6 0 5 → 10 2 11");
	assert.equal(whole("stone_button[face=ceiling,facing=north]"), "5 14 6 → 11 16 10");
	assert.equal(whole("torch"), "6.6 0 6.6 → 9.4 10.6 9.4");
	assert.equal(whole("oak_wall_sign[facing=east]"), "0 4.5 0 → 2 12.5 16");
	assert.equal(whole("oak_sign[rotation=0]"), "0 0 7 → 16 17.5 9");
	assert.equal(whole("oak_sign[rotation=4]"), "7 0 0 → 9 17.5 16");
});

/** Richtung, in die der Griff eines Hebels zeigt. */
function handle(state) {
	const mid = (p) => [0, 1, 2].map((k) => p.reduce((sum, c) => sum + c[k] / p.length, 0));
	const [plate, stick] = block(state).parts.map(mid);
	const [x, y, z] = stick.map((n, k) => n - plate[k]);
	return { up: y > 1, down: y < -1, north: z < -1, south: z > 1, east: x > 1, west: x < -1 };
}
test("Hebel an Wand und Decke: aus und an wie im Spiel", () => {
	for (const facing of ["north", "east", "south", "west"]) {
		assert.ok(handle(`lever[face=wall,facing=${facing},powered=false]`).up && handle(`lever[face=wall,facing=${facing},powered=false]`)[facing], facing);
		assert.ok(handle(`lever[face=wall,facing=${facing},powered=true]`).down, facing);
		assert.ok(!handle(`lever[face=ceiling,facing=${facing},powered=false]`)[facing], facing);
		assert.ok(handle(`lever[face=ceiling,facing=${facing},powered=true]`)[facing], facing);
	}
});
test("Hebel am Boden: eingeschaltet zeigt der Griff in Blickrichtung", { todo: "BUG MD-27: aus und an sind vertauscht" }, () => {
	for (const facing of ["north", "east", "south", "west"]) {
		assert.ok(handle(`lever[face=floor,facing=${facing},powered=true]`)[facing], facing);
		assert.ok(!handle(`lever[face=floor,facing=${facing},powered=false]`)[facing], facing);
	}
});

// Die vorhandene Prüfung in geometry.test.mjs misst die ganze Truhe samt Riegel, der reicht immer bis an die Naht.
test("Doppeltruhen: jede Hälfte reicht mit dem Kasten bis zur Nachbarhälfte, einzelne haben ringsum Luft", () => {
	const chest = (facing, type) => parts(`chest[facing=${facing},type=${type}]`)[0];
	assert.equal(chest("north", "single"), "1 0 1 → 15 10 15");
	for (const [facing, left, right] of [["north", "1 0 1 → 16 10 15", "0 0 1 → 15 10 15"], ["east", "1 0 1 → 15 10 16", "1 0 0 → 15 10 15"], ["south", "0 0 1 → 15 10 15", "1 0 1 → 16 10 15"], ["west", "1 0 0 → 15 10 15", "1 0 1 → 15 10 16"]])
		assert.deepEqual([chest(facing, "left"), chest(facing, "right")], [left, right], facing);
});

test("Pflanzen sind ein Kreuz aus zwei Flächen, von beiden Seiten zu sehen", () => {
	for (const id of ["poppy", "wheat[age=7]", "sugar_cane"]) {
		const { pos, owner } = block(id).mb.bufs.opaque;
		const points = Array.from({ length: pos.length / 3 }, (_, i) => pos.slice(i * 3, i * 3 + 3).map((n) => n * 16));
		assert.equal(owner.length, 8, id);
		assert.equal(extent(points), "1.5 0 1.5 → 14.5 16 14.5", id);
		assert.ok(points.some(([x, , z]) => x < 2 && z > 14) && points.some(([x, , z]) => x < 2 && z < 2), id);
	}
});

test("Alle Flächen zeigen nach außen", () => {
	const { pos, nor } = block("stone").mb.bufs.opaque;
	const at = (list, i) => list.slice(i * 3, i * 3 + 3);
	const minus = (a, b) => a.map((n, k) => n - b[k]);
	for (let i = 0; i < pos.length / 3; i += 3) {
		const [a, b] = [minus(at(pos, i + 1), at(pos, i)), minus(at(pos, i + 2), at(pos, i))];
		const cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
		assert.ok(cross.reduce((sum, n, k) => sum + n * at(nor, i)[k], 0) > 0, `Dreieck ${i / 3}`);
	}
});

test("Trichter zeigen mit dem Auslauf in ihre Richtung", () => {
	for (const [facing, spout] of [["down", "6 0 6 → 10 4 10"], ["north", "6 4 0 → 10 8 4"], ["east", "12 4 6 → 16 8 10"], ["south", "6 4 12 → 10 8 16"], ["west", "0 4 6 → 4 8 10"]]) assert.equal(parts(`hopper[facing=${facing}]`).at(-1), spout, facing);
	assert.equal(parts("hopper").at(-1), "6 0 6 → 10 4 10");
});

/** Die roten Fackeln auf Verstärker und Komparator (Höhe über 2, höher als der Pfeil). */
const torches = (state) => parts(state).filter((p) => /^\S+ 2 \S+ → \S+ [4-9]/.test(p)).sort();

test("Komparator: zwei Fackeln am Eingang, eine am Ausgang", () => {
	const where = (state, axis) => block(state).parts.map(extent).filter((p) => torches(state).includes(p)).map((p) => (Number(p.split(" ")[axis]) < 8 ? "vorn" : "hinten")).sort();
	assert.deepEqual(where("comparator[facing=north,mode=compare]", 2), ["hinten", "vorn", "vorn"]);
	assert.deepEqual(where("comparator[facing=south,mode=compare]", 2), ["hinten", "hinten", "vorn"]);
	assert.deepEqual(where("comparator[facing=west,mode=compare]", 0), ["hinten", "vorn", "vorn"]);
});
test("Verstärker: feste Fackel am Ausgang, die zweite rückt mit der Verzögerung zum Eingang", { todo: "BUG MD-9: die feste Fackel steht am Eingang, der Verstärker sieht verkehrt herum aus" }, () => {
	assert.deepEqual(torches("repeater[facing=north,delay=1]"), ["7 2 12 → 9 7 14", "7 2 8 → 9 7 10"]);
	assert.deepEqual(torches("repeater[facing=north,delay=4]"), ["7 2 12 → 9 7 14", "7 2 2 → 9 7 4"]);
	assert.deepEqual(torches("repeater[facing=east,delay=1]"), ["2 2 7 → 4 7 9", "6 2 7 → 8 7 9"]);
});

test("Ansteigende Schienen führen in ihrem Block vom Boden an die obere Kante", { todo: "BUG MD-10: sie führen nach unten in den Boden statt nach oben" }, () => {
	for (const [dir, axis, high] of [["east", 0, 16], ["west", 0, 0], ["south", 2, 16], ["north", 2, 0]]) {
		const points = block(`rail[shape=ascending_${dir}]`).parts.flat();
		const at = (edge) => points.filter((p) => Math.abs(p[axis] - edge) < 1.5).map((p) => p[1]);
		const top = Math.max(...at(high)), low = Math.min(...at(16 - high));
		assert.ok(Math.abs(top - 16) < 1.5 && Math.abs(low) < 1.5, `${dir}: von ${round(low)} bis ${round(top)}`);
	}
});
test("Flache Schienen liegen auf dem Boden", () => {
	for (const shape of ["north_south", "east_west", "south_east"]) assert.equal(whole(`rail[shape=${shape}]`), "0 0 0 → 16 1 16");
});

test("Zäune, Mauern und Scheiben reichen nur zu den verbundenen Seiten", () => {
	assert.equal(whole("oak_fence"), "6 0 6 → 10 16 10");
	assert.equal(whole("oak_fence[east=true]"), "6 0 6 → 16 16 10");
	assert.equal(whole("cobblestone_wall[up=true,west=low,east=tall]"), "0 0 4 → 16 16 12");
	assert.ok(parts("cobblestone_wall[up=true,west=low]").includes("0 0 5 → 8 14 11"));
	assert.ok(parts("cobblestone_wall[up=true,west=tall]").includes("0 0 5 → 8 16 11"));
	assert.equal(whole("cobblestone_wall[up=true,west=none]"), "4 0 4 → 12 16 12");
	assert.equal(whole("glass_pane"), "7 0 7 → 9 16 9");
	assert.equal(whole("glass_pane[north=true,south=true]"), "7 0 0 → 9 16 16");
	assert.equal(whole("oak_fence_gate[facing=east,open=false]"), "7 5 0 → 9 16 16");
	assert.equal(parts("oak_fence_gate[facing=north,open=false]").length - parts("oak_fence_gate[facing=north,open=true]").length, 2);
});

test("Laternen, Ketten und Stäbe", () => {
	assert.deepEqual(parts("lantern"), ["5 0 5 → 11 7 11", "6 7 6 → 10 9 10"]);
	assert.deepEqual(parts("lantern[hanging=true]"), ["5 1 5 → 11 8 11", "6 8 6 → 10 10 10"]);
	assert.equal(whole("iron_chain[axis=x]"), "0 6.5 6.5 → 16 9.5 9.5");
	assert.equal(whole("end_rod[facing=up]"), "6 0 6 → 10 16 10");
	assert.equal(whole("end_rod[facing=south]"), "6 6 0 → 10 10 16");
	assert.equal(whole("end_rod[facing=west]"), "0 6 6 → 16 10 10");
});

test("Redstone verbindet zu den Seiten und klettert an der Wand", () => {
	assert.equal(whole("redstone_wire"), "5 0.4 5 → 11 0.4 11");
	assert.equal(whole("redstone_wire[east=side,west=none]"), "5 0.4 5 → 16 0.4 11");
	assert.match(whole("redstone_wire[north=up]"), /^5 0 0 → 11 16 11$/);
});

test("Verdeckte Seiten fallen weg, hinter Glas und Treppen bleiben sie", () => {
	const faces = (state, neighbour) => block(state, (x, y, z) => (x === 1 && y === 0 && z === 0 ? neighbour : null)).mb;
	const count = (mb) => Object.values(mb.bufs).reduce((n, b) => n + b.owner.length / 2, 0);
	assert.deepEqual([null, "dirt", "glass", "oak_stairs", "stone"].map((n) => count(faces("stone", n))), [6, 5, 6, 6, 5]);
	assert.deepEqual(["glass", "stone"].map((n) => count(faces("glass", n))), [5, 5]);
	assert.deepEqual(["water", "stone", null].map((n) => count(faces("water", n))), [5, 5, 6]);
	assert.equal(whole("water"), "0 0 0 → 16 14 16");
	assert.match(extent(block("water", (x, y) => (y === 1 ? "water" : null)).parts.flat()), /→ 16 16 16$/);
	assert.equal(count(block("air").mb), 0);
});

test("Objekte: ganze Koordinaten meinen die Blockmitte, Kommazahlen den genauen Punkt", () => {
	const at = (id, x, y, z) => extent(draw((mb) => emitEntity(mb, { id, x, y, z }, 0, 0)).parts.flat());
	assert.equal(at("minecart", 0, 0, 0), "2 1 1 → 14 9 15");
	assert.equal(at("minecart", 0.5, 0, 0.5), at("minecart", 0, 0, 0));
	assert.equal(at("hopper_minecart", 1, 2, -1), "18 33 -15 → 30 47 -1");
	assert.equal(at("armor_stand", 0.5, 0, 0.25), "2 0 -2 → 14 28 10");
	assert.equal(at("creeper", 0, 0, 0), "4 0 4 → 12 8 12");
});
