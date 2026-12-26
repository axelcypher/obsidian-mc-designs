/** Texturquelle: Block-Atlas einer Minecraft-Version (zur Laufzeit geladen, nie im Repo). */
export interface Atlas {
	image: CanvasImageSource & { width: number; height: number };
	width: number;
	height: number;
	/** Minecraft-Version der Texturen */
	version?: string;
	/** Name ohne `block/` → [x, y, w, h] in Pixeln; animierte Texturen sind hoch, das erste Feld ist w × w. */
	rects: Record<string, [number, number, number, number]>;
}

export const ATLAS_BASE = "https://raw.githubusercontent.com/misode/mcmeta";
export const atlasUrls = (version: string) => ({
	png: `${ATLAS_BASE}/${version}-atlas/blocks/atlas.png`,
	json: `${ATLAS_BASE}/${version}-atlas/blocks/data.min.json`,
});

export function normalizeRects(raw: Record<string, number[]>): Atlas["rects"] {
	const out: Atlas["rects"] = {};
	for (const [k, v] of Object.entries(raw)) out[k.replace(/^(minecraft:)?block\//, "")] = [v[0], v[1], v[2], v[3]];
	return out;
}

/** Biom-Tönung grauer Texturen (Ebene). */
export const TINTS: Record<string, [number, number, number]> = {
	grass: [124, 189, 107], foliage: [72, 181, 24], water: [63, 118, 228], redstone: [210, 20, 10], spruce: [97, 153, 97], birch: [128, 167, 85],
};
export function tintFor(tex: string): [number, number, number] | null {
	if (tex === "grass_block_top" || /^(short_grass|tall_grass_(top|bottom)|fern|large_fern_(top|bottom)|vine|lily_pad|sugar_cane)$/.test(tex)) return TINTS.grass;
	if (/^(oak|jungle|acacia|dark_oak|mangrove)_leaves$/.test(tex)) return TINTS.foliage;
	if (tex === "spruce_leaves") return TINTS.spruce;
	if (tex === "birch_leaves") return TINTS.birch;
	if (/^water_(still|flow)$/.test(tex)) return TINTS.water;
	if (/^redstone_dust_/.test(tex)) return TINTS.redstone;
	return null;
}

const WOODS = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry", "pale_oak", "bamboo", "crimson", "warped"];

/** Texturen, die anders heißen als das Material. */
const OTHER_NAME = new Map(Object.entries({
	quartz: "quartz_block_side", smooth_quartz: "quartz_block_bottom", smooth_sandstone: "sandstone_top", smooth_red_sandstone: "red_sandstone_top",
	magma_block: "magma", petrified_oak: "oak_planks", moss_wool: "moss_block", light_weighted: "gold_block", heavy_weighted: "iron_block",
}));

/** Grundname des Materials, z. B. oak_stairs → oak_planks, stone_brick_wall → stone_bricks. */
export function baseTexture(id: string): string {
	let b = id
		.replace(/^(potted|infested)_/, "")
		.replace(/_(wall_hanging_sign|hanging_sign|wall_sign|sign|stairs|slab|wall|fence_gate|fence|pressure_plate|button|carpet|pane)$/, "");
	if (id.endsWith("_carpet")) b += "_wool";
	if (WOODS.includes(b)) b += "_planks";
	if (/brick$/.test(b) || /tile$/.test(b)) b += "s";
	if (b === "smooth_stone_slab") b = "smooth_stone";
	return OTHER_NAME.get(b) ?? b;
}

const SPECIAL: Record<string, { all?: string; top?: string; side?: string; bottom?: string; front?: string; back?: string }> = {
	water: { all: "water_still" }, lava: { all: "lava_still" }, grass_block: { top: "grass_block_top", side: "grass_block_side", bottom: "dirt" },
	dispenser: { side: "furnace_side", top: "furnace_top", bottom: "furnace_top", front: "dispenser_front" },
	dropper: { side: "furnace_side", top: "furnace_top", bottom: "furnace_top", front: "dropper_front" },
	observer: { side: "observer_side", top: "observer_top", bottom: "observer_top", front: "observer_front", back: "observer_back" },
	piston: { side: "piston_side", front: "piston_top", back: "piston_bottom", top: "piston_side", bottom: "piston_side" },
	sticky_piston: { side: "piston_side", front: "piston_top_sticky", back: "piston_bottom", top: "piston_side", bottom: "piston_side" },
	barrel: { side: "barrel_side", front: "barrel_top", back: "barrel_bottom" },
	furnace: { side: "furnace_side", top: "furnace_top", bottom: "furnace_top", front: "furnace_front" },
	smoker: { side: "smoker_side", top: "smoker_top", bottom: "smoker_bottom", front: "smoker_front" },
	blast_furnace: { side: "blast_furnace_side", top: "blast_furnace_top", bottom: "blast_furnace_top", front: "blast_furnace_front" },
	crafter: { side: "crafter_east", top: "crafter_top", bottom: "crafter_bottom", front: "crafter_north" },
	tnt: { side: "tnt_side", top: "tnt_top", bottom: "tnt_bottom" }, crafting_table: { side: "crafting_table_side", top: "crafting_table_top", bottom: "oak_planks", front: "crafting_table_front" },
	target: { side: "target_side", top: "target_top" }, jukebox: { side: "jukebox_side", top: "jukebox_top" }, note_block: { all: "note_block" },
	redstone_lamp: { all: "redstone_lamp" }, composter: { side: "composter_side", top: "composter_top", bottom: "composter_bottom" },
	cauldron: { side: "cauldron_side", top: "cauldron_top", bottom: "cauldron_bottom" }, hopper: { side: "hopper_outside", top: "hopper_top", bottom: "hopper_outside" },
	comparator: { top: "comparator", side: "smooth_stone", bottom: "smooth_stone" }, repeater: { top: "repeater", side: "smooth_stone", bottom: "smooth_stone" },
	bookshelf: { side: "bookshelf", top: "oak_planks", bottom: "oak_planks" }, chiseled_bookshelf: { side: "chiseled_bookshelf_side", top: "chiseled_bookshelf_top", front: "chiseled_bookshelf_empty" },
	snow_block: { all: "snow" }, snow: { all: "snow" }, slime_block: { all: "slime_block" }, honey_block: { side: "honey_block_side", top: "honey_block_top" },
	smooth_stone_slab: { side: "smooth_stone_slab_side", top: "smooth_stone", bottom: "smooth_stone" },
	quartz_slab: { top: "quartz_block_top", bottom: "quartz_block_top", side: "quartz_block_side" },
	cartography_table: { side: "cartography_table_side1", top: "cartography_table_top", bottom: "dark_oak_planks" },
	command_block: { side: "command_block_side", front: "command_block_front", back: "command_block_back" },
	chain_command_block: { side: "chain_command_block_side", front: "chain_command_block_front", back: "chain_command_block_back" },
	repeating_command_block: { side: "repeating_command_block_side", front: "repeating_command_block_front", back: "repeating_command_block_back" },
	dried_kelp_block: { side: "dried_kelp_side", top: "dried_kelp_top", bottom: "dried_kelp_bottom" }, grindstone: { side: "grindstone_side", top: "grindstone_round" },
	lectern: { side: "lectern_sides", top: "lectern_top", bottom: "oak_planks", front: "lectern_front" },
	respawn_anchor: { side: "respawn_anchor_side0", top: "respawn_anchor_top_off", bottom: "respawn_anchor_bottom" },
	vault: { side: "vault_side_off", top: "vault_top", bottom: "vault_bottom", front: "vault_front_off" },
	trial_spawner: { side: "trial_spawner_side_inactive", top: "trial_spawner_top_inactive", bottom: "trial_spawner_bottom" },
	sniffer_egg: { side: "sniffer_egg_not_cracked_north", top: "sniffer_egg_not_cracked_top", bottom: "sniffer_egg_not_cracked_bottom" },
	dried_ghast: { side: "dried_ghast_hydration_0_east", top: "dried_ghast_hydration_0_top", bottom: "dried_ghast_hydration_0_bottom", front: "dried_ghast_hydration_0_north" },
	calibrated_sculk_sensor: { side: "sculk_sensor_side", top: "calibrated_sculk_sensor_top", bottom: "sculk_sensor_bottom" },
	chipped_anvil: { side: "anvil", top: "chipped_anvil_top", bottom: "anvil" }, damaged_anvil: { side: "anvil", top: "damaged_anvil_top", bottom: "anvil" },
	water_cauldron: { side: "cauldron_side", top: "water_still", bottom: "cauldron_bottom" }, lava_cauldron: { side: "cauldron_side", top: "lava_still", bottom: "cauldron_bottom" },
	powder_snow_cauldron: { side: "cauldron_side", top: "powder_snow", bottom: "cauldron_bottom" }, test_block: { all: "test_block_start" },
	campfire: { all: "campfire_log" }, soul_campfire: { all: "campfire_log" }, decorated_pot: { all: "terracotta" }, bamboo_sapling: { all: "bamboo_stage0" },
	chest: { all: "oak_planks" }, trapped_chest: { all: "oak_planks" }, ender_chest: { all: "obsidian" },
};

export type FaceName = "top" | "bottom" | "north" | "south" | "east" | "west";

/** Gewachstes Kupfer sieht aus wie ungewachstes. */
export const unwaxed = (id: string) => id.replace(/^waxed_/, "");

/** Texturname je Seite eines Blocks (Kandidaten, der erste vorhandene gilt). */
export function faceCandidates(id: string, props: Record<string, string>, face: FaceName): string[] {
	id = unwaxed(id);
	const sp = SPECIAL[id];
	const facing = props.facing;
	const out: string[] = [];
	if (sp) {
		const fFace = facing === "up" ? "top" : facing === "down" ? "bottom" : facing;
		if (sp.front && fFace === face) out.push(sp.front);
		else if (sp.back && fFace && (OPPOSITE[facing] === face || (facing === "up" && face === "bottom") || (facing === "down" && face === "top"))) out.push(sp.back);
		else if (sp.front && (facing === "up" || facing === "down") && face !== "top" && face !== "bottom") out.push(sp.top ?? sp.side ?? "");
		if (face === "top" && sp.top) out.push(sp.top);
		if (face === "bottom" && sp.bottom) out.push(sp.bottom);
		if (sp.side && face !== "top" && face !== "bottom") out.push(sp.side);
		if (sp.all) out.push(sp.all);
		if (sp.side) out.push(sp.side);
	}
	const b = baseTexture(id);
	// Säulen (Stämme, Säulen, Heu …) liegen je nach axis
	const axis = props.axis;
	const endFace = axis === "x" ? face === "east" || face === "west" : axis === "z" ? face === "north" || face === "south" : face === "top" || face === "bottom";
	if (endFace) out.push(`${id}_top`, `${b}_top`, `${id}_end`, face === "bottom" ? `${id}_bottom` : `${id}_top`);
	else out.push(`${id}_side`, `${b}_side`);
	if (face === "bottom") out.push(`${id}_bottom`, `${b}_bottom`);
	out.push(id, b, `${b}_block`, b.replace(/_wood$/, "_log"), b.replace(/_hyphae$/, "_stem"), `${id}_0`, `${id}_stage0`, `${id}_stage_0`);
	if (/_(bed|banner)$/.test(id)) out.push(id.replace(/_(bed|wall_banner|banner)$/, "_wool"));
	if (/candle_cake$/.test(id)) out.push(face === "top" ? "cake_top" : "cake_side");
	if (/_wall_fan$/.test(id)) out.push(id.replace(/_wall_fan$/, "_fan"));
	return out.filter(Boolean);
}
export const OPPOSITE: Record<string, string> = { north: "south", south: "north", east: "west", west: "east", up: "down", down: "up" };

/** Baut den Atlas aus den geladenen Dateien (PNG-Bytes und data.min.json). */
export async function atlasFromBytes(png: ArrayBuffer, json: string, version?: string): Promise<Atlas> {
	const image = await createImageBitmap(new Blob([png], { type: "image/png" }));
	return { version, image, width: image.width, height: image.height, rects: normalizeRects(JSON.parse(json)) };
}
