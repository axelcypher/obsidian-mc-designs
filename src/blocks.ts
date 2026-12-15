import data from "./data/blocks.json";
import colorData from "./data/colors.json";

export const MC_VERSION: string = (data as { version: string }).version;
const BLOCKS = (data as { blocks: Record<string, Record<string, string[]>> }).blocks;
const ENTITIES = new Set((data as { entities: string[] }).entities);
const COLORS = colorData as Record<string, string>;

export interface BlockRef {
	/** ohne Namensraum, z. B. `hopper` */
	id: string;
	ns: string;
	props: Record<string, string>;
	raw: string;
}

/** `minecraft:hopper[facing=north;enabled=true]`: Eigenschaften mit `;` oder `,` getrennt, Namensraum optional. */
export function parseBlock(raw: string): BlockRef | null {
	const s = String(raw ?? "").trim();
	const m = s.match(/^(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)\s*(?:\[(.*)\])?$/);
	if (!m) return null;
	const props: Record<string, string> = {};
	if (m[3]) for (const kv of m[3].split(/[;,]/)) {
		if (!kv.trim()) continue;
		const i = kv.indexOf("=");
		if (i < 0) props[kv.trim()] = "";
		else props[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
	}
	return { id: m[2], ns: m[1] ?? "minecraft", props, raw: s };
}

export function stateText(b: { id: string; props: Record<string, string> }): string {
	const p = Object.entries(b.props);
	return b.id + (p.length ? `[${p.map(([k, v]) => `${k}=${v}`).join(",")}]` : "");
}

export function isKnownBlock(id: string): boolean {
	return id in BLOCKS;
}
export function isKnownEntity(id: string): boolean {
	return ENTITIES.has(id);
}

/** Prüft Block und Eigenschaften gegen die Blockliste; liefert Meldungen. */
export function checkBlock(b: BlockRef): string[] {
	if (b.ns !== "minecraft") return [];
	const spec = BLOCKS[b.id];
	if (!spec) return [`unbekannter Block „${b.id}“ (Minecraft ${MC_VERSION})`];
	const out: string[] = [];
	for (const [k, v] of Object.entries(b.props)) {
		if (!(k in spec)) out.push(`${b.id}: unbekannte Eigenschaft „${k}“ (möglich: ${Object.keys(spec).join(", ") || "keine"})`);
		else if (!spec[k].includes(v)) out.push(`${b.id}: ${k}=${v} gibt es nicht (möglich: ${spec[k].join(", ")})`);
	}
	return out;
}

const LABELS: Record<string, string> = {
	air: "Luft (frei halten)", stone: "Stein", smooth_stone: "Glatter Stein", cobblestone: "Bruchstein", stone_bricks: "Steinziegel",
	dirt: "Erde", grass_block: "Grasblock", sand: "Sand", gravel: "Kies", glass: "Glas", water: "Wasser", lava: "Lava", obsidian: "Obsidian",
	chest: "Truhe", trapped_chest: "Redstone-Truhe", barrel: "Fass", hopper: "Trichter", dropper: "Spender", dispenser: "Werfer",
	comparator: "Komparator", repeater: "Verstärker", redstone_wire: "Redstone", redstone_torch: "Redstone-Fackel",
	redstone_wall_torch: "Redstone-Fackel (Wand)", redstone_block: "Redstone-Block", redstone_lamp: "Redstone-Lampe", lever: "Hebel",
	stone_button: "Steinknopf", observer: "Beobachter", piston: "Kolben", sticky_piston: "Klebriger Kolben", rail: "Schiene",
	powered_rail: "Antriebsschiene", detector_rail: "Sensorschiene", activator_rail: "Aktivierungsschiene", target: "Zielblock",
	note_block: "Notenblock", slime_block: "Schleimblock", honey_block: "Honigblock", torch: "Fackel", wall_torch: "Fackel (Wand)",
	shulker_box: "Shulkerkiste", crafter: "Werkbank (Crafter)", composter: "Komposter", sugar_cane: "Zuckerrohr", kelp: "Seetang",
	soul_sand: "Seelensand", magma_block: "Magmablock", item_frame: "Rahmen", glow_item_frame: "Leuchtrahmen", chest_minecart: "Kisten-Lore",
	hopper_minecart: "Trichter-Lore", minecart: "Lore", armor_stand: "Rüstungsständer", oak_sign: "Eichenschild", oak_wall_sign: "Eichenschild (Wand)",
	glass_pane: "Glasscheibe", lantern: "Laterne", soul_lantern: "Seelenlaterne", oak_door: "Eichentür", iron_door: "Eisentür", oak_planks: "Eichenbretter",
	spruce_planks: "Fichtenbretter", birch_planks: "Birkenbretter", spruce_stairs: "Fichtentreppe", oak_stairs: "Eichentreppe", stone_brick_stairs: "Steinziegeltreppe",
	spruce_slab: "Fichtenstufe", oak_slab: "Eichenstufe", smooth_stone_slab: "Glatte Steinstufe", stone_brick_slab: "Steinziegelstufe", stone_brick_wall: "Steinziegelmauer",
	cobblestone_wall: "Bruchsteinmauer", oak_fence: "Eichenzaun", oak_log: "Eichenstamm", spruce_log: "Fichtenstamm", oak_leaves: "Eichenlaub", ladder: "Leiter",
	scaffolding: "Gerüst", bookshelf: "Bücherregal", crafting_table: "Werkbank", furnace: "Ofen", blast_furnace: "Schmelzofen", smoker: "Räucherofen",
	ender_chest: "Endertruhe", white_wool: "Weiße Wolle", terracotta: "Terrakotta", bricks: "Ziegelsteine", deepslate: "Tiefenschiefer", tuff: "Tuffstein",
	copper_block: "Kupferblock", iron_block: "Eisenblock", gold_block: "Goldblock", diamond_block: "Diamantblock", tnt: "TNT", bell: "Glocke",
	powder_snow: "Pulverschnee", ice: "Eis", packed_ice: "Packeis", blue_ice: "Blaues Eis", campfire: "Lagerfeuer", sea_lantern: "Seelaterne",
	glowstone: "Glowstone", shroomlight: "Pilzlicht", daylight_detector: "Tageslichtsensor", tripwire_hook: "Haken", lectern: "Lesepult", jukebox: "Plattenspieler",
};
export function blockLabel(id: string): string {
	return LABELS[id] ?? id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

const FIXED: Record<string, string> = {
	air: "#f2a33a", chest: "#a8792f", trapped_chest: "#a8792f", hopper: "#4f5056", comparator: "#b9b2a8", repeater: "#b9b2a8",
	redstone_wire: "#b0140e", redstone_wall_torch: "#7a5a32", redstone_torch: "#7a5a32", water: "#3f6fd8", lava: "#d65a12",
};
/** Farbe für die Darstellung ohne Texturen. */
export function blockColor(id: string): string {
	if (FIXED[id]) return FIXED[id];
	if (COLORS[id]) return COLORS[id];
	let h = 0;
	for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
	const v = 120 + (h % 60);
	return `rgb(${v},${v},${v + 8})`;
}

/** Kurzzeichen für den Ebenenplan: aus den Anfangsbuchstaben, eindeutig je Plan (siehe shortCodes). */
export function shortCodes(ids: string[]): Map<string, string> {
	const out = new Map<string, string>();
	const used = new Set<string>();
	const pref: Record<string, string> = { air: "·", redstone_wire: "R", hopper: "T", chest: "K", comparator: "C", repeater: "V", observer: "B", piston: "P", sticky_piston: "P", water: "W", glass: "G" };
	for (const id of ids) {
		const cands = [pref[id], ...id.split("_").filter(Boolean).map((w) => w[0].toUpperCase()).join("").slice(0, 2), id[0].toUpperCase() + id[1], id.slice(0, 2).toUpperCase()].filter(Boolean) as string[];
		let code = cands.find((c) => !used.has(c));
		for (let n = 2; !code; n++) if (!used.has(id[0].toUpperCase() + n)) code = id[0].toUpperCase() + n;
		used.add(code);
		out.set(id, code);
	}
	return out;
}

/** Ausgaberichtung für Pfeile (Komparator/Verstärker: facing zeigt zum Eingang). */
export function outputDir(b: { id: string; props: Record<string, string> }): string | null {
	const f = b.props.facing;
	if (!f) return null;
	if (b.id === "comparator" || b.id === "repeater" || b.id === "observer") return OPP[f] ?? null;
	return f;
}
export const OPP: Record<string, string> = { north: "south", south: "north", east: "west", west: "east", up: "down", down: "up" };
