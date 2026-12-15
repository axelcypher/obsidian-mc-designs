import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePlan, parseBlockSource, parseBlock, stateText, checkBlock, materialCounts, fileTarget, MC_VERSION } from "../build/test/core.mjs";

const fixture = readFileSync(new URL("./fixtures/bahnhof.toon", import.meta.url), "utf8");

test("Beispiel ohne Fehler, Module und Kopf", () => {
	const p = parsePlan(fixture);
	assert.equal(p.title, "Bahnhof Beispiel");
	assert.deepEqual(p.modules.map((m) => m.id), ["entlader", "entlader-ende", "huette"]);
	assert.deepEqual(p.problems, []);
	assert.equal(p.materials.length, 3);
});

test("Delta ersetzt Zeilen gleicher phase.seq und ergänzt neue", () => {
	const p = parsePlan(fixture);
	const ende = p.modules.find((m) => m.id === "entlader-ende");
	assert.equal(ende.baseId, "entlader");
	const at = (x, y, z) => ende.blocks.find((b) => b.x === x && b.y === y && b.z === z);
	assert.equal(at(0, 1, 0).id, "stone_brick_wall");
	assert.equal(at(0, 1, 1).id, "lantern");
	assert.equal(at(0, 0, 0).id, "hopper");
	assert.equal(ende.pitch, 1);
});

test("Blockstates mit ; und , und optionalem Namensraum", () => {
	const a = parseBlock("minecraft:hopper[facing=north;enabled=true]");
	assert.equal(a.id, "hopper");
	assert.deepEqual(a.props, { facing: "north", enabled: "true" });
	assert.equal(stateText(a), "hopper[facing=north,enabled=true]");
	assert.deepEqual(parseBlock("hopper[facing=north,enabled=true]").props, a.props);
});

test("Blockprüfung gegen die Blockliste", () => {
	assert.equal(MC_VERSION, "26.2");
	assert.deepEqual(checkBlock(parseBlock("hopper[facing=south]")), []);
	assert.match(checkBlock(parseBlock("hoper"))[0], /unbekannter Block/);
	assert.match(checkBlock(parseBlock("hopper[facing=up]"))[0], /facing=up gibt es nicht/);
	assert.match(checkBlock(parseBlock("hopper[color=red]"))[0], /unbekannte Eigenschaft/);
});

test("set-slot hängt am Block, entity mit Kommazahlen, run nur in der Liste", () => {
	const p = parsePlan(fixture);
	const e = p.modules[0];
	assert.equal(e.blocks.find((b) => b.id === "chest").slots, "leer");
	assert.equal(e.entities[0].id, "hopper_minecart");
	const q = parsePlan(`m_steps[1]{phase,seq,op,a,b,block,note}:\n  1,1,entity,0.5 1 0.25,,armor_stand,""\n`);
	assert.deepEqual([q.modules[0].entities[0].x, q.modules[0].entities[0].z], [0.5, 0.25]);
	assert.ok(p.modules[2].steps.some((s) => s.op === "run"));
});

test("Material zählt je Kachel, ohne Luft", () => {
	const p = parsePlan(fixture);
	const c = new Map(materialCounts(p.modules[0], 4).blocks);
	assert.equal(c.get("hopper"), 4);
	assert.equal(c.get("stone_bricks"), 16);
	assert.equal(c.get("air"), undefined);
	assert.equal(c.get("hopper_minecart"), 4);
});

test("Kommentare, falsche Zeilenzahl und Leerzeilen werden nachsichtig gelesen", () => {
	const p = parsePlan(`# Kopf\nm_steps[1]{phase,seq,op,a,b,block,note}:\n  1,1,set,0 0 0,,stone,""\n# mitten drin\n  1,2,set,1 0 0,,stone,""\n`);
	assert.equal(p.modules[0].blocks.length, 2);
	assert.equal(p.problems.length, 1);
	assert.equal(p.problems[0].level, "hinweis");
	assert.equal(p.problems[0].where, "Zeile 5");
});

test("Fehler mit Zeilennummer, unbekannte Operation als Hinweis", () => {
	const p = parsePlan(`m_steps[1]{phase,seq,op,a,b,block,note}:\n  1,1,set,0 0,,stone,""\n  1,2,move,0 0 0,,stone,""\n`);
	assert.ok(p.problems.some((x) => x.level === "fehler" && /Koordinate a/.test(x.message)));
	assert.ok(p.problems.some((x) => /unbekannte Operation/.test(x.message)));
});

test("Verweis auf eine Datei im Codeblock, mit und ohne Anführungszeichen", () => {
	for (const src of ['datei: "[[plan.toon]]"', "datei: [[plan.toon]]", "datei: [[ordner/plan.toon|Plan]]\nansicht:\n  modul: mis-slice\n  kacheln: 4"]) {
		const b = parseBlockSource(src);
		assert.ok(b.file === "plan.toon" || b.file === "ordner/plan.toon", src);
		assert.equal(b.plan, undefined);
	}
	const b = parseBlockSource("datei: [[plan.toon]]\nansicht:\n  modul: mis-slice\n  kacheln: 4\n  farbe: rot");
	assert.deepEqual(b.view, { modul: "mis-slice", kacheln: 4 });
	assert.match(b.problems[0].message, /unbekannte Option/);
	assert.equal(fileTarget("[[a/b.toon#x]]"), "a/b.toon");
});

test("Tabelle mit ähnlichem Namen wird zugeordnet, Basis aus purpose erkannt", () => {
	const p = parsePlan(`modules[3]{id,pitch_x,footprint_xyz,purpose}:\n  slice,2,1x1x1,Grund\n  slice-b,2,1x1x1,wie slice\n  filter-x,1,1x1x1,Filter\nslice_steps[1]{phase,seq,op,a,b,block,note}:\n  1,1,set,0 0 0,,stone,""\nslice_b_delta[1]{phase,seq,op,a,b,block,note}:\n  1,2,set,1 0 0,,dirt,""\nfilter_steps[1]{phase,seq,op,a,b,block,note}:\n  1,1,set,0 0 0,,hopper,""\n`);
	assert.equal(p.modules.find((m) => m.id === "filter-x").blocks.length, 1);
	assert.equal(p.modules.find((m) => m.id === "slice-b").blocks.length, 2);
	assert.ok(p.problems.some((x) => /aus purpose erkannt/.test(x.message)));
});
