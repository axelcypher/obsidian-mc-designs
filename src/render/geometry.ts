import * as THREE from "three";
import { blockColor, OPP } from "../blocks";
import type { PlacedBlock, PlacedEntity } from "../plan";
import { Atlas, FaceName, faceCandidates, tintFor, unwaxed } from "./textures";

type RGB = [number, number, number];
export interface PickTarget {
	kind: "block" | "entity";
	block?: PlacedBlock;
	entity?: PlacedEntity;
	tile: number;
}
type Layer = "opaque" | "trans" | "air";
interface Buf { pos: number[]; nor: number[]; uv: number[]; col: number[]; owner: number[] }
const newBuf = (): Buf => ({ pos: [], nor: [], uv: [], col: [], owner: [] });

/** Textur-Leinwand: Atlas (falls geladen) plus ein 16er-Rauschfeld für Blöcke ohne Textur. */
export class TexturePage {
	canvas: HTMLCanvasElement;
	rects: Record<string, [number, number, number, number]>;
	W: number;
	H: number;
	hasAtlas: boolean;
	texture: THREE.CanvasTexture;
	constructor(atlas: Atlas | null) {
		const w = atlas ? Math.max(atlas.width, 16) : 16;
		const h = atlas ? atlas.height + 16 : 16;
		const c = document.createElement("canvas");
		c.width = w; c.height = h;
		const g = c.getContext("2d")!;
		if (atlas) g.drawImage(atlas.image, 0, 0);
		const ny = atlas ? atlas.height : 0;
		let seed = 11;
		const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
		for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
			const v = 212 + Math.floor(rnd() * 43);
			g.fillStyle = `rgb(${v},${v},${v})`;
			g.fillRect(x, ny + y, 1, 1);
		}
		this.canvas = c; this.W = w; this.H = h; this.hasAtlas = !!atlas;
		this.rects = { ...(atlas?.rects ?? {}), __noise: [0, ny, 16, 16] };
		this.texture = new THREE.CanvasTexture(c);
		this.texture.magFilter = THREE.NearestFilter;
		this.texture.minFilter = THREE.NearestFilter;
		this.texture.generateMipmaps = false;
		this.texture.colorSpace = THREE.SRGBColorSpace;
	}
	find(cands: string[]): [number, number, number, number] | null {
		if (!this.hasAtlas) return null;
		for (const c of cands) { const r = this.rects[c]; if (r) return r; }
		return null;
	}
}

const FACE_SHADE: Record<FaceName, number> = { top: 1, bottom: 0.55, north: 0.82, south: 0.82, east: 0.68, west: 0.68 };
const FACES: { f: FaceName; n: RGB }[] = [
	{ f: "top", n: [0, 1, 0] }, { f: "bottom", n: [0, -1, 0] }, { f: "north", n: [0, 0, -1] },
	{ f: "south", n: [0, 0, 1] }, { f: "east", n: [1, 0, 0] }, { f: "west", n: [-1, 0, 0] },
];
function hex(c: string): RGB {
	const m = c.match(/^#([0-9a-f]{6})$/i);
	if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
	const r = c.match(/rgb\((\d+),(\d+),(\d+)\)/);
	return r ? [Number(r[1]), Number(r[2]), Number(r[3])] : [160, 160, 160];
}

export interface FaceSpec {
	/** Texturkandidaten; ohne Atlas oder ohne Treffer gilt color */
	tex?: string[];
	color: string;
	/** Textur nicht tönen (z. B. bunte Texturen) */
	raw?: boolean;
	/** Unterseite deckungsgleich mit der Oberseite (flache Blöcke mit durchsichtiger Textur) */
	asTop?: boolean;
}
type FaceMap = Partial<Record<FaceName, FaceSpec | null>>;

export class MeshBuilder {
	bufs: Record<Layer, Buf> = { opaque: newBuf(), trans: newBuf(), air: newBuf() };
	owners: PickTarget[] = [];
	edges: number[] = [];
	labels: { pos: THREE.Vector3; text: string }[] = [];
	private v = new THREE.Vector3();
	constructor(public page: TexturePage) {}

	owner(t: PickTarget): number { this.owners.push(t); return this.owners.length - 1; }

	/** Quader in Pixeln (0–16) im Block, m = Blocktransformation (Pixel → Welt). */
	box(m: THREE.Matrix4, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, faces: FaceMap, owner: number, layer: Layer = "opaque", skip?: Set<FaceName>) {
		const nm = new THREE.Matrix3().getNormalMatrix(m);
		for (const { f, n } of FACES) {
			const spec = faces[f];
			if (!spec || skip?.has(f)) continue;
			const c = corners(f, x0, y0, z0, x1, y1, z1);
			const rect = spec.tex ? this.page.find(spec.tex) : null;
			const r = rect ?? (this.page.rects.__noise as [number, number, number, number]);
			const size = r[2];
			let col: RGB;
			if (rect) {
				const tint = spec.raw ? null : tintFor(spec.tex!.find((t) => this.page.rects[t]) ?? "");
				col = tint ?? [255, 255, 255];
			} else col = hex(spec.color);
			const shade = FACE_SHADE[worldFace(n, nm)];
			const cc: RGB = [(col[0] / 255) * shade, (col[1] / 255) * shade, (col[2] / 255) * shade];
			const nrm = new THREE.Vector3(...n).applyMatrix3(nm).normalize();
			const pts = c.map(([x, y, z]) => this.v.set(x, y, z).applyMatrix4(m).clone());
			const uvs = c.map(([x, y, z]) => {
				const [px, py] = faceUV(spec.asTop ? "top" : f, x, y, z);
				const u = (r[0] + (Math.max(0, Math.min(16, px)) / 16) * size) / this.page.W;
				const vv = 1 - (r[1] + (Math.max(0, Math.min(16, py)) / 16) * size) / this.page.H;
				return [u, vv];
			});
			// Reihenfolge so, dass die Fläche nach außen zeigt
			const e1 = pts[1].clone().sub(pts[0]), e2 = pts[2].clone().sub(pts[0]);
			const order = e1.cross(e2).dot(nrm) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
			const b = this.bufs[layer];
			for (const i of order) {
				b.pos.push(pts[i].x, pts[i].y, pts[i].z);
				b.nor.push(nrm.x, nrm.y, nrm.z);
				b.uv.push(uvs[i][0], uvs[i][1]);
				b.col.push(cc[0], cc[1], cc[2]);
			}
			b.owner.push(owner, owner);
		}
	}

	/** Kreuz aus zwei Flächen (Pflanzen). */
	cross(m: THREE.Matrix4, spec: FaceSpec, owner: number, h = 16) {
		const rect = spec.tex ? this.page.find(spec.tex) : null;
		const r = rect ?? (this.page.rects.__noise as [number, number, number, number]);
		const tint = rect ? tintFor(spec.tex!.find((t) => this.page.rects[t]) ?? "") : null;
		const col = rect ? tint ?? [255, 255, 255] : hex(spec.color);
		const cc: RGB = [col[0] / 255 * 0.9, col[1] / 255 * 0.9, col[2] / 255 * 0.9];
		const quads = [[[1.5, 1.5], [14.5, 14.5]], [[1.5, 14.5], [14.5, 1.5]]];
		const b = this.bufs.opaque;
		for (const [[ax, az], [bx, bz]] of quads) {
			const p = [[ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az]].map(([x, y, z]) => this.v.set(x, y, z).applyMatrix4(m).clone());
			const uv = [[0, 16], [16, 16], [16, 16 - h], [0, 16 - h]].map(([px, py]) => [(r[0] + px / 16 * r[2]) / this.page.W, 1 - (r[1] + py / 16 * r[2]) / this.page.H]);
			for (const order of [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]]) {
				for (const i of order) { b.pos.push(p[i].x, p[i].y, p[i].z); b.nor.push(0, 1, 0); b.uv.push(uv[i][0], uv[i][1]); b.col.push(...cc); }
				b.owner.push(owner, owner);
			}
		}
	}

	edgeBox(x: number, y: number, z: number, pad = 0.01) {
		const a = [x - pad, y - pad, z - pad], b = [x + 1 + pad, y + 1 + pad, z + 1 + pad];
		const P = (i: number, j: number, k: number) => [i ? b[0] : a[0], j ? b[1] : a[1], k ? b[2] : a[2]];
		const lines = [[0, 0, 0, 1, 0, 0], [0, 0, 0, 0, 1, 0], [0, 0, 0, 0, 0, 1], [1, 1, 1, 0, 1, 1], [1, 1, 1, 1, 0, 1], [1, 1, 1, 1, 1, 0], [1, 0, 0, 1, 1, 0], [1, 0, 0, 1, 0, 1], [0, 1, 0, 1, 1, 0], [0, 1, 0, 0, 1, 1], [0, 0, 1, 1, 0, 1], [0, 0, 1, 0, 1, 1]];
		for (const l of lines) this.edges.push(...P(l[0], l[1], l[2]), ...P(l[3], l[4], l[5]));
	}

	geometry(layer: Layer): THREE.BufferGeometry | null {
		const b = this.bufs[layer];
		if (!b.pos.length) return null;
		const g = new THREE.BufferGeometry();
		g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
		g.setAttribute("normal", new THREE.Float32BufferAttribute(b.nor, 3));
		g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
		g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
		g.computeBoundingSphere();
		return g;
	}
}

function worldFace(n: RGB, nm: THREE.Matrix3): FaceName {
	const v = new THREE.Vector3(...n).applyMatrix3(nm);
	const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z);
	if (ay >= ax && ay >= az) return v.y > 0 ? "top" : "bottom";
	if (ax >= az) return v.x > 0 ? "east" : "west";
	return v.z > 0 ? "south" : "north";
}
function corners(f: FaceName, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): RGB[] {
	switch (f) {
		case "top": return [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]];
		case "bottom": return [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]];
		case "north": return [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]];
		case "south": return [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
		case "east": return [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]];
		case "west": return [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]];
	}
}
function faceUV(f: FaceName, x: number, y: number, z: number): [number, number] {
	switch (f) {
		case "top": return [x, z];
		case "bottom": return [x, 16 - z];
		case "north": return [16 - x, 16 - y];
		case "south": return [x, 16 - y];
		case "east": return [16 - z, 16 - y];
		case "west": return [z, 16 - y];
	}
}

// ---------- Formen ----------

const YAW: Record<string, number> = { north: 0, west: Math.PI / 2, south: Math.PI, east: -Math.PI / 2 };
/** Pixel → Welt, mit Drehung um die Blockmitte (Modell zeigt nach Norden). */
export function blockMatrix(x: number, y: number, z: number, facing?: string, extra?: THREE.Matrix4): THREE.Matrix4 {
	const m = new THREE.Matrix4().makeTranslation(x + 0.5, y, z + 0.5);
	if (facing && YAW[facing] !== undefined) m.multiply(new THREE.Matrix4().makeRotationY(YAW[facing]));
	m.multiply(new THREE.Matrix4().makeTranslation(-0.5, 0, -0.5));
	if (extra) m.multiply(extra);
	m.multiply(new THREE.Matrix4().makeScale(1 / 16, 1 / 16, 1 / 16));
	return m;
}

const CROSS = /(sapling|_tulip|^dandelion$|^poppy$|^blue_orchid$|^allium$|^azure_bluet$|^oxeye_daisy$|^cornflower$|^lily_of_the_valley$|^wither_rose$|^torchflower$|^short_grass$|^tall_grass$|^fern$|^large_fern$|^dead_bush$|^sugar_cane$|_mushroom$|^wheat$|^carrots$|^potatoes$|^beetroots$|^sweet_berry_bush$|^kelp(_plant)?$|^seagrass$|^tall_seagrass$|^cobweb$|_roots$|^nether_sprouts$|^bamboo_sapling$|^pink_petals$|^cave_vines(_plant)?$|^weeping_vines(_plant)?$|^twisting_vines(_plant)?$|^hanging_roots$|^short_dry_grass$|^tall_dry_grass$|^bush$|^firefly_bush$|^leaf_litter$|^wildflowers$|^cactus_flower$)/;
export const TRANSLUCENT = /^(water|ice|frosted_ice|slime_block|honey_block|.*stained_glass(_pane)?|tinted_glass|bubble_column)$/;
const CUTOUT = /(^glass$|^glass_pane$|_leaves$|^iron_bars$|^spawner$|^trial_spawner$|^vault$|^scaffolding$|^copper_grate$|_copper_grate$)/;

export type Shape =
	| "cube" | "slab" | "stairs" | "fence" | "wall" | "pane" | "carpet" | "plate" | "door" | "trapdoor" | "button" | "lever"
	| "torch" | "wall_torch" | "rail" | "wire" | "diode" | "hopper" | "chest" | "cross" | "fluid" | "sign" | "wall_sign" | "post" | "bed" | "snow" | "air" | "lantern";

export function shapeOf(id: string): Shape {
	if (id === "air" || id === "cave_air" || id === "void_air") return "air";
	if (id === "water" || id === "lava" || id === "bubble_column") return "fluid";
	if (id.endsWith("_slab")) return "slab";
	if (id.endsWith("_stairs")) return "stairs";
	if (id.endsWith("_fence") || id.endsWith("_fence_gate")) return "fence";
	if (id.endsWith("_wall") && !id.endsWith("_wall_sign") && !id.endsWith("_wall_torch") && !id.endsWith("_wall_banner") && !id.endsWith("_wall_head") && !id.endsWith("_wall_skull") && !id.endsWith("_wall_fan")) return "wall";
	if (id.endsWith("_pane") || id === "iron_bars" || id.endsWith("_bars")) return "pane";
	if (id.endsWith("_carpet") || id === "moss_carpet" || id === "pale_moss_carpet") return "carpet";
	if (id.endsWith("_pressure_plate")) return "plate";
	if (id.endsWith("_trapdoor")) return "trapdoor";
	if (id.endsWith("_door")) return "door";
	if (id.endsWith("_button")) return "button";
	if (id === "lever") return "lever";
	if (id.endsWith("wall_torch")) return "wall_torch";
	if (id.endsWith("torch")) return "torch";
	if (id.endsWith("rail")) return "rail";
	if (id === "redstone_wire" || id === "tripwire") return "wire";
	if (id === "repeater" || id === "comparator") return "diode";
	if (id === "hopper") return "hopper";
	if (id === "chest" || id === "trapped_chest" || id === "ender_chest" || id.endsWith("copper_chest")) return "chest";
	if (id.endsWith("_wall_sign") || id.endsWith("_wall_hanging_sign")) return "wall_sign";
	if (id.endsWith("_sign")) return "sign";
	if (id.endsWith("_bed")) return "bed";
	if (id === "snow") return "snow";
	if (id === "lantern" || id === "soul_lantern" || id.endsWith("copper_lantern")) return "lantern";
	if (id === "end_rod" || id === "lightning_rod" || id.endsWith("lightning_rod") || id === "chain" || id.endsWith("_chain")) return "post";
	if (CROSS.test(id)) return "cross";
	return "cube";
}
export const isFullOpaque = (id: string) => shapeOf(id) === "cube" && !TRANSLUCENT.test(id) && !CUTOUT.test(id);
export const isTranslucent = (id: string) => TRANSLUCENT.test(id);

const faceAll = (spec: FaceSpec): FaceMap => ({ top: spec, bottom: spec, north: spec, south: spec, east: spec, west: spec });

/** Texturkarte eines Würfels je Weltseite. */
function cubeFaces(b: PlacedBlock): FaceMap {
	const color = blockColor(b.id);
	const out: FaceMap = {};
	for (const f of ["top", "bottom", "north", "south", "east", "west"] as FaceName[]) out[f] = { tex: faceCandidates(b.id, b.props, f), color };
	return out;
}
const mat = (id: string, color?: string): FaceSpec => ({ tex: faceCandidates(id, {}, "north"), color: color ?? blockColor(id) });

/** Zeichnet einen Block. full: Satz der Positionen voller Würfel (für verdeckte Seiten). */
export function emitBlock(mb: MeshBuilder, b: PlacedBlock, wx: number, owner: number, solid: (x: number, y: number, z: number) => string | null) {
	const { y, z } = b;
	const p = b.props;
	const shape = shapeOf(b.id);
	const color = blockColor(b.id);
	switch (shape) {
		case "air": return;
		case "cube": {
			const layer: Layer = isTranslucent(b.id) ? "trans" : "opaque";
			const skip = new Set<FaceName>();
			const neigh: [FaceName, number, number, number][] = [["top", 0, 1, 0], ["bottom", 0, -1, 0], ["north", 0, 0, -1], ["south", 0, 0, 1], ["east", 1, 0, 0], ["west", -1, 0, 0]];
			for (const [f, dx, dy, dz] of neigh) {
				const n = solid(wx + dx, y + dy, z + dz);
				if (n && (isFullOpaque(n) || n === b.id)) skip.add(f);
			}
			mb.box(blockMatrix(wx, y, z), 0, 0, 0, 16, 16, 16, cubeFaces(b), owner, layer, skip);
			return;
		}
		case "fluid": {
			const spec: FaceSpec = { tex: [b.id === "lava" ? "lava_still" : "water_still"], color };
			const skip = new Set<FaceName>();
			for (const [f, dx, dy, dz] of [["top", 0, 1, 0], ["bottom", 0, -1, 0], ["north", 0, 0, -1], ["south", 0, 0, 1], ["east", 1, 0, 0], ["west", -1, 0, 0]] as [FaceName, number, number, number][]) {
				const n = solid(wx + dx, y + dy, z + dz);
				if (n && (n === b.id || isFullOpaque(n))) skip.add(f);
			}
			const top = solid(wx, y + 1, z) === b.id ? 16 : 14;
			mb.box(blockMatrix(wx, y, z), 0, 0, 0, 16, top, 16, faceAll(spec), owner, b.id === "lava" ? "opaque" : "trans", skip);
			return;
		}
		case "slab": {
			const f = cubeFaces({ ...b, id: b.id === "smooth_stone_slab" ? "smooth_stone_slab" : b.id });
			const t = p.type ?? "bottom";
			const [y0, y1] = t === "top" ? [8, 16] : t === "double" ? [0, 16] : [0, 8];
			mb.box(blockMatrix(wx, y, z), 0, y0, 0, 16, y1, 16, f, owner);
			return;
		}
		case "stairs": {
			const f = faceAll(mat(b.id));
			const top = p.half === "top";
			mb.box(blockMatrix(wx, y, z), 0, top ? 8 : 0, 0, 16, top ? 16 : 8, 16, f, owner);
			// Stufe liegt auf der Seite, in die facing zeigt
			mb.box(blockMatrix(wx, y, z, p.facing), 0, top ? 0 : 8, 0, 16, top ? 8 : 16, 8, f, owner);
			return;
		}
		case "fence": case "wall": case "pane": {
			const f = faceAll(mat(b.id));
			const w = shape === "wall" ? 4 : shape === "fence" ? 2 : 1;
			if (b.id.endsWith("_fence_gate")) {
				const m = blockMatrix(wx, y, z, p.facing);
				mb.box(m, 0, 5, 7, 2, 16, 9, f, owner); mb.box(m, 14, 5, 7, 16, 16, 9, f, owner);
				if (p.open !== "true") { mb.box(m, 2, 6, 7, 14, 9, 9, f, owner); mb.box(m, 2, 12, 7, 14, 15, 9, f, owner); }
				return;
			}
			const h = shape === "wall" && p.up === "false" ? 14 : 16;
			if (shape !== "pane" || !["north", "south", "east", "west"].some((d) => p[d] === "true")) mb.box(blockMatrix(wx, y, z), 8 - w, 0, 8 - w, 8 + w, h, 8 + w, f, owner);
			for (const d of ["north", "south", "east", "west"]) {
				const v = p[d];
				if (!v || v === "false" || v === "none") continue;
				const m = blockMatrix(wx, y, z, d);
				if (shape === "fence") { mb.box(m, 7, 6, 0, 9, 9, 8, f, owner); mb.box(m, 7, 12, 0, 9, 15, 8, f, owner); }
				else if (shape === "wall") mb.box(m, 5, 0, 0, 11, v === "tall" ? 16 : 14, 8, f, owner);
				else mb.box(m, 7, 0, 0, 9, 16, 9, f, owner);
			}
			return;
		}
		case "carpet": mb.box(blockMatrix(wx, y, z), 0, 0, 0, 16, 1, 16, faceAll(mat(b.id)), owner); return;
		case "snow": mb.box(blockMatrix(wx, y, z), 0, 0, 0, 16, Math.max(1, Number(p.layers ?? 1)) * 2, 16, faceAll(mat(b.id)), owner); return;
		case "plate": mb.box(blockMatrix(wx, y, z), 1, 0, 1, 15, p.powered === "true" || Number(p.power ?? 0) > 0 ? 0.5 : 1, 15, faceAll(mat(b.id)), owner); return;
		case "bed": mb.box(blockMatrix(wx, y, z), 0, 3, 0, 16, 9, 16, faceAll({ tex: [b.id.replace(/_bed$/, "_wool")], color }), owner); return;
		case "door": {
			const f = faceAll({ tex: [`${unwaxed(b.id)}_${p.half === "upper" ? "top" : "bottom"}`, unwaxed(b.id)], color, raw: true });
			const open = p.open === "true";
			const dir = open ? (p.hinge === "right" ? { north: "west", west: "south", south: "east", east: "north" } : { north: "east", east: "south", south: "west", west: "north" })[p.facing ?? "north"] : p.facing;
			mb.box(blockMatrix(wx, y, z, OPP[dir ?? "north"]), 0, 0, 0, 16, 16, 3, f, owner);
			return;
		}
		case "trapdoor": {
			const f = faceAll({ tex: [unwaxed(b.id)], color, raw: true });
			if (p.open === "true") mb.box(blockMatrix(wx, y, z, OPP[p.facing ?? "north"]), 0, 0, 0, 16, 16, 3, f, owner);
			else mb.box(blockMatrix(wx, y, z), 0, p.half === "top" ? 13 : 0, 0, 16, p.half === "top" ? 16 : 3, 16, f, owner);
			return;
		}
		case "button": {
			const f = faceAll(mat(b.id));
			const face = p.face ?? "wall";
			if (face === "floor") mb.box(blockMatrix(wx, y, z, p.facing), 5, 0, 6, 11, 2, 10, f, owner);
			else if (face === "ceiling") mb.box(blockMatrix(wx, y, z, p.facing), 5, 14, 6, 11, 16, 10, f, owner);
			else mb.box(blockMatrix(wx, y, z, OPP[p.facing ?? "north"]), 5, 6, 0, 11, 10, 2, f, owner);
			return;
		}
		case "lever": {
			const base = faceAll({ tex: ["cobblestone"], color: "#8a8a8a" });
			const stick = faceAll({ tex: ["lever"], color: "#7a5a32" });
			const face = p.face ?? "floor";
			const on = p.powered === "true";
			if (face === "wall") {
				const m = blockMatrix(wx, y, z, OPP[p.facing ?? "north"]);
				mb.box(m, 5, 4, 0, 11, 12, 3, base, owner);
				const r = new THREE.Matrix4().makeTranslation(8 / 16, 8 / 16, 2 / 16).multiply(new THREE.Matrix4().makeRotationX(on ? 0.7 : -0.7)).multiply(new THREE.Matrix4().makeTranslation(-8 / 16, -8 / 16, -2 / 16));
				mb.box(blockMatrix(wx, y, z, OPP[p.facing ?? "north"], r), 7, 8, 2, 9, 9, 11, stick, owner);
			} else {
				const top = face === "ceiling";
				mb.box(blockMatrix(wx, y, z, p.facing), 5, top ? 13 : 0, 4, 11, top ? 16 : 3, 12, base, owner);
				const r = new THREE.Matrix4().makeTranslation(0.5, top ? 15 / 16 : 1 / 16, 0.5).multiply(new THREE.Matrix4().makeRotationX(on === top ? 0.7 : -0.7)).multiply(new THREE.Matrix4().makeTranslation(-0.5, top ? -15 / 16 : -1 / 16, -0.5));
				mb.box(blockMatrix(wx, y, z, p.facing, r), 7, top ? 6 : 1, 7, 9, top ? 15 : 11, 9, stick, owner);
			}
			return;
		}
		case "torch": case "wall_torch": {
			const lit = p.lit !== "false";
			const stick = faceAll({ color: "#7a5a32" });
			const red = b.id.startsWith("redstone");
			const head = faceAll({ color: red ? (lit ? "#ff3b2f" : "#6a1d18") : b.id.startsWith("soul") ? "#6fe1ff" : "#ffd25a" });
			if (shape === "torch") {
				mb.box(blockMatrix(wx, y, z), 7, 0, 7, 9, 8, 9, stick, owner);
				mb.box(blockMatrix(wx, y, z), 6.6, 8, 6.6, 9.4, 10.6, 9.4, head, owner);
			} else {
				// Modell zeigt nach Norden: Wand im Süden, Kopf neigt nach Norden
				const r = new THREE.Matrix4().makeTranslation(0.5, 3.5 / 16, 15 / 16).multiply(new THREE.Matrix4().makeRotationX(-0.4)).multiply(new THREE.Matrix4().makeTranslation(-0.5, -3.5 / 16, -15 / 16));
				mb.box(blockMatrix(wx, y, z, p.facing, r), 7, 3.5, 14, 9, 11.5, 16, stick, owner);
				mb.box(blockMatrix(wx, y, z, p.facing, r), 6.6, 11.5, 13.6, 9.4, 14.1, 16.4, head, owner);
			}
			return;
		}
		case "rail": {
			const shapeP = p.shape ?? "north_south";
			const powered = p.powered === "true";
			const tex = b.id === "rail" ? (/(south_east|south_west|north_east|north_west)/.test(shapeP) ? "rail_corner" : "rail") : `${b.id}${powered ? "_on" : ""}`;
			const spec: FaceSpec = { tex: [tex, b.id, "rail"], color: "#8b8b8b", raw: true };
			const yaw = shapeP.startsWith("east") ? "east" : shapeP === "south_west" ? "east" : shapeP === "north_west" ? "south" : shapeP === "north_east" ? "west" : "north";
			if (shapeP.startsWith("ascending")) {
				const dir = shapeP.replace("ascending_", "");
				// Unterkante gegenüber, von dort mit 45 Grad an die obere Kante in Richtung dir; √2 streckt auf die Schräge
				const r = new THREE.Matrix4().makeTranslation(0, 0, 1).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 4)).multiply(new THREE.Matrix4().makeScale(1, 1, Math.SQRT2)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -1));
				mb.box(blockMatrix(wx, y, z, dir, r), 0, 0, 0, 16, 1, 16, { top: spec, bottom: { ...spec, asTop: true } }, owner);
			} else mb.box(blockMatrix(wx, y, z, yaw), 0, 0, 0, 16, 1, 16, { top: spec, bottom: { ...spec, asTop: true } }, owner);
			return;
		}
		case "wire": {
			const pw = Number(p.power ?? 0);
			const c = b.id === "tripwire" ? "#d8d8d8" : pw > 0 ? "#ff2a1a" : "#a8140e";
			const dot: FaceSpec = { color: c };
			mb.box(blockMatrix(wx, y, z), 5, 0, 5, 11, 0.4, 11, { top: dot }, owner);
			for (const d of ["north", "south", "east", "west"]) {
				const v = p[d];
				if (v !== "side" && v !== "up") continue;
				const m = blockMatrix(wx, y, z, d);
				mb.box(m, 6.5, 0, 0, 9.5, 0.4, 6, { top: dot }, owner);
				if (v === "up") mb.box(m, 6.5, 0, 0.05, 9.5, 16, 0.45, { south: dot }, owner);
			}
			return;
		}
		case "diode": {
			const top: FaceSpec = { tex: [b.id === "comparator" ? (p.powered === "true" ? "comparator_on" : "comparator") : p.powered === "true" ? "repeater_on" : "repeater"], color, raw: true };
			const side: FaceSpec = { tex: ["smooth_stone"], color: "#b9b2a8" };
			// Modell mit Eingang im Norden (facing zeigt zum Eingang), Ausgang im Süden
			const m = blockMatrix(wx, y, z, p.facing);
			mb.box(m, 0, 0, 0, 16, 2, 16, { bottom: side, north: side, south: side, east: side, west: side }, owner);
			// Der obere Rand der Textur gehört an den Ausgang
			mb.box(blockMatrix(wx, y, z, OPP[p.facing ?? "north"]), 0, 0, 0, 16, 2, 16, { top }, owner);
			const torch = faceAll({ color: p.powered === "true" ? "#ff3b2f" : "#8a2a22" });
			if (b.id === "comparator") {
				mb.box(m, 3, 2, 2, 5, 7, 4, torch, owner); mb.box(m, 11, 2, 2, 13, 7, 4, torch, owner);
				mb.box(m, 7, 2, 11, 9, p.mode === "subtract" ? 6 : 4, 13, faceAll({ color: p.mode === "subtract" ? "#ff3b2f" : "#8a2a22" }), owner);
			} else {
				const d = Math.max(1, Math.min(4, Number(p.delay ?? 1)));
				// Feste Fackel am Ausgang, die zweite rückt mit der Verzögerung zum Eingang
				mb.box(m, 7, 2, 12, 9, 7, 14, torch, owner);
				mb.box(m, 7, 2, 10 - d * 2, 9, 7, 12 - d * 2, torch, owner);
			}
			// Pfeil in Ausgaberichtung
			const arrow = faceAll({ color: "#7a1010" });
			mb.box(m, 7, 2, 7, 9, 2.3, 13, arrow, owner);
			mb.box(m, 5, 2, 11, 11, 2.3, 12.5, arrow, owner);
			return;
		}
		case "hopper": {
			const out: FaceSpec = { tex: ["hopper_outside"], color };
			const top: FaceSpec = { tex: ["hopper_top"], color };
			const inner: FaceSpec = { tex: ["hopper_inside"], color: "#2c2c30" };
			const m = blockMatrix(wx, y, z);
			mb.box(m, 0, 10, 0, 16, 16, 16, { top, bottom: out, north: out, south: out, east: out, west: out }, owner);
			mb.box(m, 2, 15.95, 2, 14, 16.02, 14, { top: inner }, owner);
			mb.box(m, 4, 4, 4, 12, 10, 12, faceAll(out), owner);
			const f = p.facing ?? "down";
			if (f === "down") mb.box(m, 6, 0, 6, 10, 4, 10, faceAll(out), owner);
			else mb.box(blockMatrix(wx, y, z, f), 6, 4, 0, 10, 8, 4, faceAll(out), owner);
			return;
		}
		case "chest": {
			const f = p.facing ?? "north";
			const base = b.id === "ender_chest" ? "#2f4a4c" : b.id.includes("copper") ? "#c4704f" : "#a8792f";
			const lid = b.id === "ender_chest" ? "#24393a" : b.id.includes("copper") ? "#a45e43" : "#8d5f27";
			// Modell zeigt nach Norden (Vorderseite z = 0). Minecraft: Partner von type=left liegt facing im Uhrzeigersinn
			// (bei north: Osten = Modell-x+), von right gegen den Uhrzeigersinn (Westen = Modell-x−).
			// blockMatrix dreht das Modell nach facing; links und rechts drehen dabei richtig mit, keine weitere Spiegelung.
			let x0 = 1, x1 = 15;
			if (p.type === "left") x1 = 16;
			if (p.type === "right") x0 = 0;
			const mm = blockMatrix(wx, y, z, f);
			mb.box(mm, x0, 0, 1, x1, 10, 15, faceAll({ color: base }), owner);
			mb.box(mm, x0, 10, 1, x1, 14, 15, faceAll({ color: lid }), owner);
			mb.box(mm, x0, 9.6, 0.9, x1, 10.4, 15.1, faceAll({ color: "#4f3415" }), owner);
			// Riegel: einzeln mittig, bei Doppeltruhen je Hälfte ein Pixel an der Naht
			const [l0, l1] = p.type === "left" ? [15, 16] : p.type === "right" ? [0, 1] : [7, 9];
			mb.box(mm, l0, 7, 0.4, l1, 11, 1, faceAll({ color: "#d8d8d8" }), owner);
			if (b.id === "trapped_chest") mb.box(mm, 7.5, 12, 0.8, 8.5, 13, 1, faceAll({ color: "#c81e1e" }), owner);
			return;
		}
		case "sign": case "wall_sign": {
			const f = faceAll(mat(b.id.replace(/_(wall_)?(hanging_)?sign$/, "_planks")));
			if (shape === "wall_sign") mb.box(blockMatrix(wx, y, z, OPP[p.facing ?? "north"]), 0, 4.5, 0, 16, 12.5, 2, f, owner);
			else {
				const rot = Number(p.rotation ?? 0) * (Math.PI / 8);
				const r = new THREE.Matrix4().makeTranslation(0.5, 0, 0.5).multiply(new THREE.Matrix4().makeRotationY(-rot)).multiply(new THREE.Matrix4().makeTranslation(-0.5, 0, -0.5));
				const m = blockMatrix(wx, y, z, undefined, r);
				mb.box(m, 7.25, 0, 7.25, 8.75, 9.5, 8.75, f, owner);
				mb.box(m, 0, 9.5, 7, 16, 17.5, 9, f, owner);
			}
			return;
		}
		case "lantern": {
			const f = faceAll({ color: b.id.startsWith("soul") ? "#6fd0e0" : "#ffcf6a" });
			const h = p.hanging === "true";
			mb.box(blockMatrix(wx, y, z), 5, h ? 1 : 0, 5, 11, h ? 8 : 7, 11, f, owner);
			mb.box(blockMatrix(wx, y, z), 6, h ? 8 : 7, 6, 10, h ? 10 : 9, 10, faceAll({ color: "#3a3a3a" }), owner);
			return;
		}
		case "post": {
			const f = faceAll(mat(b.id));
			const dir = p.axis ?? (p.facing === "east" || p.facing === "west" ? "x" : p.facing === "north" || p.facing === "south" ? "z" : "y");
			const w = b.id.includes("chain") ? 1.5 : 2;
			if (dir === "x") mb.box(blockMatrix(wx, y, z), 0, 8 - w, 8 - w, 16, 8 + w, 8 + w, f, owner);
			else if (dir === "z") mb.box(blockMatrix(wx, y, z), 8 - w, 8 - w, 0, 8 + w, 8 + w, 16, f, owner);
			else mb.box(blockMatrix(wx, y, z), 8 - w, 0, 8 - w, 8 + w, 16, 8 + w, f, owner);
			return;
		}
		case "cross": {
			const age = p.age;
			const tex = [b.id, `${b.id}${age !== undefined ? `_stage${age}` : ""}`, `${b.id}_stage${age ?? 0}`, `${b.id}_stage_${age ?? 0}`, `${b.id}_top`, `${b.id}_bottom`, ...faceCandidates(b.id, {}, "north")];
			mb.cross(blockMatrix(wx, y, z), { tex, color }, owner);
			return;
		}
	}
}

/** Einfache Formen für Objekte (Loren, Rahmen, Rüstungsständer); Position: ganzzahlig = Blockmitte. */
export function emitEntity(mb: MeshBuilder, e: PlacedEntity, dx: number, owner: number) {
	const int = Number.isInteger(e.x) && Number.isInteger(e.z);
	const cx = e.x + dx + (int ? 0.5 : 0), cz = e.z + (int ? 0.5 : 0), cy = e.y;
	const m = new THREE.Matrix4().makeTranslation(cx - 0.5, cy, cz - 0.5).multiply(new THREE.Matrix4().makeScale(1 / 16, 1 / 16, 1 / 16));
	const iron = faceAll({ color: "#9b9ea3" });
	if (e.id.endsWith("minecart")) {
		mb.box(m, 2, 1, 1, 14, 2, 15, iron, owner);
		mb.box(m, 2, 2, 1, 3, 9, 15, iron, owner); mb.box(m, 13, 2, 1, 14, 9, 15, iron, owner);
		mb.box(m, 3, 2, 1, 13, 9, 2, iron, owner); mb.box(m, 3, 2, 14, 13, 9, 15, iron, owner);
		const load: Record<string, string> = { chest_minecart: "#a8792f", hopper_minecart: "#4f5056", furnace_minecart: "#7a7a7a", tnt_minecart: "#c8352a", command_block_minecart: "#c48b5f" };
		if (load[e.id]) mb.box(m, 3, 5, 2, 13, 15, 14, faceAll({ color: load[e.id] }), owner);
	} else if (e.id.endsWith("item_frame")) mb.box(m, 2, 2, 15, 14, 14, 16, faceAll({ color: e.id.startsWith("glow") ? "#e6c66a" : "#9a6b3a" }), owner);
	else if (e.id === "armor_stand") { mb.box(m, 2, 0, 2, 14, 1, 14, faceAll({ color: "#a9a9a9" }), owner); mb.box(m, 7, 1, 7, 9, 28, 9, faceAll({ color: "#9a6b3a" }), owner); }
	else mb.box(m, 4, 0, 4, 12, 8, 12, faceAll({ color: "#c24bc2" }), owner);
}
