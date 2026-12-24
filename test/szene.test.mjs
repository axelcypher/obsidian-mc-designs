import { test } from "node:test";
import assert from "node:assert/strict";
import { DesignView, parsePlan, plan, renderers, steps } from "./plugin.mjs";
import { Element, frames, scrollTo, wait } from "./stubs/page.mjs";

/** Öffnet die 3D-Ansicht eines Plans, so als stünde sie im sichtbaren Bereich. */
function open(source) {
	const host = document.body.appendChild(new Element("div"));
	const view = new DesignView(host, parsePlan(source), { atlas: null, dark: false });
	const p3d = host.querySelector(".mcd-3d");
	scrollTo(p3d);
	frames();
	const scene = view.scene;
	const canvas = () => p3d.querySelector("canvas");
	/** Was gezeichnet ist: „x y z id“ je Kachel, Objekte mit „*“. */
	const drawn = () => {
		const list = new Set();
		for (const mesh of scene.pickMeshes) for (const n of mesh.userData.owner) {
			const t = scene.owners[n], b = t.block ?? t.entity;
			list.add(`${b.x + t.tile * scene.pitch} ${b.y} ${b.z} ${t.entity ? "*" : ""}${b.id}`);
		}
		return [...list].sort();
	};
	/** Zellen, die als markierter Schritt leuchten. */
	const marked = () => {
		const cells = scene.world.children.find((o) => o.isInstancedMesh);
		return cells ? Array.from({ length: cells.count }, (_, i) => [...cells.instanceMatrix.array.slice(i * 16 + 12, i * 16 + 15)].map((n) => n - 0.5).join(" ")).sort() : [];
	};
	/** Fährt mit der Maus auf die Mitte eines Punktes im Modell. */
	const point = (x, y, z, details = {}) => {
		const v = scene.camera.position.clone().set(x, y, z).project(scene.camera);
		canvas().fire("pointermove", { clientX: ((v.x + 1) / 2) * canvas().clientWidth, clientY: ((1 - v.y) / 2) * canvas().clientHeight, ...details });
		const tip = host.querySelector(".mcd-tip");
		return tip.style.display === "none" ? null : tip.textContent;
	};
	const pane = (name) => {
		host.querySelectorAll(".mcd-tabs button").find((b) => b.textContent === name).click();
		return host.querySelectorAll(".mcd-pane").find((p) => p.style.display !== "none");
	};
	const range = (label, value) => {
		const input = host.querySelectorAll(".mcd-range").find((l) => l.textContent.startsWith(label)).querySelector("input");
		input.value = value;
		input.fire("input");
	};
	const mark = (step) => pane("Schritte").querySelectorAll("tr").find((tr) => tr.textContent.startsWith(step)).click();
	return { host, view, scene, canvas, drawn, marked, point, pane, range, mark, renderer: () => renderers.at(-1) };
}
const camera = (scene) => scene.camera.position.toArray().map((n) => n.toFixed(3)).join(" ");

const HAUS = plan(
	"1,1,fill,0 0 0,1 0 0,stone",
	"2,1,set,0 1 0,,hopper[facing=east]",
	"2,2,set,1 1 0,,air",
	"2,3,set-slot,0 1 0,,41 Kohle",
	"3,1,set,0 2 0,,glass",
	"3,2,entity,1 2 0,,hopper_minecart",
);

test("Zu sehen sind alle Blöcke, Luftstellen und Objekte; Phase, Schnitt und Luft blenden aus", () => {
	const v = open(HAUS);
	const all = ["0 0 0 stone", "0 1 0 hopper", "0 2 0 glass", "1 0 0 stone", "1 1 0 air", "1 2 0 *hopper_minecart"];
	assert.deepEqual(v.drawn(), all);
	v.range("Bauphase", 1);
	assert.deepEqual(v.drawn(), ["0 0 0 stone", "0 1 0 hopper", "1 0 0 stone", "1 1 0 air"]);
	v.range("Bauphase", 2);
	v.range("Schnitt", 0);
	assert.deepEqual(v.drawn(), ["0 0 0 stone", "1 0 0 stone"]);
	v.range("Schnitt", 2);
	const air = v.host.querySelector(".mcd-chk input");
	air.checked = false;
	air.fire("change");
	assert.deepEqual(v.drawn(), all.filter((b) => !b.endsWith("air")));
});

test("Beim Umschalten bleibt nichts vom alten Modell liegen, auch nicht im Grafikspeicher", () => {
	const v = open(HAUS);
	const old = v.scene.pickMeshes.map((m) => m.geometry);
	let freed = 0;
	for (const g of old) g.addEventListener("dispose", () => freed++);
	v.range("Bauphase", 0);
	assert.equal(v.scene.scene.children.filter((o) => o.isGroup).length, 1);
	assert.equal(freed, old.length);
});

test("Die gewählte Bauphase ist blau umrandet, bei „alle“ keine", () => {
	const v = open(HAUS);
	const outlined = () => {
		const lines = v.scene.world.children.find((o) => o.isLineSegments && o.material.color.getHex() === 0x3b82f6);
		return lines ? lines.geometry.getAttribute("position").count / 24 : 0;
	};
	assert.equal(outlined(), 0);
	v.range("Bauphase", 1);
	assert.equal(outlined(), 2);
	v.range("Bauphase", 2);
	assert.equal(outlined(), 0);
});

test("Kacheln stehen im Raster nach Osten; was dazwischen verdeckt ist, wird nicht gezeichnet", () => {
	const v = open(`modules[1]{id,pitch_x}:\n  haus,2\nansicht:\n  kacheln: 2\n${plan("1,1,fill,0 0 0,1 0 0,stone")}`);
	assert.deepEqual(v.drawn(), ["0 0 0 stone", "1 0 0 stone", "2 0 0 stone", "3 0 0 stone"]);
	const faces = v.scene.pickMeshes.reduce((n, m) => n + m.userData.owner.length / 2, 0);
	assert.equal(faces, 4 * 4 + 2);
});

test("Ein Klick in der Schrittliste markiert die Blöcke des Schritts in jeder Kachel", () => {
	const v = open(`modules[1]{id,pitch_x}:\n  haus,5\nansicht:\n  kacheln: 2\n${HAUS}`);
	assert.deepEqual(v.marked(), []);
	v.mark("1.1");
	assert.deepEqual(v.marked(), ["0 0 0", "1 0 0", "5 0 0", "6 0 0"]);
	v.mark("2.1");
	assert.deepEqual(v.marked(), ["0 1 0", "5 1 0"]);
	v.mark("2.1");
	assert.deepEqual(v.marked(), []);
});

for (const [what, step, cell] of [["set-slot", "2.3", "0 1 0"], ["entity", "3.2", "1 2 0"]]) {
	test(`Auch ein Klick auf einen Schritt mit ${what} markiert die Stelle`, { todo: "BUG MD-21: die Leiste sagt „markiert“, im Modell ist nichts hervorgehoben" }, () => {
		const v = open(HAUS);
		v.mark(step);
		assert.deepEqual(v.marked(), [cell]);
	});
}

test("Mauszeiger auf einem Block: Name, Zustand, Koordinate, Schritt, Notiz und Inhalt", () => {
	const v = open(`haus_steps[4]{phase,seq,op,a,b,block,note,name}:\n  1,1,set,0 0 0,,hopper[facing=east],zieht,Sammler\n  1,2,set-slot,0 0 0,,41 Kohle,"",""\n  1,3,entity,3 0 0,,chest_minecart,"zum, Testen",""\n  1,4,set,6 0 0,,stone,"",""\n`);
	assert.equal(v.point(0.5, 0.9, 0.5), "Sammler hopper[facing=east]0 0 0 · Schritt 1.1zieht" + "Inhalt: 41 Kohle");
	assert.equal(v.point(3.5, 0.5, 0.5), "Kisten-Lore chest_minecart3 0 0 · Schritt 1.3zum, Testen");
	assert.equal(v.point(6.5, 0.5, 0.5), "Stein stone6 0 0 · Schritt 1.4");
	assert.equal(v.point(4.8, 3, 0.5), null);
	v.point(6.5, 0.5, 0.5);
	v.canvas().fire("pointerleave");
	assert.equal(v.host.querySelector(".mcd-tip").style.display, "none");
	assert.equal(v.point(6.5, 0.5, 0.5, { buttons: 1 }), null);
});

test("Der Mauszeiger trifft den vordersten Block, nicht einen dahinter", () => {
	assert.match(open(plan("1,1,fill,0 0 0,3 3 3,stone")).point(3.5, 3.5, 4), /^Stein stone3 3 3 /);
});

test("Mit mehreren Kacheln nennt der Hinweis die Kachel", () => {
	const v = open(`modules[1]{id,pitch_x}:\n  haus,3\nansicht:\n  kacheln: 2\n${plan("1,1,set,0 0 0,,stone")}`);
	assert.equal(v.point(3.5, 0.5, 0.5), "Stein stone0 0 0 · Kachel 2 · Schritt 1.1");
	const carts = open(`modules[1]{id,pitch_x}:\n  haus,3\nansicht:\n  kacheln: 2\n${plan("1,1,entity,0 0 0,,chest_minecart")}`);
	assert.equal(carts.point(3.5, 0.5, 0.5), "Kisten-Lore chest_minecart0 0 0 · Kachel 2 · Schritt 1.1");
});

test("Beschriftungen stehen in der ersten Kachel, höchstens 40", () => {
	const named = (n) => `haus_steps[${n}]{phase,seq,op,a,b,block,note,name}:\n${Array.from({ length: n }, (_, i) => `  1,${i + 1},set,${i} 0 0,,stone,"",Nr ${i + 1}\n`).join("")}`;
	const labels = (v) => v.host.querySelectorAll(".mcd-label").map((l) => l.textContent);
	assert.deepEqual(labels(open(`modules[1]{id,pitch_x}:\n  haus,4\nansicht:\n  kacheln: 3\n${named(2)}`)), ["Nr 1", "Nr 2"]);
	assert.equal(labels(open(named(45))).length, 40);
	const v = open(named(2));
	const visible = () => v.host.querySelectorAll(".mcd-label").filter((l) => l.style.display !== "none").length;
	assert.equal(visible(), 2);
	v.view.update(parsePlan(named(2)));
	assert.equal(labels(v).length, 2);
	v.scene.controls.target.set(0, 0, 90);
	v.scene.camera.position.set(0, 0, 30);
	v.scene.controls.update();
	frames();
	assert.equal(visible(), 0);
});

test("Die Kamera bleibt beim Ausblenden stehen; ein anderes Modul und ein Doppelklick stellen sie zurück", () => {
	const v = open(`${HAUS}${steps("turm_steps", "1,1,fill,0 0 0,0 20 0,stone")}`);
	const home = camera(v.scene);
	v.scene.camera.position.set(9, 9, 9);
	v.scene.controls.update();
	v.range("Bauphase", 0);
	assert.equal(camera(v.scene), "9.000 9.000 9.000");
	v.canvas().fire("dblclick");
	assert.notEqual(camera(v.scene), "9.000 9.000 9.000");
	const select = v.host.querySelector(".mcd-ctrl select");
	select.value = "turm";
	select.fire("change");
	const tower = camera(v.scene);
	assert.notEqual(tower, home);
	select.value = "haus";
	select.fire("change");
	assert.equal(camera(v.scene), home);
});

test("Der ganze Plan passt in der Ausgangsansicht ins Bild, auch hochkant", { todo: "BUG MD-26: schon ein Haus aus 5 × 5 × 5 Blöcken ist oben und unten angeschnitten" }, () => {
	for (const [w, h] of [[900, 430], [320, 600]]) for (const to of ["0 0 0", "30 0 0", "4 4 4", "0 40 0", "12 5 20"]) {
		const v = open(plan(`1,1,fill,0 0 0,${to},glass`));
		Object.assign(v.host.querySelector(".mcd-3d"), { clientWidth: w, clientHeight: h });
		v.scene.resize();
		const [x, y, z] = to.split(" ").map((n) => Number(n) + 1);
		for (const c of [[0, 0, 0], [x, 0, 0], [0, y, 0], [0, 0, z], [x, y, 0], [x, 0, z], [0, y, z], [x, y, z]]) {
			const p = v.scene.camera.position.clone().set(...c).project(v.scene.camera);
			assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1, `${to} bei ${w}×${h}: Ecke ${c} liegt außerhalb`);
		}
	}
});

test("Ändert sich die Größe, stimmt das Seitenverhältnis; eine bewegte Kamera bleibt stehen", () => {
	const v = open(HAUS);
	const p3d = v.host.querySelector(".mcd-3d");
	const size = (w, h) => { Object.assign(p3d, { clientWidth: w, clientHeight: h }); v.scene.resize(); };
	size(400, 400);
	assert.deepEqual([v.scene.camera.aspect, v.renderer().size], [1, [400, 400]]);
	size(0, 0);
	assert.deepEqual([v.scene.camera.aspect, v.renderer().size], [1, [400, 400]]);
	v.scene.controls.dispatchEvent({ type: "start" });
	v.scene.camera.position.set(9, 9, 9);
	size(300, 600);
	assert.deepEqual([v.scene.camera.aspect, camera(v.scene)], [0.5, "9.000 9.000 9.000"]);
});

test("In einem anderen Reiter gibt die Ansicht den WebGL-Kontext frei und kommt mit derselben Kamera zurück", async () => {
	const v = open(HAUS);
	const first = v.renderer();
	v.scene.camera.position.set(5, 6, 7);
	v.scene.controls.update();
	v.pane("Material");
	await wait(0);
	assert.ok(first.lost);
	assert.ok(!v.canvas());
	v.pane("3D");
	assert.ok(v.renderer() !== first);
	assert.equal(camera(v.scene), "5.000 6.000 7.000");
	assert.equal(v.host.querySelectorAll("canvas").length, 1);
});

test("Weggescrollt gibt sie den Kontext erst nach einer kurzen Pause frei", async () => {
	const v = open(HAUS);
	const first = v.renderer(), p3d = v.host.querySelector(".mcd-3d");
	scrollTo(p3d, false);
	await wait(1000);
	scrollTo(p3d, true);
	await wait(3000);
	assert.ok(!first.lost);
	scrollTo(p3d, false);
	await wait(1600);
	assert.ok(first.lost);
});

test("Schließen gibt den Kontext frei, auch wenn die Ansicht gerade zu sehen ist", () => {
	const v = open(HAUS);
	const p3d = v.host.querySelector(".mcd-3d"), last = v.renderer();
	v.view.dispose();
	assert.ok(last.lost);
	assert.equal(v.view.snapshot(), null);
	scrollTo(p3d);
	assert.ok(v.renderer() === last);
});

test("Der Kompass dreht sich mit: Norden liegt zu Beginn hinten links", () => {
	const turn = () => Number(open(HAUS).host.querySelector(".mcd-compass").style.transform.match(/^rotate\((.+)rad\)$/)[1]);
	assert.ok(Math.abs(turn() - Math.atan2(0.62, 0.82)) < 1e-6);
});
