// Erzeugt src/data/blocks.json (Block-IDs und Eigenschaften) und src/data/colors.json
// (Durchschnittsfarbe je Block) für eine Minecraft-Version aus misode/mcmeta.
// Es werden nur abgeleitete Zahlen gespeichert, keine Texturen.
// Aufruf: node scripts/gen-data.mjs [version]   (Standard 26.2)
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const version = process.argv[2] ?? "26.2";
const base = "https://raw.githubusercontent.com/misode/mcmeta";
const out = path.resolve("src/data");
const get = async (url, bin) => {
	const r = await fetch(url);
	if (!r.ok) throw new Error(`${url}: ${r.status}`);
	return bin ? Buffer.from(await r.arrayBuffer()) : r.json();
};

const blocks = await get(`${base}/${version}-summary/blocks/data.min.json`);
const registries = await get(`${base}/${version}-summary/registries/data.min.json`);
const atlas = await get(`${base}/${version}-atlas/blocks/data.min.json`);
const png = PNG.sync.read(await get(`${base}/${version}-atlas/blocks/atlas.png`, true));

// Eigenschaften: { id: { prop: [werte] } }
const props = {};
for (const [id, [spec]] of Object.entries(blocks)) props[id] = spec;

// Durchschnittsfarbe des ersten 16er-Felds einer Textur, Transparenz gewichtet
function avg(tex) {
	const e = atlas[`block/${tex}`];
	if (!e) return null;
	const [x0, y0, w] = e; const size = Math.min(w, 16);
	let r = 0, g = 0, b = 0, a = 0;
	for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) {
		const i = (png.width * y + x) * 4; const al = png.data[i + 3] / 255;
		r += png.data[i] * al; g += png.data[i + 1] * al; b += png.data[i + 2] * al; a += al;
	}
	if (a < 1) return null;
	return [r / a, g / a, b / a];
}
// Biom-Tönung für graue Texturen (Ebene, Standardwerte)
const TINT = { grass: [124, 189, 107], foliage: [72, 181, 24], water: [63, 118, 228] };
const tinted = (id) =>
	/^(grass_block|short_grass|tall_grass|fern|large_fern|vine|lily_pad|sugar_cane|attached_.*_stem|.*_stem)$/.test(id) ? "grass"
	: /^(oak|jungle|acacia|dark_oak|mangrove)_leaves$/.test(id) ? "foliage"
	: /^(water|water_cauldron|bubble_column)$/.test(id) ? "water" : null;

const WOODS = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry", "pale_oak", "bamboo", "crimson", "warped"];
const SPECIAL = {
	water: "water_still", lava: "lava_still", bubble_column: "water_still", water_cauldron: "cauldron_side", lava_cauldron: "cauldron_side",
	grass_block: "grass_block_top", redstone_wire: "redstone_dust_dot", redstone_wall_torch: "redstone_torch", wall_torch: "torch",
	soul_wall_torch: "soul_torch", copper_wall_torch: "copper_torch", chest: "oak_planks", trapped_chest: "oak_planks", ender_chest: "obsidian",
	hopper: "hopper_outside", comparator: "comparator", repeater: "repeater", piston: "piston_side", sticky_piston: "piston_side",
	observer: "observer_front", dispenser: "furnace_side", dropper: "furnace_side", crafter: "crafter_north", rail: "rail",
	snow: "snow", fire: "fire_0", soul_fire: "soul_fire_0", lectern: "lectern_sides", bell: "bell_body", barrel: "barrel_side",
	cauldron: "cauldron_side", composter: "composter_side", item_frame: "item_frame", tripwire: "tripwire", lever: "lever",
	shulker_box: "shulker_box", decorated_pot: "terracotta", conduit: "conduit", beacon: "beacon", tnt: "tnt_side",
	bookshelf: "bookshelf", chiseled_bookshelf: "chiseled_bookshelf_side", target: "target_side", note_block: "note_block", jukebox: "jukebox_side",
};
function textureFor(id) {
	const cands = [];
	if (SPECIAL[id]) cands.push(SPECIAL[id]);
	cands.push(id, `${id}_side`, `${id}_front`, `${id}_top`, `${id}_0`, `${id}_stage0`, `${id}_bottom`);
	let b = id
		.replace(/^(potted|infested)_/, "")
		.replace(/_(wall_hanging_sign|hanging_sign|wall_sign|sign|stairs|slab|wall|fence_gate|fence|pressure_plate|button|carpet|wall_banner|banner|wall_head|head|wall_skull|skull|wall_fan|fan|candle_cake|cake|pane)$/, "");
	if (id.endsWith("_carpet")) b = b + "_wool";
	if (id.endsWith("_pane")) b = b === "glass" ? "glass" : b;
	if (WOODS.includes(b)) b = `${b}_planks`;
	if (/brick$/.test(b)) b += "s";
	if (/tile$/.test(b)) b += "s";
	cands.push(b, `${b}_planks`, `${b}_side`, `${b}_top`, `${b}_block`, b.replace(/_wood$/, "_log").replace(/_hyphae$/, "_stem"));
	cands.push(b.replace(/^(waxed_)/, ""), b.replace(/^waxed_/, "").replace(/^(exposed|weathered|oxidized)_/, "$1_"));
	if (/shulker_box$/.test(id)) cands.push(id);
	if (/_bed$/.test(id)) cands.push(id.replace(/_bed$/, "_wool"));
	if (/(^|_)candle$/.test(id)) cands.push(id);
	return cands;
}
const colors = {};
let miss = [];
for (const id of Object.keys(props)) {
	if (/(^|_)air$/.test(id)) continue;
	let c = null;
	for (const t of textureFor(id)) { c = avg(t); if (c) break; }
	if (!c) { miss.push(id); continue; }
	const tt = tinted(id);
	if (tt) c = c.map((v, i) => (v * TINT[tt][i]) / 255);
	colors[id] = "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}
const entities = (registries.entity_type ?? []).map((e) => e.replace(/^minecraft:/, ""));
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "blocks.json"), JSON.stringify({ version, blocks: props, entities }));
fs.writeFileSync(path.join(out, "colors.json"), JSON.stringify(colors));
console.log(`${version}: ${Object.keys(props).length} Blöcke, ${Object.keys(colors).length} Farben, ${entities.length} Objekte; ohne Farbe ${miss.length}: ${miss.slice(0, 40).join(" ")}`);
