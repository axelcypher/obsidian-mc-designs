/** Texturquelle: Block-Atlas einer Minecraft-Version (zur Laufzeit geladen, nie im Repo). */
export interface Atlas {
	image: CanvasImageSource & { width: number; height: number };
	width: number;
	height: number;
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

/** Grundname des Materials, z. B. oak_stairs → oak_planks, stone_brick_wall → stone_bricks. */
export function baseTexture(id: string): string {
	let b = id
		.replace(/^(potted|infested)_/, "")
		.replace(/_(wall_hanging_sign|hanging_sign|wall_sign|sign|stairs|slab|wall|fence_gate|fence|pressure_plate|button|carpet|pane)$/, "");
	if (id.endsWith("_carpet")) b += "_wool";
	if (WOODS.includes(b)) b += "_planks";
	if (/brick$/.test(b) || /tile$/.test(b)) b += "s";
	if (b === "smooth_stone_slab") b = "smooth_stone";
	return b;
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
	chest: { all: "oak_planks" }, trapped_chest: { all: "oak_planks" }, ender_chest: { all: "obsidian" },
};

export type FaceName = "top" | "bottom" | "north" | "south" | "east" | "west";

/** Texturname je Seite eines Blocks (Kandidaten, der erste vorhandene gilt). */
export function faceCandidates(id: string, props: Record<string, string>, face: FaceName): string[] {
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
	if (/_(bed)$/.test(id)) out.push(id.replace(/_bed$/, "_wool"));
	return out.filter(Boolean);
}
export const OPPOSITE: Record<string, string> = { north: "south", south: "north", east: "west", west: "east", up: "down", down: "up" };

/** Baut den Atlas aus den geladenen Dateien (PNG-Bytes und data.min.json). */
export async function atlasFromBytes(png: ArrayBuffer, json: string): Promise<Atlas> {
	const image = await createImageBitmap(new Blob([png], { type: "image/png" }));
	return { image, width: image.width, height: image.height, rects: normalizeRects(JSON.parse(json)) };
}
