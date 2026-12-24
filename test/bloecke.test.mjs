import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blockColor, blockLabel, checkBlock, outputDir, parseBlock, shortCodes, stateText } from "../build/test/core.mjs";

const data = JSON.parse(readFileSync(new URL("../src/data/blocks.json", import.meta.url), "utf8"));

test("Lesbar sind Namen mit und ohne Namensraum, Zustände mit Leerzeichen und leere Klammern", () => {
	const read = (raw) => { const b = parseBlock(raw); return b && [b.ns, b.id, b.props]; };
	assert.deepEqual(read(" minecraft:hopper [ facing = north ; enabled=true ] "), ["minecraft", "hopper", { facing: "north", enabled: "true" }]);
	assert.deepEqual(read("create:mechanical_press[x=1,]"), ["create", "mechanical_press", { x: "1" }]);
	assert.deepEqual(read("stone[]"), ["minecraft", "stone", {}]);
	assert.deepEqual(read("hopper[facing]"), ["minecraft", "hopper", { facing: "" }]);
	for (const raw of ["", "Stone", "stone{Items:[]}", "hopper[facing=north", "zwei wörter", null, undefined]) assert.equal(parseBlock(raw), null, String(raw));
	assert.equal(stateText(parseBlock("minecraft:stone")), "stone");
});

test("Jeder Wert aus der Blockliste ist gültig, fremde Namensräume werden nicht geprüft", () => {
	for (const [id, spec] of Object.entries(data.blocks)) for (const [k, values] of Object.entries(spec)) for (const v of values) assert.deepEqual(checkBlock(parseBlock(`${id}[${k}=${v}]`)), [], `${id}[${k}=${v}]`);
	assert.deepEqual(checkBlock(parseBlock("create:mechanical_press[x=1]")), []);
	assert.deepEqual(checkBlock(parseBlock("stone[x=1]")), ["stone: unbekannte Eigenschaft „x“ (möglich: keine)"]);
});

test("Pfeile zeigen zur Ausgabe: Verstärker, Komparator und Beobachter nach hinten, alles andere nach vorn", () => {
	for (const id of ["repeater", "comparator", "observer"]) assert.equal(outputDir(parseBlock(`${id}[facing=north]`)), "south", id);
	assert.equal(outputDir(parseBlock("observer[facing=up]")), "down");
	for (const id of ["hopper", "dropper", "piston", "chest"]) assert.equal(outputDir(parseBlock(`${id}[facing=west]`)), "west", id);
	assert.equal(outputDir(parseBlock("stone")), null);
	assert.equal(outputDir(parseBlock("comparator[facing=quer]")), null);
});

test("Kurzzeichen sind je Plan eindeutig, auch bei vielen ähnlichen Namen", () => {
	const ids = Object.keys(data.blocks).filter((id) => id.startsWith("s")).sort();
	const codes = shortCodes(ids);
	assert.equal(codes.size, ids.length);
	assert.equal(new Set(codes.values()).size, ids.length);
	assert.deepEqual([...shortCodes(["air", "chest", "hopper", "piston", "redstone_wire", "stone"]).values()], ["·", "K", "T", "P", "R", "S"]);
});

test("Jeder Block hat einen lesbaren Namen und eine Farbe", () => {
	assert.deepEqual([blockLabel("hopper"), blockLabel("blue_terracotta")], ["Trichter", "Blue terracotta"]);
	for (const id of [...Object.keys(data.blocks), ...data.entities, "mod_block"]) {
		assert.match(blockColor(id), /^(#[0-9a-f]{6}|rgb\(\d{1,3},\d{1,3},\d{1,3}\))$/, id);
		assert.ok(blockLabel(id), id);
	}
});
