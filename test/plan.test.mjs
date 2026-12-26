import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePlan } from "../build/test/core.mjs";

const HEAD = "{phase,seq,op,a,b,block,note}:";
/** Tabelle aus Zeilen „phase,seq,op,a,b,block“, die Notiz ist leer. */
const table = (name, ...rows) => `${name}[${rows.length}]${HEAD}\n${rows.map((r) => `  ${r},""\n`).join("")}`;
const one = (...rows) => parsePlan(table("haus_steps", ...rows));
const cells = (m) => m.blocks.map((b) => `${b.x} ${b.y} ${b.z} ${b.id}`).sort();
const messages = (p) => p.problems.map((x) => `${x.level} ${x.where}: ${x.message}`);

// ---------- Schritte ausführen ----------

test("fill füllt den ganzen Quader, egal welche Ecke zuerst steht", () => {
	const want = [];
	for (const x of [-1, 0]) for (const y of [2, 3, 4]) for (const z of [5, 6]) want.push(`${x} ${y} ${z} stone`);
	for (const [a, b] of [["-1 2 5", "0 4 6"], ["0 4 6", "-1 2 5"], ["-1 4 5", "0 2 6"]]) assert.deepEqual(cells(one(`1,1,fill,${a},${b},stone`).modules[0]), want.sort());
	assert.deepEqual(cells(one("1,1,fill,3 3 3,3 3 3,stone").modules[0]), ["3 3 3 stone"]);
});

test("Spätere Schritte überschreiben frühere, sortiert nach phase und seq als Zahlen", () => {
	const p = one("2,1,set,0 0 0,,hopper", "1,10,set,0 0 0,,glass", "1,2,set,0 0 0,,stone", "1,2,set,1 0 0,,stone", "10,1,set,1 0 0,,chest", "9,1,set,1 0 0,,dirt");
	assert.deepEqual(cells(p.modules[0]), ["0 0 0 hopper", "1 0 0 chest"]);
	assert.deepEqual(p.modules[0].steps.map((s) => `${s.phase}.${s.seq}`), ["1.2", "1.2", "1.10", "2.1", "9.1", "10.1"]);
	assert.deepEqual(p.modules[0].phases, [1, 2, 9, 10]);
});

test("Jeder Block kennt Schritt, Notiz und Name; Leerzeichen und Kommas in Koordinaten sind erlaubt", () => {
	const p = parsePlan(`haus_steps[2]{phase,seq,op,a,b,block,note,name}:\n  3,7,set,"-1, 2,3",,"minecraft:chest[facing=north,type=single]",Vorrat,Lager\n  3,8, SET ,  4  5 6  ,,glass,"",""\n`);
	assert.deepEqual(p.problems, []);
	const [chest, glass] = p.modules[0].blocks;
	assert.deepEqual([chest.x, chest.y, chest.z, chest.phase, chest.seq, chest.note, chest.name], [-1, 2, 3, 3, 7, "Vorrat", "Lager"]);
	assert.deepEqual(chest.props, { facing: "north", type: "single" });
	assert.deepEqual([glass.x, glass.y, glass.z], [4, 5, 6]);
});

test("Ein fill darf 200 000 Blöcke haben, einer mehr wird abgelehnt und der Rest trotzdem gezeigt", () => {
	const max = one("1,1,fill,0 0 0,199 0 999,stone");
	assert.equal(max.modules[0].blocks.length, 200_000);
	assert.deepEqual(max.problems, []);
	const more = one("1,1,fill,0 0 0,200000 0 0,stone", "1,2,set,0 0 0,,glass");
	assert.equal(more.modules[0].blocks.length, 1);
	assert.deepEqual(cells(more.modules[0]), ["0 0 0 glass"]);
	assert.deepEqual(messages(more), ["fehler haus_steps Zeile 1 (1.1): fill mit 200001 Blöcken ist zu groß (höchstens 200000)"]);
});

test("Falsche Zeilen melden Tabelle, Zeile und Grund; die übrigen Zeilen bleiben", () => {
	const p = one("1,1,set,0 0 0,,stone", "1,2,set,~ ~1 ~,,stone", "1,3,set,0.5 0 0,,stone", "1,4,fill,0 0 0,,stone", "1,5,set,1 1 1,,Stone", "1,6,entity,0 0,,minecart", "1,7,entity,0 0 0,,Lore!", "1,8,set,2 2 2,,");
	assert.deepEqual(messages(p), [
		"fehler haus_steps Zeile 2 (1.2): Koordinate a „~ ~1 ~“ ist nicht „x y z“",
		"fehler haus_steps Zeile 3 (1.3): Koordinate a „0.5 0 0“ ist nicht „x y z“",
		"fehler haus_steps Zeile 4 (1.4): Koordinate b „“ ist nicht „x y z“",
		"fehler haus_steps Zeile 5 (1.5): Block „Stone“ nicht lesbar",
		"fehler haus_steps Zeile 6 (1.6): Koordinate a „0 0“ ist nicht „x y z“",
		"fehler haus_steps Zeile 7 (1.7): Objekt „Lore!“ nicht lesbar",
		"fehler haus_steps Zeile 8 (1.8): Block „“ nicht lesbar",
	]);
	assert.deepEqual(cells(p.modules[0]), ["0 0 0 stone"]);
	assert.equal(p.modules[0].steps.length, 8);
});

test("Unbekannte Blöcke, Eigenschaften, Werte und Objekte sind Hinweise und werden trotzdem gezeigt", () => {
	const p = one("1,1,set,0 0 0,,hoper", "1,2,set,1 0 0,,hoper", "1,3,set,2 0 0,,hopper[facing=up;farbe=rot]", "1,4,set,3 0 0,,mod:kiste[x=1]", "1,5,entity,0 1 0,,lore", "1,6,entity,0 1 0,,mod:lore");
	assert.deepEqual(p.problems.map((x) => x.level), ["hinweis", "hinweis", "hinweis", "hinweis"]);
	assert.match(messages(p)[0], /Zeile 1 .*unbekannter Block „hoper“ \(Minecraft 26\.2\)/);
	assert.match(messages(p)[1], /Zeile 3 .*facing=up gibt es nicht \(möglich: /);
	assert.match(messages(p)[2], /Zeile 3 .*unbekannte Eigenschaft „farbe“/);
	assert.match(messages(p)[3], /Zeile 5 .*unbekanntes Objekt „lore“/);
	assert.equal(p.modules[0].blocks.length, 4);
	assert.equal(p.modules[0].entities.length, 2);
});

test("run und unbekannte Operationen stehen nur in der Schrittliste", () => {
	const p = one('1,1,run,,,"/give @s stone 64"', "1,2,summon,0 0 0,,stone", "1,3,set,0 0 0,,stone");
	assert.deepEqual(p.modules[0].steps.map((s) => s.op), ["run", "summon", "set"]);
	assert.equal(p.modules[0].blocks.length, 1);
	assert.deepEqual(messages(p), ["hinweis haus_steps Zeile 2 (1.2): unbekannte Operation „summon“ (set, fill, set-slot, run, entity); nur in der Schrittliste"]);
});

test("set-slot hängt den Inhalt samt Notiz an den Behälter, auch wenn der erst danach gesetzt wird", () => {
	const p = parsePlan(`haus_steps[3]${HEAD}\n  1,1,set-slot,0 0 0,,41 Pfeile,Filter\n  1,2,set,0 0 0,,hopper,""\n  1,3,set-slot,9 9 9,,leer,""\n`);
	assert.equal(p.modules[0].blocks[0].slots, "41 Pfeile · Filter");
	assert.deepEqual(p.modules[0].slots, [{ at: "0 0 0", text: "41 Pfeile · Filter" }, { at: "9 9 9", text: "leer" }]);
});

test("Mehrere set-slot für denselben Behälter: alle Inhalte bleiben sichtbar", () => {
	const p = one("1,1,set,0 0 0,,hopper", "1,2,set-slot,0 0 0,,41 Kohle", "1,3,set-slot,0 0 0,,1 Stock");
	assert.match(p.modules[0].slots.map((s) => s.text).join(), /41 Kohle/);
	assert.match(p.modules[0].slots.map((s) => s.text).join(), /1 Stock/);
	assert.match(p.modules[0].blocks[0].slots, /41 Kohle/);
});

// ---------- Module und Deltas ----------

test("Kopf und Module: Raster, Grundfläche, Zweck und Vorgaben auch mit deutschen Namen", () => {
	const p = parsePlan(`plan:\n  project: Burg\n  minecraft: "26.2"\nmaterials[1]{rolle,block}:\n  Wand,stone\nmodules[2]:\n  - id: haus\n    pitch: 3\n    footprint: 3x3\n    zweck: Wohnen\n  - id: tor-alt\n    pitch_x: 5\n    footprint_xyz: 5x1x5\n    purpose: Eingang\n${table("haus_steps", "1,1,set,0 0 0,,stone")}${table("tor_alt", "1,1,set,0 0 0,,glass")}`);
	assert.deepEqual(p.problems, []);
	assert.equal(p.title, "Burg");
	assert.deepEqual(p.materials, [{ role: "Wand", block: "stone" }]);
	assert.deepEqual(p.modules.map((m) => [m.id, m.pitch, m.footprint, m.purpose, m.blocks[0].id]), [["haus", 3, "3x3", "Wohnen", "stone"], ["tor-alt", 5, "5x1x5", "Eingang", "glass"]]);
});

test("title statt project, notiz statt note; ohne phase und seq gilt die Reihenfolge der Zeilen in Phase 1", () => {
	const p = parsePlan("plan:\n  title: Turm\nturm_steps[2]{op,a,b,block,notiz}:\n  set,0 0 0,,stone,unten\n  set,0 1 0,,glass,oben\n");
	assert.deepEqual(p.problems, []);
	assert.equal(p.title, "Turm");
	assert.deepEqual(p.modules[0].blocks.map((b) => [b.phase, b.seq, b.note]), [[1, 1, "unten"], [1, 2, "oben"]]);
});

test("Eine Tabelle mit ähnlichem Namen gehört zum Modul, wenn sie eindeutig und noch frei ist", () => {
	const names = (p) => p.modules.map((m) => [m.id, m.table]);
	const near = parsePlan(`modules[1]{id,pitch_x}:\n  tor-links,0\n${table("tor_steps", "1,1,set,0 0 0,,stone")}`);
	assert.deepEqual(names(near), [["tor-links", "tor_steps"]]);
	assert.deepEqual(messages(near), ["hinweis Modul tor-links: Tabelle tor_steps zugeordnet; eindeutiger wäre tor_links_steps"]);
	const two = parsePlan(`modules[1]{id,pitch_x}:\n  tor,0\n${table("tor_links_steps", "1,1,set,0 0 0,,stone")}${table("tor_rechts_steps", "1,1,set,0 0 0,,stone")}`);
	assert.deepEqual(names(two), [["tor", ""], ["tor-links", "tor_links_steps"], ["tor-rechts", "tor_rechts_steps"]]);
	const taken = parsePlan(`modules[2]{id,pitch_x}:\n  tor-links,0\n  tor,0\n${table("tor_steps", "1,1,set,0 0 0,,stone")}`);
	assert.deepEqual(names(taken), [["tor-links", ""], ["tor", "tor_steps"]]);
});

test("Tabellen ohne Eintrag in modules werden eigene Module, Module ohne Tabelle ein Hinweis", () => {
	const p = parsePlan(`modules[2]{id,pitch_x}:\n  haus,0\n  leer,0\n${table("haus_steps", "1,1,set,0 0 0,,stone")}${table("neben_bau_steps", "1,1,set,0 0 0,,glass")}notizen[1]{text}:\n  kein Schritt\n`);
	assert.deepEqual(p.modules.map((m) => m.id), ["haus", "leer", "neben-bau"]);
	assert.deepEqual(messages(p), ["hinweis Modul leer: keine Schritttabelle leer_steps gefunden"]);
	assert.match(messages(parsePlan("plan:\n  project: x\n"))[0], /^fehler Plan: keine Schritttabelle gefunden/);
	assert.match(messages(parsePlan(`modules[1]{id,pitch_x}:\n  "",0\n${table("a_steps", "1,1,set,0 0 0,,stone")}`))[0], /^fehler modules: Modul ohne id/);
});

const modules = (...rows) => `modules[${rows.length}]{id,pitch_x,footprint_xyz,purpose,base}:\n${rows.map((r) => `  ${r}\n`).join("")}`;

test("Ein Delta ersetzt gleiche phase.seq, ergänzt neue und erbt Raster und Grundfläche; die Basis bleibt, wie sie ist", () => {
	const p = parsePlan(modules('a,2,1x1x1,"",""', 'b,0,"","",a') + table("a_steps", "1,1,set,0 0 0,,stone", "1,2,set,0 1 0,,glass") + table("b_delta", "1,2,set,0 2 0,,hopper", "2,1,set,0 0 0,,chest"));
	const [a, b] = p.modules;
	assert.deepEqual(p.problems, []);
	assert.deepEqual(cells(a), ["0 0 0 stone", "0 1 0 glass"]);
	assert.deepEqual(cells(b), ["0 0 0 chest", "0 2 0 hopper"]);
	assert.deepEqual([b.baseId, b.pitch, b.footprint], ["a", 2, "1x1x1"]);
	const own = parsePlan(modules('a,2,1x1x1,"",""', 'b,5,3x1x1,"",a') + table("a_steps", "1,1,set,0 0 0,,stone") + table("b_delta", "1,2,set,0 2 0,,hopper")).modules[1];
	assert.deepEqual([own.pitch, own.footprint], [5, "3x1x1"]);
});

test("Fehlende Basis ist ein Fehler, ein Delta ganz ohne Angabe ein Hinweis; die geänderten Zeilen bleiben sichtbar", () => {
	const p = parsePlan(modules("b,1,1x1x1,x,weg", 'c,1,1x1x1,allein,""') + table("b_delta", "1,1,set,0 0 0,,stone") + table("c_delta", "1,1,set,0 0 0,,glass"));
	assert.deepEqual(messages(p), ["fehler Modul b: Basismodul „weg“ gibt es nicht", "hinweis Modul c: Delta ohne Basismodul (base fehlt), nur die geänderten Zeilen werden gezeigt"]);
	assert.deepEqual(p.modules.map((m) => m.blocks.length), [1, 1]);
});

test("Der Name der Basis in purpose zählt nur als ganzes Wort", () => {
	const p = parsePlan(modules('ende,1,1x1x1,"",""', 'ende-lang,1,1x1x1,"",""', 'c,1,1x1x1,"wie ende-lang, nur kürzer",""') + table("ende_steps", "1,1,set,0 0 0,,stone") + table("ende_lang_steps", "1,1,set,0 0 0,,glass") + table("c_delta", "1,2,set,0 1 0,,hopper"));
	assert.equal(p.modules[2].baseId, "ende-lang");
});

test("base mit einer Tabelle namens …_steps, wie es die Vorlage für ChatGPT und Claude vorgibt: die Basis gehört dazu", () => {
	const p = parsePlan(modules('a,1,1x1x1,"",""', 'b,1,1x1x1,"",a') + table("a_steps", "1,1,set,0 0 0,,stone") + table("b_steps", "2,1,set,0 1 0,,glass"));
	assert.ok(p.modules[1].blocks.length === 2 || (p.modules[1].baseId === undefined && p.problems.length > 0), JSON.stringify(cells(p.modules[1])));
});

test("Ein Delta auf ein Delta enthält alle drei Stufen, egal in welcher Reihenfolge sie stehen", () => {
	const p = parsePlan(modules('a,1,1x1x1,"",""', 'c,1,1x1x1,"",b', 'b,1,1x1x1,"",a') + table("a_steps", "1,1,set,0 0 0,,stone") + table("b_delta", "1,2,set,0 1 0,,glass") + table("c_delta", "1,3,set,0 2 0,,hopper"));
	assert.deepEqual(cells(p.modules[1]), ["0 0 0 stone", "0 1 0 glass", "0 2 0 hopper"]);
});

test("Zwei Zeilen mit derselben phase.seq im Delta: keine geht still verloren", () => {
	const p = parsePlan(modules('a,1,1x1x1,"",""', 'b,1,1x1x1,"",a') + table("a_steps", "1,1,set,0 0 0,,stone") + table("b_delta", "1,1,set,0 1 0,,glass", "1,1,set,0 2 0,,hopper"));
	assert.ok(p.modules[1].blocks.length === 2 || p.problems.length > 0);
});

test("Das Beispiel aus dem README ist ein fehlerfreier Plan", () => {
	const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8").replace(/\r/g, "");
	const p = parsePlan(readme.match(/## Format\n+```text\n([^]*?)```/)[1]);
	assert.deepEqual(p.problems, []);
	assert.deepEqual(p.modules.map((m) => [m.id, m.blocks.length]), [["entlader", 6], ["entlader-ende", 6]]);
	assert.ok(cells(p.modules[1]).includes("0 1 0 stone_brick_wall"));
});

// ---------- Leicht fehlerhafte Pläne (README: „wird trotzdem gezeigt“) ----------

const GOOD = table("haus_steps", "1,1,set,0 0 0,,stone", "1,2,set,1 0 0,,glass");
for (const [what, text] of [
	["Windows-Zeilenenden", GOOD.replace(/\n/g, "\r\n")],
	["ein BOM am Anfang", `\uFEFF${GOOD}`],
	["Kommentare und Leerzeilen am Ende", `# Stand: 3.12.\n${GOOD}\n\n# unten\n`],
	["ein Kommentar zwischen den Schritten", GOOD.replace("\n  1,2", "\n  # Dach: später\n  1,2")],
]) {
	test(`Ohne Hinweis gelesen: ${what}`, () => {
		const p = parsePlan(text);
		assert.deepEqual(p.problems, []);
		assert.equal(p.modules[0].blocks.length, 2);
	});
}
test("Windows-Zeilenenden ändern am Gelesenen nichts", () => {
	const text = `plan:\n  project: Burg\nansicht:\n  tab: material\nhaus_steps[1]{phase,seq,op,a,b,block,note}:\n  1,1,set,0 0 0,,stone,Grund\n`;
	assert.deepEqual(parsePlan(text.replace(/\n/g, "\r\n")), parsePlan(text));
});
test("Eine Liste oder ein bloßer Text ist kein Plan und wird so gemeldet", () => {
	for (const text of ["[1]{phase,seq,op,a,b,block,note}:\n  1,1,set,0 0 0,,stone,x\n", "Hallo"]) assert.match(messages(parsePlan(text)).join(), /^fehler TOON: Der Inhalt ist kein TOON-Objekt/, text);
});
for (const [what, text] of [
	["zu große Zahl in [n]", GOOD.replace("[2]", "[5]")],
	["zu kleine Zahl in [n]", GOOD.replace("[2]", "[1]")],
	["Leerzeile zwischen den Schritten", GOOD.replace("\n  1,2", "\n\n  1,2")],
	["Tabs als Einrückung", GOOD.replace(/\n {2}/g, "\n\t")],
	["vier Leerzeichen als Einrückung", GOOD.replace(/\n {2}/g, "\n    ")],
]) {
	test(`Mit Hinweis gelesen: ${what}`, () => {
		const p = parsePlan(text);
		assert.equal(p.modules[0]?.blocks.length, 2, JSON.stringify(messages(p)));
		assert.ok(p.problems.length <= 1 && p.problems.every((x) => x.level === "hinweis" && /trotzdem gelesen/.test(x.message)), JSON.stringify(messages(p)));
	});
}
test("Der Hinweis nennt die Zeile der Datei, auch hinter Kommentaren", () => {
	const p = parsePlan(`# eins\n# zwei\nplan:\n  project: x\n# drei\n${GOOD.replace("0 0 0,,stone", '"0 0 0,,stone')}`);
	assert.equal(p.problems[0].where, "Zeile 7");
});

for (const [what, text] of [
	["ein Komma zu viel, etwa in einem Blockstate ohne Anführungszeichen", GOOD.replace("glass", "hopper[facing=south,enabled=true]")],
	["ein Wert zu wenig", GOOD.replace(',,glass,""', ",glass")],
]) {
	test(`Trotzdem gezeigt: ${what}`, () => {
		const p = parsePlan(text);
		assert.ok(p.modules[0]?.blocks.some((b) => b.id === "stone"));
	});
}

for (const [what, text] of [
	["leerer Eintrag in modules", `modules[1]: null\n${GOOD}`],
	["leerer Eintrag in materials", `materials[1]: null\n${GOOD}`],
	["Sonderzeichen in der id eines Moduls", modules('c++,1,1x1x1,"",""', 'b,1,1x1x1,wie oben,""') + table("b_delta", "1,1,set,0 0 0,,stone")],
]) {
	test(`Kein Absturz: ${what}`, () => {
		assert.doesNotThrow(() => parsePlan(text));
	});
}

test("Eine Phase, die keine Zahl ist, wird gemeldet", () => {
	const p = one("1,1,set,0 0 0,,stone", "Dach,1,set,0 1 0,,glass");
	assert.ok(p.problems.length > 0);
});

test("Viele Blockstates mit Komma: alle Blöcke sind da, ein Hinweis nennt die erste Zeile", () => {
	const p = one(...Array.from({ length: 300 }, (_, i) => `1,${i + 1},set,${i} 0 0,,hopper[facing=south,enabled=true]`));
	assert.equal(p.modules[0].blocks.length, 300);
	assert.deepEqual(p.modules[0].blocks[0].props, { facing: "south", enabled: "true" });
	assert.deepEqual(p.problems.map((x) => [x.level, x.where]), [["hinweis", "Zeile 2"]]);
	assert.match(p.problems[0].message, /299 weiteren/);
});

test("Eine unlesbare Zeile fehlt und wird als Fehler mit ihrer Zeile genannt", () => {
	const p = one("1,1,set,0 0 0,,stone", "1,2,set,1 0 0,,glass,zu,viel,dabei", "1,3,set,2 0 0,,dirt");
	assert.deepEqual(p.modules[0].blocks.map((b) => b.id), ["stone", "dirt"]);
	assert.deepEqual(p.problems, [{ level: "fehler", where: "Zeile 3", message: "10 Werte statt 7; Texte mit Komma und leere Felder brauchen Anführungszeichen (Zeile ausgelassen)" }]);
});

test("Verweisen Basismodule im Kreis, wird es gemeldet statt endlos gesucht", () => {
	const p = parsePlan(modules('a,1,1x1x1,"",b', 'b,1,1x1x1,"",a') + table("a_steps", "1,1,set,0 0 0,,stone") + table("b_steps", "1,2,set,0 1 0,,glass"));
	assert.match(messages(p).join(), /im Kreis/);
	assert.equal(p.modules[0].blocks.length, 2);
});

// ---------- ansicht: ----------

const view = (lines) => parsePlan(`ansicht:\n${lines}${GOOD}`);

test("ansicht: liest alle Angaben, begrenzt die Kacheln und nennt Unbekanntes", () => {
	const p = view("  modul: haus\n  kacheln: 4\n  tab: Ebenen\n  phase: 1\n  schnitt: -2\n");
	assert.deepEqual(p.view, { modul: "haus", kacheln: 4, tab: "ebenen", phase: 1, schnitt: -2 });
	assert.deepEqual(p.problems, []);
	assert.equal(view("  kacheln: 0\n").view.kacheln, 1);
	assert.equal(view("  kacheln: 99\n").view.kacheln, 32);
	assert.equal(view("  kacheln: viele\n").view.kacheln, 1);
	assert.match(messages(view("  tab: liste\n  hoehe: 3\n")).join("\n"), /unbekannte Option „hoehe“[^]*„liste“ gibt es nicht/);
	assert.deepEqual(parsePlan(`view:\n  tab: material\n${GOOD}`).view, { tab: "material" });
});

for (const [name, word] of [["phase", "alle"], ["schnitt", "ganz"]]) {
	test(`${name}: ${word} (das Wort aus der Bedienleiste) blendet nichts aus`, () => {
		assert.equal(view(`  ${name}: ${word}\n`).view[name] ?? null, null);
	});
}

test("kacheln ist eine ganze Zahl", () => {
	assert.ok(Number.isInteger(view("  kacheln: 2.5\n").view.kacheln));
});
