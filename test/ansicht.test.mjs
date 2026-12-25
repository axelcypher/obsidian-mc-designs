import { test } from "node:test";
import assert from "node:assert/strict";
import { DesignView, parsePlan, plan, steps } from "./plugin.mjs";
import { Element, scrollTo } from "./stubs/page.mjs";

/** Zeigt einen Plan ohne Obsidian; `pane` klickt einen Reiter an und liefert seine Fläche. */
function show(source, deps = {}) {
	const host = document.body.appendChild(new Element("div"));
	const view = new DesignView(host, parsePlan(source), { atlas: null, dark: false, ...deps });
	const find = (selector) => host.querySelector(selector);
	const pane = (name) => {
		host.querySelectorAll(".mcd-tabs button").find((b) => b.textContent === name).click();
		return host.querySelectorAll(".mcd-pane").find((p) => p.style.display !== "none");
	};
	const range = (label) => {
		const box = host.querySelectorAll(".mcd-range").find((l) => l.textContent.startsWith(label));
		return { box, input: box.querySelector("input"), text: () => box.querySelector("b").textContent, set: (v) => { box.querySelector("input").value = v; box.querySelector("input").fire("input"); } };
	};
	return { host, view, find, pane, range, tab: () => find(".mcd-tabs .on").textContent };
}
const shown = (el) => { for (let e = el; e; e = e.parentNode) if (e.style.display === "none") return false; return true; };
/** Tabelle als Zeilen aus Texten. */
const rows = (el) => el.querySelectorAll("tr").map((tr) => tr.children.map((td) => td.textContent));

const HAUS = plan(
	"1,1,fill,0 0 0,1 0 1,stone",
	"1,2,set,0 1 0,,hopper[facing=east]",
	"1,3,set-slot,0 1 0,,41 Kohle",
	"2,1,set,1 1 0,,air",
	"2,2,set,0 1 1,,repeater[facing=north;delay=2]",
	"3,1,set,0 2 0,,glass",
);

// ---------- Kopf und Bedienleiste ----------

test("Kopf zeigt Titel, Modul, Zweck, Grundfläche, Raster und Basis", () => {
	const v = show(`plan:\n  project: Burg\nmodules[2]{id,pitch_x,footprint_xyz,purpose,base}:\n  a,2,2x1x1,Mauer,""\n  b,0,"",Ende,a\n${steps("a_steps", "1,1,set,0 0 0,,stone")}${steps("b_delta", "1,1,set,0 0 0,,glass")}`);
	assert.equal(v.find(".mcd-title").textContent, "Burg");
	assert.equal(v.find(".mcd-sub").textContent, "a · Mauer");
	assert.deepEqual(v.host.querySelectorAll(".mcd-badges span").map((s) => s.textContent), ["Grundfläche 2x1x1", "Raster 2"]);
	const select = v.find(".mcd-ctrl select");
	assert.deepEqual(select.children.map((o) => o.textContent), ["a", "b (= a + Änderungen)"]);
	select.value = "b";
	select.fire("change");
	assert.equal(v.find(".mcd-sub").textContent, "b · Ende");
	assert.deepEqual(v.host.querySelectorAll(".mcd-badges span").map((s) => s.textContent), ["Grundfläche 2x1x1", "Raster 2", "basiert auf a"]);
});

test("Die Bedienleiste zeigt nur, was beim Modul etwas bewirkt", () => {
	const flat = show(plan("1,1,set,0 0 0,,stone"));
	const boxes = (v) => v.find(".mcd-ctrl").children.filter(shown).map((e) => e.textContent.trim().split(/\s/)[0]).filter(Boolean);
	assert.deepEqual(boxes(flat), []);
	assert.deepEqual(boxes(show(HAUS)), ["Bauphase", "Schnitt", "Luft"]);
	assert.deepEqual(boxes(show(`modules[1]{id,pitch_x}:\n  haus,1\n${HAUS}`)), ["Kacheln", "Bauphase", "Schnitt", "Luft"]);
	const text = show(HAUS, { text: { get: () => HAUS, set() {} } });
	text.pane("Text");
	assert.equal(shown(text.find(".mcd-ctrl")), false);
});

test("Kacheln: von 1 bis 32, Anzeige und Material ziehen mit; ohne Raster bleibt es bei einer", () => {
	const v = show(`modules[1]{id,pitch_x}:\n  haus,1\nansicht:\n  kacheln: 31\n${plan("1,1,set,0 0 0,,stone")}`);
	const [minus, plus] = v.host.querySelectorAll(".mcd-stepper button");
	const count = () => rows(v.pane("Material"))[1][2];
	assert.equal(count(), "31");
	plus.click();
	plus.click();
	assert.equal(count(), "32");
	assert.ok(v.host.querySelectorAll(".mcd-badges span").some((s) => s.textContent === "32 Kacheln"));
	for (let i = 0; i < 40; i++) minus.click();
	assert.equal(count(), "1");
	assert.match(v.pane("Material").textContent, /für 1 Kachel ·/);
	assert.equal(rows(show(`ansicht:\n  kacheln: 5\n${HAUS}`).pane("Material"))[1][2], "4");
});

test("Bauphase: der Regler geht über alle Phasen und steht ganz rechts auf „alle“", () => {
	const v = show(HAUS);
	const phase = v.range("Bauphase");
	assert.deepEqual([phase.input.min, phase.input.max, phase.input.value, phase.text()], ["0", "2", "2", "alle"]);
	phase.set(0);
	assert.equal(phase.text(), "bis 1");
	assert.deepEqual(rows(v.pane("Ebenen")).flat().filter((t) => /[^\d-]/.test(t)), ["T→", "S", "S", "S", "S"]);
	phase.set(2);
	assert.equal(phase.text(), "alle");
	assert.equal(show(`ansicht:\n  phase: 2\n${HAUS}`).range("Bauphase").input.value, "1");
});

test("Schnitt: der Regler geht über alle Ebenen und steht ganz rechts auf „ganz“", () => {
	const v = show(HAUS);
	const cut = v.range("Schnitt");
	assert.deepEqual([cut.input.min, cut.input.max, cut.input.value, cut.text()], ["0", "2", "2", "ganz"]);
	cut.set(1);
	assert.equal(cut.text(), "bis y 1");
	cut.set(2);
	assert.equal(cut.text(), "ganz");
	assert.equal(show(`ansicht:\n  schnitt: 1\n${HAUS}`).range("Schnitt").input.value, "1");
});

test("Ein anderes Modul beginnt mit allen Phasen, ganzem Schnitt und ohne markierten Schritt", () => {
	const v = show(`${HAUS}${steps("turm_steps", "1,1,set,0 0 0,,stone", "2,1,set,0 1 0,,glass")}`);
	v.range("Bauphase").set(0);
	v.range("Schnitt").set(0);
	v.pane("Schritte").querySelectorAll(".mcd-click")[0].click();
	assert.match(v.find(".mcd-stepmark").textContent, /Schritt 1\.1 markiert/);
	const select = v.find(".mcd-ctrl select");
	select.value = "turm";
	select.fire("change");
	assert.deepEqual([v.range("Bauphase").text(), v.range("Schnitt").text(), v.find(".mcd-stepmark").textContent], ["alle", "ganz", ""]);
});

test("Eine Bauphase aus ansicht:, die es nicht gibt, lässt Regler und Anzeige übereinstimmen", { todo: "BUG MD-17: der Regler steht ganz links, die Anzeige daneben sagt „bis 7“" }, () => {
	const v = show(`ansicht:\n  phase: 7\n${HAUS}`);
	assert.equal(v.range("Bauphase").input.value, "2");
});

test("kacheln am Modul ist die Vorgabe beim Öffnen, wie es das README beschreibt", { todo: "BUG MD-18: die Angabe wird gelesen, aber nirgends benutzt" }, () => {
	const v = show(`modules[1]{id,pitch_x,kacheln}:\n  haus,1,4\n${plan("1,1,set,0 0 0,,stone")}`);
	assert.match(v.pane("Material").textContent, /für 4 Kacheln/);
});

// ---------- Fehler und Hinweise ----------

test("Fehler klappen die Liste auf, reine Hinweise nicht; ohne Meldung ist sie weg", () => {
	assert.equal(shown(show(HAUS).find(".mcd-problems")), false);
	const hint = show(plan("1,1,set,0 0 0,,hoper")).find(".mcd-problems");
	assert.deepEqual([hint.querySelector("details").open ?? false, hint.querySelector("summary").textContent], [false, "1 Hinweis"]);
	const both = show(plan("1,1,set,0 0 0,,hoper", "1,2,set,0 0,,stone", "1,3,set,0 0,,stone", "1,4,set,1 0 0,,hoppper")).find(".mcd-problems");
	assert.deepEqual([both.querySelector("details").open, both.querySelector("summary").textContent], [true, "2 Fehler · 2 Hinweise"]);
	const many = show(plan(...Array.from({ length: 205 }, (_, i) => `1,${i},set,0,,stone`))).find(".mcd-problems");
	assert.deepEqual([many.querySelectorAll("li").length, many.querySelectorAll("li").at(-1).textContent], [201, "… und 5 weitere"]);
});

test("Ohne lesbaren Plan stehen nur die Fehler da, und ein späterer guter Plan erscheint ganz", () => {
	const v = show("plan:\n  project: Leer\n");
	assert.equal(v.find(".mcd-title").textContent, "Leer");
	assert.ok(v.find(".mcd-problems details").open);
	assert.equal(shown(v.find(".mcd-ctrl")), false);
	assert.equal(shown(v.find(".mcd-3d")), false);
	v.view.update(parsePlan(HAUS));
	assert.ok(shown(v.find(".mcd-3d")) && shown(v.find(".mcd-ctrl")));
	assert.equal(shown(v.find(".mcd-problems")), false);
});

test("Texte aus dem Plan bleiben Text, in jedem Reiter", () => {
	const evil = `<img src=x onerror=alert(1)>"'&`;
	const q = JSON.stringify(evil);
	const v = show(`plan:\n  project: ${q}\n  minecraft: ${q}\nmaterials[1]{role,block}:\n  ${q},${q}\nmodules[1]{id,pitch_x,footprint_xyz,purpose}:\n  haus,1,${q},${q}\nhaus_steps[5]{phase,seq,op,a,b,block,note,name}:\n  1,1,set,0 0 0,,${JSON.stringify(`hopper[x=${evil}]`)},${q},${q}\n  1,2,set-slot,0 0 0,,${q},${q},""\n  1,3,run,"","",${q},${q},${q}\n  1,4,${q},0 0 0,"",${q},"",""\n  1,5,set,${q},"",stone,"",""\n`, { source: evil });
	for (const name of ["3D", "Ebenen", "Schritte", "Material"]) {
		const pane = v.pane(name);
		assert.equal(v.host.querySelectorAll("img").length, 0, name);
		if (name !== "3D") assert.ok(pane.textContent.includes(evil) || pane.all().some((e) => e.title.includes(evil)), name);
	}
	assert.equal(v.find(".mcd-title").textContent, evil);
	assert.ok(v.find(".mcd-badges").textContent.includes(evil));
	assert.ok(v.find(".mcd-foot").textContent.includes(evil));
});

// ---------- Ebenen ----------

test("Ebenen: jede Ebene von oben nach unten, x nach rechts, z nach unten, Pfeil zur Ausgabe", () => {
	const pane = show(HAUS).pane("Ebenen");
	assert.deepEqual(pane.querySelectorAll(".mcd-lh").map((e) => e.textContent), ["Ebene y = 2", "Ebene y = 1", "Ebene y = 0"]);
	const [, middle, ground] = pane.querySelectorAll(".mcd-layer table").map(rows);
	assert.deepEqual(middle, [["", "0", "1"], ["0", "T→", "·"], ["1", "V↓", ""]]);
	assert.deepEqual(ground, [["", "0", "1"], ["0", "S", "S"], ["1", "S", "S"]]);
	assert.match(pane.querySelector(".mcd-legend").textContent, /SStein.*Norden oben/);
	const cell = (text) => pane.querySelectorAll(".mcd-c").find((c) => c.textContent === text);
	assert.match(cell("V↓").title, /^repeater\[facing=north,delay=2\] · 0 1 1 · Schritt 2\.2$/);
	assert.match(cell("T→").title, / · Schritt 1\.2 · Inhalt: 41 Kohle$/);
	assert.ok(cell("·").classes.includes("mcd-air") && !cell("S").classes.includes("mcd-air"));
});

test("Ebenen: Kacheln liegen im Raster nebeneinander, eine einzelne Ebene lässt sich wählen", () => {
	const v = show(`modules[1]{id,pitch_x}:\n  haus,3\nansicht:\n  kacheln: 3\n${HAUS}`);
	const pane = v.pane("Ebenen");
	assert.deepEqual(rows(pane.querySelectorAll("table")[1])[1], ["0", "T→", "·", "", "T→", "·", "", "T→", "·"]);
	const select = pane.querySelector("select");
	assert.deepEqual(select.children.map((o) => o.value), ["alle", "2", "1", "0"]);
	select.value = "1";
	select.fire("change");
	assert.deepEqual(pane.querySelectorAll(".mcd-lh").map((e) => e.textContent), ["Ebene y = 1"]);
	assert.equal(pane.querySelector("select").value, "1");
	v.pane("Material");
	assert.equal(v.pane("Ebenen").querySelectorAll(".mcd-layer").length, 1);
});

test("Ebenen: gibt es die gewählte Ebene nicht mehr, kommt die unterste, ein anderes Modul zeigt wieder alle", () => {
	const v = show(`${HAUS}${steps("turm_steps", "1,1,fill,0 0 0,0 4 0,stone")}`);
	const layers = () => v.pane("Ebenen").querySelectorAll(".mcd-lh").map((e) => e.textContent);
	const choose = (select, value) => { select.value = value; select.fire("change"); };
	choose(v.pane("Ebenen").querySelector("select"), "2");
	assert.deepEqual(layers(), ["Ebene y = 2"]);
	v.range("Bauphase").set(0);
	assert.deepEqual(layers(), ["Ebene y = 0"]);
	choose(v.find(".mcd-ctrl select"), "turm");
	assert.equal(layers().length, 5);
});

test("Ebenen: große Pläne zeigen eine Ebene je Ansicht, beginnend unten", () => {
	const small = show(plan("1,1,fill,0 0 0,24 3 24,stone")).pane("Ebenen");
	assert.equal(small.querySelectorAll(".mcd-layer").length, 4);
	const big = show(plan("1,1,fill,0 5 0,24 9 24,stone")).pane("Ebenen");
	assert.deepEqual(big.querySelectorAll(".mcd-lh").map((e) => e.textContent), ["Ebene y = 5"]);
	assert.match(big.querySelector(".mcd-layerbar").textContent, /eine Ebene je Ansicht \(25 × 25\)/);
	assert.deepEqual(big.querySelector("select").children.map((o) => o.value), ["9", "8", "7", "6", "5"]);
	assert.equal(show(plan('1,1,run,"","",/say hallo')).pane("Ebenen").textContent, "Keine Blöcke.");
});

// ---------- Schritte ----------

test("Schritte: alle Zeilen nach Phase, mit Koordinaten, Block, Notiz und Befehl", () => {
	const pane = show(`haus_steps[5]{phase,seq,op,a,b,block,note,name}:\n  2,1,set,0 1 0,,"minecraft:hopper[facing=east]",zieht,Trichter\n  1,1,fill,0 0 0,1 0 1,stone,"",""\n  2,2,set-slot,0 1 0,,41 Kohle,"",""\n  2,3,run,"","",/say hallo,"",""\n  2,4,entity,0 2 0,,hopper_minecart,"",""\n`).pane("Schritte");
	assert.deepEqual(rows(pane).slice(1), [
		["Phase 1"],
		["1.1", "fill", "0 0 0 → 1 0 1", "stone", ""],
		["Phase 2"],
		["2.1", "set", "0 1 0", "hopper[facing=east]", "zieht (Trichter)"],
		["2.2", "set-slot", "0 1 0", "Inhalt: 41 Kohle", ""],
		["2.3", "run", "", "/say hallo", ""],
		["2.4", "entity", "0 2 0", "hopper_minecart", ""],
	]);
});

test("Schritte: ein Klick markiert und wechselt zu 3D, ein zweiter hebt auf; Befehle sind nicht klickbar", () => {
	const v = show(plan("1,1,set,0 0 0,,stone", '1,2,run,"","",/say hallo'));
	const row = (n) => v.pane("Schritte").querySelectorAll("tr").find((tr) => tr.textContent.startsWith(n));
	row("1.1").click();
	assert.equal(v.tab(), "3D");
	assert.match(v.find(".mcd-stepmark").textContent, /Schritt 1\.1 markiert/);
	assert.ok(row("1.1").classes.includes("mcd-on"));
	row("1.1").click();
	assert.equal(v.find(".mcd-stepmark").textContent, "");
	row("1.1").click();
	v.find(".mcd-stepmark button").click();
	assert.equal(v.find(".mcd-stepmark").textContent, "");
	row("1.2").click();
	assert.equal(v.tab(), "Schritte");
});

test("Schritte späterer Phasen sind blass", () => {
	const v = show(HAUS);
	v.range("Bauphase").set(1);
	assert.deepEqual(v.pane("Schritte").querySelectorAll(".mcd-later").map((tr) => tr.children[0].textContent), ["3.1"]);
});

// ---------- 3D-Fläche nur bei Bedarf ----------

test("Die 3D-Fläche entsteht erst, wenn sie zu sehen ist, und verschwindet mit der Ansicht", () => {
	const v = show(HAUS);
	const canvas = () => v.host.querySelectorAll("canvas").length;
	assert.equal(canvas(), 0);
	v.pane("Material");
	scrollTo(v.find(".mcd-3d"));
	assert.equal(canvas(), 0);
	v.pane("3D");
	assert.equal(canvas(), 1);
	v.view.dispose();
	assert.equal(v.host.childNodes.length, 0);
});

test("Fußzeile: Quelle, Farben und Version des Plans", () => {
	const foot = (source, deps) => show(source, deps).find(".mcd-foot").textContent;
	assert.equal(foot(HAUS, { source: "haus.toon" }), "Quelle: haus.toon · eigene Farben · Koordinaten lokal: x Osten, +z Süden, y oben");
	assert.match(foot(`plan:\n  minecraft: "26.2"\n${HAUS}`), /y oben$/);
	assert.match(foot(`plan:\n  minecraft: "1.21"\n${HAUS}`), / · Plan für 1\.21$/);
});
