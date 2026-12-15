import { BlockRef, checkBlock, isKnownEntity, parseBlock } from "./blocks";
import { readToon } from "./toon";

export type Op = "set" | "fill" | "set-slot" | "run" | "entity";
export const OPS: Op[] = ["set", "fill", "set-slot", "run", "entity"];

export interface Step {
	phase: number;
	seq: number;
	op: string;
	a: string;
	b: string;
	block: string;
	note: string;
	name: string;
	/** Herkunft: Tabelle und Zeile (1-basiert in der Tabelle) */
	table: string;
	row: number;
}

export interface PlacedBlock extends BlockRef {
	x: number;
	y: number;
	z: number;
	phase: number;
	seq: number;
	note: string;
	name: string;
	slots?: string;
}
export interface PlacedEntity {
	id: string;
	x: number;
	y: number;
	z: number;
	phase: number;
	seq: number;
	note: string;
	name: string;
}

export interface Module {
	id: string;
	purpose: string;
	footprint: string;
	pitch: number;
	tiles: number;
	baseId?: string;
	table: string;
	steps: Step[];
	blocks: PlacedBlock[];
	entities: PlacedEntity[];
	phases: number[];
	slots: { at: string; text: string }[];
}

export interface Problem {
	level: "fehler" | "hinweis";
	where: string;
	message: string;
}

export interface ViewOptions {
	modul?: string;
	kacheln?: number;
	tab?: "3d" | "ebenen" | "schritte" | "material";
	phase?: number;
	schnitt?: number;
}

export interface Plan {
	title: string;
	meta: Record<string, string>;
	materials: { role: string; block: string }[];
	modules: Module[];
	view: ViewOptions;
	file?: string;
	problems: Problem[];
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const num = (v: unknown, d = 0) => {
	const n = Number(v);
	return Number.isFinite(n) ? n : d;
};
const MAX_FILL = 200_000;

function parseXYZ(s: string, float = false): [number, number, number] | null {
	const p = str(s).trim().split(/[\s,]+/).filter(Boolean).map(Number);
	return p.length === 3 && p.every(float ? Number.isFinite : Number.isInteger) ? [p[0], p[1], p[2]] : null;
}

/** Liest einen Plan aus TOON-Text (Inhalt eines Blocks oder einer .toon-Datei). */
export function parsePlan(source: string): Plan {
	const res = readToon(source);
	const empty: Plan = { title: "", meta: {}, materials: [], modules: [], view: {}, problems: [] };
	if (!res.data) {
		empty.problems.push({ level: "fehler", where: res.error?.line ? `Zeile ${res.error.line}` : "TOON", message: res.error?.message ?? "nicht lesbar" });
		return empty;
	}
	const plan = planFromData(res.data);
	if (res.warning) plan.problems.unshift(toonWarning(res.warning));
	return plan;
}

const toonWarning = (w: { line?: number; message: string }): Problem => ({ level: "hinweis", where: w.line ? `Zeile ${w.line}` : "TOON", message: w.message });

export function planFromData(d: Record<string, unknown>): Plan {
	const problems: Problem[] = [];
	const plan: Plan = { title: "", meta: {}, materials: [], modules: [], view: {}, problems };
	const known = new Set(["plan", "modules", "materials", "ansicht", "datei", "view"]);

	const head = d.plan;
	if (head && typeof head === "object" && !Array.isArray(head)) {
		for (const [k, v] of Object.entries(head)) plan.meta[k] = str(v);
		plan.title = plan.meta.project ?? plan.meta.title ?? "";
	}
	if (d.datei !== undefined) plan.file = str(d.datei);
	plan.view = parseView(d.ansicht ?? d.view, problems);
	if (Array.isArray(d.materials)) for (const m of d.materials as Record<string, unknown>[]) plan.materials.push({ role: str(m.role ?? m.rolle), block: str(m.block) });

	// Schritttabellen: Listen, deren Zeilen ein Feld `op` haben
	const tables: Record<string, Record<string, unknown>[]> = {};
	for (const [k, val] of Object.entries(d)) {
		if (known.has(k)) continue;
		if (Array.isArray(val) && val.length && typeof val[0] === "object" && val[0] && "op" in (val[0] as object)) tables[k] = val as Record<string, unknown>[];
	}
	const toSteps = (name: string, rows: Record<string, unknown>[]): Step[] =>
		rows.map((r, i) => ({
			phase: num(r.phase, 1), seq: num(r.seq, i + 1), op: str(r.op).trim(), a: str(r.a), b: str(r.b), block: str(r.block),
			note: str(r.note ?? r.notiz), name: str(r.name), table: name, row: i + 1,
		}));

	const declared = Array.isArray(d.modules) ? (d.modules as Record<string, unknown>[]) : [];
	const norm = (s: string) => s.replace(/-/g, "_");
	const used = new Set<string>();
	const mods: Module[] = [];
	const newModule = (id: string, m: Record<string, unknown>, table: string): Module => ({
		id, purpose: str(m.purpose ?? m.zweck), footprint: str(m.footprint_xyz ?? m.footprint), pitch: num(m.pitch_x ?? m.pitch, 0),
		tiles: Math.max(1, num(m.kacheln, 1)), baseId: m.base ? str(m.base) : undefined, table, steps: [], blocks: [], entities: [], phases: [], slots: [],
	});
	for (const m of declared) {
		const id = str(m.id).trim();
		if (!id) { problems.push({ level: "fehler", where: "modules", message: "Modul ohne id" }); continue; }
		let key = Object.keys(tables).find((k) => k === `${norm(id)}_steps` || k === `${norm(id)}_delta` || k === norm(id));
		if (!key) {
			// ähnlich benannte Tabelle (z. B. nonstack_steps für nonstack-filter), nur wenn eindeutig
			const stem = (k: string) => k.replace(/_(steps|delta)$/, "");
			const near = Object.keys(tables).filter((k) => !used.has(k) && !declared.some((o) => Object.keys(tables).some((t) => t === `${norm(str(o.id))}_steps` || t === `${norm(str(o.id))}_delta`) && (k === `${norm(str(o.id))}_steps` || k === `${norm(str(o.id))}_delta`))
				&& (norm(id).startsWith(`${stem(k)}_`) || stem(k).startsWith(`${norm(id)}_`)));
			if (near.length === 1) {
				key = near[0];
				problems.push({ level: "hinweis", where: `Modul ${id}`, message: `Tabelle ${key} zugeordnet; eindeutiger wäre ${norm(id)}_steps` });
			}
		}
		const mod = newModule(id, m, key ?? "");
		if (key) { used.add(key); mod.steps = toSteps(key, tables[key]); }
		else problems.push({ level: "hinweis", where: `Modul ${id}`, message: `keine Schritttabelle ${norm(id)}_steps gefunden` });
		mods.push(mod);
	}
	for (const [k, rows] of Object.entries(tables)) {
		if (used.has(k)) continue;
		const id = k.replace(/_(steps|delta)$/, "").replace(/_/g, "-");
		const mod = newModule(id, {}, k);
		mod.steps = toSteps(k, rows);
		mods.push(mod);
	}
	if (!mods.length) problems.push({ level: "fehler", where: "Plan", message: "keine Schritttabelle gefunden (erwartet z. B. modul_steps[n]{phase,seq,op,a,b,block,note}:)" });

	// Delta-Module auf ihr Basismodul legen
	for (const m of mods) {
		if (!m.table.endsWith("_delta")) continue;
		let base = m.baseId ? mods.find((o) => o.id === m.baseId) : undefined;
		if (m.baseId && !base) problems.push({ level: "fehler", where: `Modul ${m.id}`, message: `Basismodul „${m.baseId}“ gibt es nicht` });
		if (!m.baseId) {
			base = mods.find((o) => o !== m && !o.table.endsWith("_delta") && new RegExp(`(^|[^a-z0-9-])${o.id.replace(/[-]/g, "\\-")}([^a-z0-9-]|$)`).test(m.purpose));
			if (base) problems.push({ level: "hinweis", where: `Modul ${m.id}`, message: `Basismodul „${base.id}“ aus purpose erkannt; besser base: ${base.id} angeben` });
			else problems.push({ level: "hinweis", where: `Modul ${m.id}`, message: "Delta ohne Basismodul (base fehlt), nur die geänderten Zeilen werden gezeigt" });
		}
		if (base) {
			m.baseId = base.id;
			const over = new Map(m.steps.map((s) => [`${s.phase}.${s.seq}`, s]));
			const merged = base.steps.map((s) => over.get(`${s.phase}.${s.seq}`) ?? s);
			for (const s of m.steps) if (!base.steps.some((b) => b.phase === s.phase && b.seq === s.seq)) merged.push(s);
			m.steps = merged;
			if (!m.pitch) m.pitch = base.pitch;
			if (!m.footprint) m.footprint = base.footprint;
		}
	}

	for (const m of mods) build(m, problems);
	plan.modules = mods;
	if (plan.view.modul && !mods.some((m) => m.id === plan.view.modul)) problems.push({ level: "hinweis", where: "ansicht.modul", message: `Modul „${plan.view.modul}“ gibt es nicht (${mods.map((m) => m.id).join(", ")})` });
	return plan;
}

/** Liest die Ansichtsoptionen (`ansicht:` bzw. `view:`). */
export function parseView(raw: unknown, problems: Problem[] = []): ViewOptions {
	const view: ViewOptions = {};
	const v = raw as Record<string, unknown> | undefined;
	if (!v || typeof v !== "object") return view;
	for (const k of Object.keys(v)) if (!["modul", "kacheln", "tab", "phase", "schnitt"].includes(k)) problems.push({ level: "hinweis", where: "ansicht", message: `unbekannte Option „${k}“ (möglich: modul, kacheln, tab, phase, schnitt)` });
	if (v.modul !== undefined) view.modul = str(v.modul);
	if (v.kacheln !== undefined) view.kacheln = Math.max(1, Math.min(32, num(v.kacheln, 1)));
	if (v.tab !== undefined) {
		const t = str(v.tab).toLowerCase();
		if (["3d", "ebenen", "schritte", "material"].includes(t)) view.tab = t as ViewOptions["tab"];
		else problems.push({ level: "hinweis", where: "ansicht.tab", message: `„${t}“ gibt es nicht (3d, ebenen, schritte, material)` });
	}
	if (v.phase !== undefined) view.phase = num(v.phase);
	if (v.schnitt !== undefined) view.schnitt = num(v.schnitt);
	return view;
}

/** Inhalt eines mc-design-Blocks: entweder ein ganzer Plan oder ein Verweis `datei:` plus Ansichtsoptionen. */
export interface BlockSource {
	file?: string;
	view: ViewOptions;
	plan?: Plan;
	problems: Problem[];
}
export function parseBlockSource(source: string): BlockSource {
	const res = readToon(source);
	if (!res.data) {
		const plan = parsePlan(source);
		return { view: {}, plan, problems: plan.problems };
	}
	if (res.data.datei !== undefined) {
		const problems: Problem[] = [];
		if (res.warning) problems.push(toonWarning(res.warning));
		const view = parseView(res.data.ansicht ?? res.data.view, problems);
		return { file: fileTarget(str(res.data.datei)), view, problems };
	}
	const plan = planFromData(res.data);
	if (res.warning) plan.problems.unshift(toonWarning(res.warning));
	return { view: plan.view, plan, problems: plan.problems };
}

function build(m: Module, problems: Problem[]) {
	const where = (s: Step) => `${s.table} Zeile ${s.row} (${s.phase}.${s.seq})`;
	const steps = [...m.steps].sort((a, b) => a.phase - b.phase || a.seq - b.seq);
	m.steps = steps;
	const blocks = new Map<string, PlacedBlock>();
	const slots = new Map<string, string>();
	const checked = new Set<string>();
	for (const s of steps) {
		const op = s.op.toLowerCase();
		if (!OPS.includes(op as Op)) { problems.push({ level: "hinweis", where: where(s), message: `unbekannte Operation „${s.op}“ (set, fill, set-slot, run, entity); nur in der Schrittliste` }); continue; }
		if (op === "run") continue;
		const a = parseXYZ(s.a, op === "entity");
		if (!a) { problems.push({ level: "fehler", where: where(s), message: `Koordinate a „${s.a}“ ist nicht „x y z“` }); continue; }
		if (op === "set-slot") { slots.set(a.join(","), `${s.block}${s.note ? ` · ${s.note}` : ""}`); continue; }
		if (op === "entity") {
			const ref = parseBlock(s.block);
			if (!ref) { problems.push({ level: "fehler", where: where(s), message: `Objekt „${s.block}“ nicht lesbar` }); continue; }
			if (ref.ns === "minecraft" && !isKnownEntity(ref.id)) problems.push({ level: "hinweis", where: where(s), message: `unbekanntes Objekt „${ref.id}“` });
			m.entities.push({ id: ref.id, x: a[0], y: a[1], z: a[2], phase: s.phase, seq: s.seq, note: s.note, name: s.name });
			continue;
		}
		const ref = parseBlock(s.block);
		if (!ref) { problems.push({ level: "fehler", where: where(s), message: `Block „${s.block}“ nicht lesbar` }); continue; }
		if (!checked.has(ref.raw)) {
			checked.add(ref.raw);
			for (const msg of checkBlock(ref)) problems.push({ level: "hinweis", where: where(s), message: msg });
		}
		let b = a;
		if (op === "fill") {
			const bb = parseXYZ(s.b);
			if (!bb) { problems.push({ level: "fehler", where: where(s), message: `Koordinate b „${s.b}“ ist nicht „x y z“` }); continue; }
			b = bb;
			const vol = (Math.abs(b[0] - a[0]) + 1) * (Math.abs(b[1] - a[1]) + 1) * (Math.abs(b[2] - a[2]) + 1);
			if (vol > MAX_FILL) { problems.push({ level: "fehler", where: where(s), message: `fill mit ${vol} Blöcken ist zu groß (höchstens ${MAX_FILL})` }); continue; }
		}
		for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++)
			for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++)
				for (let z = Math.min(a[2], b[2]); z <= Math.max(a[2], b[2]); z++)
					blocks.set(`${x},${y},${z}`, { ...ref, x, y, z, phase: s.phase, seq: s.seq, note: s.note, name: s.name });
	}
	for (const [k, text] of slots) {
		const b = blocks.get(k);
		if (b) b.slots = text;
		m.slots.push({ at: k.replace(/,/g, " "), text });
	}
	m.blocks = [...blocks.values()];
	m.phases = [...new Set(steps.map((s) => s.phase))].sort((x, y) => x - y);
}

/** Wiki-Link oder Pfad aus `datei:` */
export function fileTarget(s: string): string {
	const m = s.trim().match(/^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/);
	return (m ? m[1] : s).trim();
}

export interface Counts {
	blocks: [string, number][];
	slots: { at: string; text: string }[];
}
export function materialCounts(m: Module, tiles: number): Counts {
	const c = new Map<string, number>();
	for (const b of m.blocks) if (b.id !== "air" && b.id !== "cave_air" && b.id !== "void_air") c.set(b.id, (c.get(b.id) ?? 0) + tiles);
	for (const e of m.entities) c.set(e.id, (c.get(e.id) ?? 0) + tiles);
	return { blocks: [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), slots: m.slots };
}
