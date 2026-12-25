import { test } from "node:test";
import assert from "node:assert/strict";
import { MeshBuilder, emitBlock } from "../build/test/geometry.mjs";
import { parseBlock } from "../build/test/core.mjs";
import { DesignView, McDesigns, openFile, parsePlan, plan, showBlock, start, textures } from "./plugin.mjs";
import { Element, scrollTo, settle } from "./stubs/page.mjs";
import { net, Setting } from "./stubs/obsidian.mjs";

const { atlasUrls, faceCandidates, normalizeRects, tintFor } = textures;

// ---------- Welche Textur gehört auf welche Seite? ----------

/** Erste Textur aus der Kandidatenliste, die es gibt. Vorhanden sind nur Namen aus dem Atlas von Minecraft 26.2. */
const ATLAS = new Set(`stone oak_planks spruce_planks stone_bricks grass_block_top grass_block_side dirt oak_log oak_log_top furnace_front furnace_side furnace_top
	barrel_top barrel_side barrel_bottom piston_top piston_side piston_bottom observer_front observer_back observer_side observer_top smooth_stone smooth_stone_slab_side
	white_wool white_stained_glass glass cobblestone nether_bricks hay_block_side hay_block_top dispenser_front copper_block cut_copper quartz_block_side quartz_block_bottom
	sandstone_top magma deepslate_tiles`.split(/\s+/));
const face = (state, side) => {
	const b = parseBlock(state);
	return faceCandidates(b.id, b.props, side).find((name) => ATLAS.has(name)) ?? null;
};

for (const [state, sides] of [
	["stone", { top: "stone", north: "stone" }],
	["grass_block", { top: "grass_block_top", east: "grass_block_side", bottom: "dirt" }],
	["oak_log[axis=y]", { top: "oak_log_top", bottom: "oak_log_top", north: "oak_log", east: "oak_log" }],
	["oak_log[axis=x]", { top: "oak_log", north: "oak_log", east: "oak_log_top", west: "oak_log_top" }],
	["hay_block[axis=z]", { top: "hay_block_side", north: "hay_block_top", south: "hay_block_top", east: "hay_block_side" }],
	["furnace[facing=west]", { west: "furnace_front", east: "furnace_side", north: "furnace_side", top: "furnace_top" }],
	["barrel[facing=up]", { top: "barrel_top", bottom: "barrel_bottom", north: "barrel_side" }],
	["barrel[facing=south]", { south: "barrel_top", north: "barrel_bottom", top: "barrel_side" }],
	["piston[facing=north]", { north: "piston_top", south: "piston_bottom", top: "piston_side", east: "piston_side" }],
	["piston[facing=down]", { bottom: "piston_top", top: "piston_bottom", east: "piston_side" }],
	["observer[facing=east]", { east: "observer_front", west: "observer_back", top: "observer_top", north: "observer_side" }],
]) {
	test(`Texturen je Seite: ${state}`, () => {
		assert.deepEqual(Object.fromEntries(Object.keys(sides).map((s) => [s, face(state, s)])), sides);
	});
}

test("Bauteile nehmen die Textur ihres Materials", () => {
	for (const [id, name] of [["oak_stairs", "oak_planks"], ["spruce_fence_gate", "spruce_planks"], ["oak_pressure_plate", "oak_planks"], ["stone_brick_wall", "stone_bricks"], ["deepslate_tile_slab", "deepslate_tiles"], ["cobblestone_wall", "cobblestone"], ["nether_brick_fence", "nether_bricks"],
		["white_carpet", "white_wool"], ["white_stained_glass_pane", "white_stained_glass"], ["glass_pane", "glass"], ["infested_stone_bricks", "stone_bricks"], ["cut_copper_stairs", "cut_copper"], ["stone_button", "stone"]]) assert.equal(face(id, "north"), name, id);
	assert.equal(face("smooth_stone_slab", "north"), "smooth_stone_slab_side");
	assert.equal(face("smooth_stone_slab", "top"), "smooth_stone");
});

test("Auch gewachstes Kupfer, Quarz, glatter Sandstein und Magmablöcke haben eine Textur", { todo: "BUG MD-28: rund 180 der 1196 Blöcke bleiben einfarbig, weil ihre Textur anders heißt als der Block" }, () => {
	assert.deepEqual(["waxed_copper_block", "waxed_cut_copper_stairs", "quartz_slab", "smooth_quartz_stairs", "smooth_sandstone", "magma_block"].filter((id) => !face(id, "north")), []);
});

test("Graue Texturen bekommen ihre Farbe, bunte bleiben", () => {
	assert.deepEqual(tintFor("grass_block_top"), [124, 189, 107]);
	for (const name of ["oak_leaves", "spruce_leaves", "birch_leaves", "water_still", "fern"]) assert.equal(tintFor(name)?.length, 3, name);
	for (const name of ["stone", "cherry_leaves", "grass_block_side", "lava_still"]) assert.equal(tintFor(name), null, name);
});

test("Atlasdatei: Namen ohne „block/“, Adressen der eingestellten Version", () => {
	assert.deepEqual(normalizeRects({ "block/stone": [16, 0, 16, 16], "minecraft:block/dirt": [32, 0, 16, 16, 9] }), { stone: [16, 0, 16, 16], dirt: [32, 0, 16, 16] });
	assert.deepEqual(atlasUrls("26.1"), { png: "https://raw.githubusercontent.com/misode/mcmeta/26.1-atlas/blocks/atlas.png", json: "https://raw.githubusercontent.com/misode/mcmeta/26.1-atlas/blocks/data.min.json" });
});

// ---------- Lage der Textur auf der Oberseite ----------

/** Himmelsrichtung, in die der obere Rand der Textur zeigt. */
function heading(state) {
	const page = { find: () => [0, 0, 16, 16], rects: { __noise: [0, 0, 16, 16] }, W: 16, H: 16, hasAtlas: true };
	const mb = new MeshBuilder(page);
	emitBlock(mb, { ...parseBlock(state), x: 0, y: 0, z: 0, phase: 1, seq: 1, note: "", name: "" }, 0, 0, () => null);
	const { pos, uv } = mb.bufs.opaque;
	const edge = (v) => {
		const pts = [0, 1, 2, 3, 4, 5].filter((i) => Math.abs(uv[i * 2 + 1] - v) < 1e-6).map((i) => [pos[i * 3], pos[i * 3 + 2]]);
		return [0, 1].map((k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2);
	};
	const [x, z] = edge(1).map((n, k) => n - edge(0)[k]);
	return Math.abs(x) > Math.abs(z) ? (x > 0 ? "east" : "west") : z > 0 ? "south" : "north";
}
test("Gerade Schienen und zwei der vier Kurven liegen wie im Spiel", () => {
	for (const [shape, dir] of [["north_south", "north"], ["east_west", "east"], ["south_east", "north"], ["north_west", "south"]]) assert.equal(heading(`rail[shape=${shape}]`), dir, shape);
});
test("Schienenkurven nach Südwesten und Nordosten liegen wie im Spiel", { todo: "BUG MD-11: beide sind um 180 Grad verdreht, das Gleis sieht dort unterbrochen aus" }, () => {
	for (const [shape, dir] of [["south_west", "east"], ["north_east", "west"]]) assert.equal(heading(`rail[shape=${shape}]`), dir, shape);
});
test("Verstärker und Komparator: die Pfeilspitze der Textur zeigt zum Ausgang", { todo: "BUG MD-9: die Textur ist um 180 Grad verdreht und zeigt zum Eingang" }, () => {
	for (const id of ["repeater", "comparator"]) for (const [facing, out] of [["north", "south"], ["east", "west"], ["south", "north"], ["west", "east"]]) assert.equal(heading(`${id}[facing=${facing}]`), out, `${id} ${facing}`);
});

// ---------- Atlas laden und merken ----------

const HAUS = plan("1,1,set,0 0 0,,stone", "1,2,set,1 0 0,,hopper");
const ON = { textures: true, version: "26.2", height: 430 };
const FOLDER = ".obsidian/plugins/axlc-mc-designs/atlas";
/** Stellt den Atlas einer Version ins Netz. */
function online(version = "26.2") {
	const u = atlasUrls(version);
	net.pages = { [u.png]: { arrayBuffer: new Uint8Array([1, 2]).buffer }, [u.json]: { text: '{"block/stone":[0,0,16,16]}' } };
	net.asked = [];
}
globalThis.createImageBitmap = async (blob) => {
	if (!blob.size) throw new Error("The source image could not be decoded.");
	return { width: 32, height: 16 };
};
const foot = (el) => el.querySelector(".mcd-foot").textContent;
const quiet = async (run) => {
	const { warn } = console;
	console.warn = () => {};
	try { return await run(); } finally { console.warn = warn; }
};

test("Der Atlas wird einmal geladen, im Plugin-Ordner gespeichert und danach von dort gelesen", async () => {
	online();
	const s = await start({ "haus.toon": HAUS }, ON);
	const [a, b] = await Promise.all([showBlock(s, HAUS), showBlock(s, "datei: [[haus.toon]]")]);
	await openFile(s, "haus.toon");
	await s.plugin.atlas();
	await settle();
	assert.match(foot(a.el), /Texturen: Minecraft/);
	assert.match(foot(b.el), /Texturen: Minecraft/);
	assert.deepEqual(net.asked, Object.values(atlasUrls("26.2")));
	const files = s.vault.adapter.files;
	assert.equal(files.get(`${FOLDER}/26.2/data.min.json`), '{"block/stone":[0,0,16,16]}');
	assert.equal(files.get(`${FOLDER}/26.2/atlas.png`).byteLength, 2);
	const next = new McDesigns(s.app, s.plugin.manifest, ON);
	await next.load();
	net.asked = [];
	assert.deepEqual((await next.atlas()).rects, { stone: [0, 0, 16, 16] });
	assert.deepEqual(net.asked, []);
});

test("Ein nur halb gespeicherter Atlas wird neu geladen", async () => {
	online();
	const s = await start({}, ON);
	s.vault.adapter.files.set(`${FOLDER}/26.2/atlas.png`, new Uint8Array([1, 2]).buffer);
	assert.ok(await s.plugin.atlas());
	assert.equal(net.asked.length, 2);
});

test("Abgeschaltete Texturen fragen nie im Netz nach", async () => {
	online();
	const s = await start({}, { textures: false });
	assert.match(foot((await showBlock(s, HAUS)).el), /eigene Farben/);
	assert.deepEqual(net.asked, []);
	assert.equal(s.vault.adapter.files.size, 0);
});

test("Ohne Netz, mit kaputtem Bild oder ohne Schreibrecht bleibt der Plan sichtbar", async () => {
	await quiet(async () => {
		net.pages = {};
		const offline = await start({}, ON);
		assert.match(foot((await showBlock(offline, HAUS)).el), /eigene Farben/);
		assert.equal(await offline.plugin.atlas(), null);
		assert.equal(offline.vault.adapter.files.size, 0);

		online();
		net.pages[atlasUrls("26.2").png] = { arrayBuffer: new ArrayBuffer(0) };
		const broken = await start({}, ON);
		assert.equal(await broken.plugin.atlas(), null);
		assert.equal(broken.vault.adapter.files.size, 0);

		online();
		const readonly = await start({}, ON);
		readonly.vault.adapter.writeBinary = async () => { throw new Error("EACCES"); };
		assert.equal((await readonly.plugin.atlas()).width, 32);
	});
});

test("Ist das Netz wieder da, holt die nächste Notiz die Texturen nach", { todo: "BUG MD-29: nach einem Fehlschlag bleibt es bis zum Neustart bei eigenen Farben" }, async () => {
	await quiet(async () => {
		net.pages = {};
		const s = await start({}, ON);
		await s.plugin.atlas();
		online();
		assert.ok(await s.plugin.atlas());
	});
});

test("Der fertige Atlas färbt Ebenen, Material und Schritte nach", async () => {
	let ready;
	const host = new Element("div");
	const view = new DesignView(host, parsePlan(`ansicht:\n  tab: ebenen\n${plan("1,1,set,0 0 0,,stone", "1,2,set,1 0 0,,hopper", "1,3,set,2 0 0,,oak_leaves")}`), { atlas: new Promise((done) => { ready = done; }), dark: false });
	const styles = (cls) => host.querySelectorAll(cls).map((e) => e.attrs.style ?? "");
	assert.ok(styles(".mcd-c").every((c) => !c.includes("--t:")));
	ready({ width: 32, height: 16, image: {}, rects: { stone: [0, 0, 16, 16], oak_leaves: [16, 0, 16, 16] } });
	await settle();
	// Trichter: keine Textur im Atlas; Laub: Textur ist grau, deshalb bleibt die eigene Farbe
	assert.deepEqual(styles(".mcd-c").map((c) => c.includes("--t:url(data:image/png")), [true, false, false]);
	assert.match(styles(".mcd-c")[1], /^--c:#4f5056$/);
	for (const name of ["Material", "Schritte"]) {
		host.querySelectorAll(".mcd-tabs button").find((b) => b.textContent === name).click();
		assert.ok(styles(".mcd-sw").some((c) => c.includes("--t:")), name);
	}
	view.dispose();
});

test("Kommt der Atlas erst nach dem Schließen, passiert nichts mehr", async () => {
	let ready;
	const host = new Element("div");
	const view = new DesignView(host, parsePlan(HAUS), { atlas: new Promise((done) => { ready = done; }), dark: false });
	scrollTo(host.querySelector(".mcd-3d"));
	view.dispose();
	ready({ width: 32, height: 16, image: {}, rects: {} });
	await settle();
	assert.equal(host.childNodes.length, 0);
	assert.equal(view.atlasReady, false);
});

// ---------- Einstellungen ----------

async function settings(saved) {
	const s = await start({}, saved);
	s.plugin.settingTab.display();
	return { ...s, row: (name) => Setting.rows[name] };
}

test("Ohne gespeicherte Einstellungen gelten Texturen an, Version 26.2 und 430 Pixel", async () => {
	const { plugin, row } = await settings(null);
	assert.deepEqual(plugin.settings, ON);
	assert.deepEqual([row("Minecraft-Texturen").value, row("Texturen-Version").value, row("Höhe der 3D-Ansicht").value], [true, "26.2", "430"]);
});

test("Der Schalter für die Texturen wirkt sofort und wird gespeichert", async () => {
	online();
	const { plugin, row } = await settings(null);
	await row("Minecraft-Texturen").change(false);
	assert.equal(plugin.saved.textures, false);
	assert.equal(await plugin.atlas(), null);
	assert.deepEqual(net.asked, []);
	await row("Minecraft-Texturen").change(true);
	assert.equal(plugin.saved.textures, true);
	assert.ok(await plugin.atlas());
});

test("Die Höhe gilt zwischen 200 und 1500 Pixeln und wird gespeichert", async () => {
	const { plugin, row } = await settings(null);
	for (const [text, height] of [["199", 430], ["abc", 430], ["1501", 430], ["200", 200], ["1500", 1500], ["600", 600]]) {
		await row("Höhe der 3D-Ansicht").change(text);
		assert.equal(plugin.settings.height, height, text);
	}
	assert.equal(plugin.saved.height, 600);
	assert.equal((await showBlock({ plugin }, HAUS)).el.querySelector(".mcd-3d").style.height, "600px");
});

test("Andere Texturen-Version: alter Atlas weg, neuer aus dem Netz; leer heißt wieder 26.2", async () => {
	online();
	const { plugin, row, vault } = await settings(ON);
	await plugin.atlas();
	await row("Texturen-Version").change(" 26.1 ");
	assert.equal(plugin.saved.version, "26.1");
	assert.equal(vault.adapter.files.size, 0);
	online("26.1");
	await plugin.atlas();
	assert.deepEqual([...vault.adapter.files.keys()].filter((f) => !f.endsWith("/.")), [`${FOLDER}/26.1/atlas.png`, `${FOLDER}/26.1/data.min.json`]);
	await row("Texturen-Version").change("");
	assert.equal(plugin.saved.version, "26.2");
});

test("„Neu laden“ löscht den gespeicherten Atlas, danach kommt er frisch aus dem Netz", async () => {
	online();
	const { plugin, row, vault } = await settings(ON);
	const own = [".obsidian/plugins/axlc-mc-designs/main.js", ".obsidian/plugins/axlc-mc-designs/data.json"];
	for (const f of own) vault.adapter.files.set(f, "");
	await plugin.atlas();
	net.asked = [];
	await row("Texturen neu laden").click();
	assert.deepEqual([[...vault.adapter.files.keys()], row("Texturen neu laden").text], [own, "Gelöscht"]);
	await plugin.atlas();
	assert.equal(net.asked.length, 2);
});

test("Die Fußzeile nennt die Version der geladenen Texturen", { todo: "BUG MD-30: dort steht immer 26.2, auch mit Texturen einer anderen Version" }, async () => {
	online("26.1");
	const s = await start({}, { ...ON, version: "26.1" });
	const { el } = await showBlock(s, HAUS);
	await s.plugin.atlas();
	await settle();
	assert.match(foot(el), /Texturen: Minecraft 26\.1/);
});
