import { test } from "node:test";
import assert from "node:assert/strict";
import { DesignView, parsePlan, plan } from "./plugin.mjs";
import { Element } from "./stubs/page.mjs";

/** Der Reiter „Material“ als Text und als Zeilen (ohne Farbfeld): [Block, Anzahl, Stacks]. */
function material(source) {
	const host = new Element("div");
	new DesignView(host, parsePlan(`ansicht:\n  tab: material\n${source}`), { atlas: null, dark: false });
	const pane = host.querySelector(".mcd-mat-pane");
	return { text: pane.textContent, rows: pane.querySelector(".mcd-mat").children.slice(1).map((tr) => tr.children.slice(1).map((td) => td.textContent)) };
}
const amount = (source, id) => material(source).rows.find(([block]) => block.endsWith(` ${id}`))?.[1];

test("Meistgebrauchtes zuerst, gleiche Anzahl nach Namen, Luft zählt nicht", () => {
	const m = material(plan("1,1,fill,0 0 0,2 0 0,stone", "1,2,set,0 1 0,,hopper", "1,3,set,1 1 0,,chest", "1,4,set,2 1 0,,air", "1,5,set,3 1 0,,cave_air", "1,6,entity,0 2 0,,hopper_minecart"));
	assert.deepEqual(m.rows, [["Stein stone", "3", ""], ["Truhe chest", "1", ""], ["Trichter hopper", "1", ""], ["Trichter-Lore hopper_minecart", "1", ""]]);
});

test("Gezählt wird, was am Ende steht: überschriebene Blöcke fallen weg", () => {
	assert.deepEqual(material(plan("1,1,fill,0 0 0,9 0 0,stone", "2,1,fill,0 0 0,3 0 0,glass", "3,1,set,0 0 0,,air")).rows, [["Stein stone", "6", ""], ["Glas glass", "3", ""]]);
});

test("Stacks ab 64 Stück, mit Rest", () => {
	for (const [n, stacks] of [[63, ""], [64, "1 × 64"], [65, "1 × 64 + 1"], [130, "2 × 64 + 2"]]) assert.deepEqual(material(plan(`1,1,fill,1 0 0,${n} 0 0,stone`)).rows[0], ["Stein stone", String(n), stacks]);
});

test("Dieselbe Sorte in verschiedener Lage steht in einer Zeile", () => {
	assert.equal(amount(plan("1,1,set,0 0 0,,oak_log[axis=x]", "1,2,set,1 0 0,,oak_log[axis=y]", "1,3,set,2 0 0,,minecraft:oak_log"), "oak_log"), "3");
});

test("Unter der Liste stehen Inhalte, Zahl der Befehle und Materialrollen", () => {
	const { text } = material(`materials[1]{role,block}:\n  Wand,oak_planks\n${plan("1,1,set,0 0 0,,hopper", "1,2,set-slot,0 0 0,,41 Kohle", '1,3,run,"","",/say a', '1,4,run,"","",/say b')}`);
	assert.match(text, /Inhalte \(set-slot, je Kachel\)PositionInhalt0 0 041 Kohle2 Befehle \(run\) nur in der Schrittliste\.MaterialrollenWandoak_planks$/);
	assert.match(material(plan('1,1,run,"","",/say a')).text, /1 Befehl \(run\)/);
});

for (const [what, id, ...rows] of [
	["Eine Tür", "oak_door", "1,1,set,0 0 0,,oak_door[facing=south;half=lower]", "1,2,set,0 1 0,,oak_door[facing=south;half=upper]"],
	["Ein Bett", "red_bed", "1,1,set,0 0 0,,red_bed[facing=north;part=foot]", "1,2,set,0 0 -1,,red_bed[facing=north;part=head]"],
]) {
	test(`${what} aus zwei Blöcken zählt als ein Gegenstand`, { todo: "BUG MD-7: gezählt werden beide Hälften, die Liste verlangt das Doppelte" }, () => {
		assert.equal(amount(plan(...rows), id), "1");
	});
}
test("Eine doppelte Stufe zählt als zwei Gegenstände", { todo: "BUG MD-7: gezählt wird ein Block, es fehlt die Hälfte" }, () => {
	assert.equal(amount(plan("1,1,fill,0 0 0,3 0 0,oak_slab[type=double]"), "oak_slab"), "8");
});

test("Überlappen sich Kacheln (Raster kleiner als die Breite), zählt die gemeinsame Wand einmal", { todo: "BUG MD-20: sie zählt je Kachel, der Ebenenplan daneben zeigt sie nur einmal" }, () => {
	const source = `modules[1]{id,pitch_x}:\n  haus,2\nansicht:\n  tab: material\n  kacheln: 3\n${plan("1,1,fill,0 0 0,2 0 0,stone")}`;
	const host = new Element("div");
	new DesignView(host, parsePlan(source), { atlas: null, dark: false });
	assert.equal(host.querySelectorAll(".mcd-mat .mcd-r").at(2).textContent, "7");
});
