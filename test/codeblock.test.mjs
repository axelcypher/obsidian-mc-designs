import { test } from "node:test";
import assert from "node:assert/strict";
import { plan, settle, showBlock, start, steps } from "./plugin.mjs";
import { wait } from "./stubs/page.mjs";

const HAUS = plan("1,1,set,0 0 0,,stone", "2,1,set,1 0 0,,glass");
const ZWEI = `${HAUS}${steps("turm_steps", "1,1,set,0 0 0,,obsidian")}`;

const problems = (el) => el.querySelectorAll(".mcd-problems li").map((li) => li.textContent);
const tab = (el) => el.querySelector(".mcd-tabs .on")?.textContent;
const material = (el) => {
	el.querySelectorAll(".mcd-tabs button").find((b) => b.textContent === "Material").click();
	return el.querySelector(".mcd-mat").textContent;
};

test("Der Plan steht im Block selbst, ohne den Reiter „Text“", async () => {
	const { el } = await showBlock(await start(), HAUS);
	assert.equal(el.querySelector(".mcd-title").textContent, "haus");
	assert.match(el.querySelector(".mcd-foot").textContent, /^Quelle: Codeblock/);
	assert.deepEqual(el.querySelectorAll(".mcd-tabs button").map((b) => b.textContent), ["3D", "Ebenen", "Schritte", "Material"]);
	assert.ok(!el.querySelector("textarea"));
});

for (const source of ["datei: [[haus.toon]]", 'datei: "[[haus.toon]]"', "datei: [[plaene/haus.toon|Mein Haus]]", "datei: [[haus.toon#oben]]", "datei: plaene/haus.toon", "datei: haus.toon", "datei: /plaene//haus.toon"]) {
	test(`${source} zeigt den Plan aus der Datei`, async () => {
		const { el } = await showBlock(await start({ "plaene/haus.toon": HAUS }), source);
		assert.equal(el.querySelector(".mcd-title").textContent, "haus");
		assert.match(el.querySelector(".mcd-foot").textContent, /^Quelle: haus\.toon/);
	});
}

test("Heißen zwei Pläne gleich, gilt der im Ordner der Notiz", async () => {
	const s = await start({ "a/plan.toon": HAUS, "b/plan.toon": ZWEI.replace(HAUS, "") });
	assert.equal((await showBlock(s, "datei: [[plan.toon]]", "a/notiz.md")).el.querySelector(".mcd-title").textContent, "haus");
	assert.equal((await showBlock(s, "datei: [[plan.toon]]", "b/notiz.md")).el.querySelector(".mcd-title").textContent, "turm");
});

test("Hinweise aus dem Block und aus der Datei stehen beide da", async () => {
	const s = await start({ "p.toon": HAUS.replace("glass", "glas") });
	const { el } = await showBlock(s, "datei: [[p.toon]]\nansicht:\n  tab: liste");
	assert.deepEqual(problems(el).map((p) => p.split(":")[0]), ["ansicht.tab", "haus_steps Zeile 2 (2.1)"]);
});

test("Fehlende Datei, leerer Verweis und leerer Block sagen, was fehlt", async () => {
	const s = await start({ "notiz.md": "# Haus", "plaene/x.toon": HAUS });
	assert.match((await showBlock(s, "datei: plaene")).text(), /Datei „plaene“ nicht gefunden/);
	assert.equal((await showBlock(s, "datei: [[weg.toon]]")).text(), "mc-design: Datei „weg.toon“ nicht gefunden. Angabe als datei: [[plan.toon]] oder Pfad im Vault.");
	assert.match((await showBlock(s, 'datei: ""')).text(), /datei: ist leer/);
	assert.match((await showBlock(s, "")).el.querySelector(".mcd-problems").textContent, /1 Fehler.*keine Schritttabelle gefunden/);
});

test("Die Ansicht im Block geht vor der Ansicht in der Datei", async () => {
	const s = await start({ "p.toon": `ansicht:\n  tab: schritte\n  modul: haus\n${ZWEI}` });
	const own = (await showBlock(s, "datei: [[p.toon]]")).el;
	assert.equal(tab(own), "Schritte");
	assert.equal(own.querySelector(".mcd-ctrl select").value, "haus");
	const set = (await showBlock(s, "datei: [[p.toon]]\nansicht:\n  tab: material\n  modul: turm")).el;
	assert.equal(tab(set), "Material");
	assert.equal(set.querySelector(".mcd-ctrl select").value, "turm");
});

test("Ein Modul, das es nicht gibt, wird einmal gemeldet; gezeigt wird das erste", async () => {
	const s = await start({ "p.toon": ZWEI });
	const { el } = await showBlock(s, "datei: [[p.toon]]\nansicht:\n  modul: keller");
	assert.deepEqual(problems(el), ["ansicht.modul: Modul „keller“ gibt es nicht"]);
	assert.equal(el.querySelector(".mcd-ctrl select").value, "haus");
	assert.equal(problems((await showBlock(s, `ansicht:\n  modul: keller\n${ZWEI}`)).el).length, 1);
});

test("Ändert sich die Datei, zieht der Block nach und behält Modul und Reiter", async () => {
	const s = await start({ "p.toon": ZWEI, "q.toon": HAUS });
	const { el } = await showBlock(s, "datei: [[p.toon]]");
	const select = el.querySelector(".mcd-ctrl select");
	select.value = "turm";
	select.fire("change");
	assert.match(material(el), /Obsidian/);
	const view = el.querySelector(".mcd");
	s.vault.reads = [];
	await s.vault.changeOutside("q.toon", "kaputt");
	assert.deepEqual(s.vault.reads, []);
	await s.vault.changeOutside("p.toon", ZWEI.replace("obsidian", "hopper"));
	assert.ok(el.querySelector(".mcd") === view);
	assert.equal(tab(el), "Material");
	assert.equal(select.value, "turm");
	assert.match(material(el), /Trichter/);
});

test("Fällt das gewählte Modul weg, zeigt der Block das erste", async () => {
	const s = await start({ "p.toon": ZWEI });
	const { el } = await showBlock(s, "datei: [[p.toon]]\nansicht:\n  modul: turm");
	await s.vault.changeOutside("p.toon", HAUS);
	assert.equal(el.querySelector(".mcd-ctrl select").value, "haus");
	assert.match(material(el), /Stein/);
});

test("Wird die Datei umbenannt und dann geändert, steht die Meldung statt des alten Plans da", async () => {
	const s = await start({ "p.toon": HAUS });
	const { el, text } = await showBlock(s, "datei: [[p.toon]]");
	s.vault.rename("p.toon", "q.toon");
	await s.vault.changeOutside("q.toon", ZWEI);
	assert.match(text(), /^mc-design: Datei „p\.toon“ nicht gefunden/);
	assert.ok(!el.querySelector(".mcd"));
});

test("Wird die Datei erst nach dem Öffnen der Notiz angelegt, erscheint der Plan", { todo: "BUG MD-24: ein Block ohne Datei wartet auf nichts, erst das nächste Öffnen der Notiz findet sie" }, async () => {
	const s = await start();
	const { el } = await showBlock(s, "datei: [[neu.toon]]");
	await s.vault.create("neu.toon", HAUS);
	await s.vault.changeOutside("neu.toon", HAUS);
	assert.ok(el.querySelector(".mcd"));
});

test("Geschlossene Notiz: Ansicht weg, spätere Änderungen lösen nichts mehr aus", async () => {
	const s = await start({ "p.toon": HAUS });
	const { el, child } = await showBlock(s, "datei: [[p.toon]]");
	child.unload();
	assert.ok(!el.querySelector(".mcd"));
	await s.vault.changeOutside("p.toon", ZWEI);
	s.app.workspace.trigger("css-change");
	await wait(3000);
	assert.equal(el.childNodes.length, 0);
	assert.deepEqual([s.vault.handlers.length, s.app.workspace.handlers.length], [0, 0]);
});

test("Notiz geschlossen, bevor die Datei gelesen ist: nichts bleibt zurück", { todo: "BUG MD-25: der Block baut die Ansicht danach trotzdem und meldet sich an, abgemeldet wird er nie" }, async () => {
	const s = await start({ "p.toon": HAUS });
	const el = document.createElement("div");
	let child;
	s.plugin.processors["mc-design"]("datei: [[p.toon]]", el, { sourcePath: "notiz.md", addChild: (c) => { child = c; } });
	const ready = child.load();
	child.unload();
	await ready;
	assert.deepEqual([el.childNodes.length, s.vault.handlers.length, s.app.workspace.handlers.length], [0, 0, 0]);
});

test("Wechsel zwischen hell und dunkel baut die Ansicht neu, andere Stiländerungen nicht", async () => {
	const s = await start();
	const { el, child } = await showBlock(s, HAUS);
	const light = el.querySelector(".mcd");
	s.app.workspace.trigger("css-change");
	await settle();
	assert.ok(el.querySelector(".mcd") === light);
	document.body.classList.toggle("theme-dark", true);
	s.app.workspace.trigger("css-change");
	await settle();
	assert.equal(el.querySelectorAll(".mcd").length, 1);
	assert.ok(el.querySelector(".mcd-dark"));
	document.body.classList.toggle("theme-dark", false);
	child.unload();
});

// ---------- Befehl „Codeblock mc-design einfügen“ ----------

/** Editor von Obsidian mit einem Text und der Schreibmarke darin (als „|“ angegeben). */
function editor(marked) {
	const before = marked.slice(0, marked.indexOf("|")).split("\n");
	const ed = {
		text: marked.replace("|", ""),
		cursor: { line: before.length - 1, ch: before.at(-1).length },
		getCursor: () => ed.cursor,
		setCursor: (at) => { ed.cursor = at; },
		at: (pos) => ed.text.split("\n").slice(0, pos.line).reduce((n, l) => n + l.length + 1, 0) + pos.ch,
		getLine: (n) => ed.text.split("\n")[n],
		lineCount: () => ed.text.split("\n").length,
		replaceRange: (text, from, to = from) => { ed.text = ed.text.slice(0, ed.at(from)) + text + ed.text.slice(ed.at(to)); },
		replaceSelection: (text) => ed.replaceRange(text, ed.cursor),
		marked: () => `${ed.text.slice(0, ed.at(ed.cursor))}|${ed.text.slice(ed.at(ed.cursor))}`,
	};
	return ed;
}
async function insert(marked) {
	const ed = editor(marked);
	(await start()).plugin.commands["insert-block"].editorCallback(ed);
	return ed;
}

test("Der Befehl fügt in einer leeren Zeile einen Block mit leerem Verweis ein", async () => {
	const ed = await insert("Vorher\n|\nNachher");
	assert.equal(ed.text, "Vorher\n```mc-design\ndatei: [[]]\n```\n\nNachher");
	assert.equal(ed.cursor.line, 2);
});

test("Nach dem Einfügen steht die Schreibmarke zwischen den Klammern", { todo: "BUG MD-22: sie steht ein Zeichen zu weit rechts, der getippte Name landet in „[[]name]“" }, async () => {
	assert.match((await insert("|")).marked(), /datei: \[\[\|\]\]/);
});

test("In einer Zeile mit Text steht der Block danach für sich und ist als Block lesbar", { todo: "BUG MD-23: er beginnt mitten in der Zeile, Obsidian erkennt ihn dort nicht" }, async () => {
	const { text } = await insert("Unser Haus:| steht am See");
	assert.match(text, /^```mc-design\ndatei: \[\[\]\]\n```$/m);
	assert.match(text, /Unser Haus:/);
	assert.match(text, /steht am See/);
});
