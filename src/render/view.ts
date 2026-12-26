import { blockColor, blockLabel, MC_VERSION, outputDir, parseBlock, shortCodes, stateText } from "../blocks";
import { materialCounts, Module, parsePlan, Plan, PlacedBlock } from "../plan";
import { PickTarget, shapeOf, TexturePage } from "./geometry";
import { DesignScene, SceneState } from "./scene";
import { Atlas, faceCandidates, tintFor } from "./textures";

export type Tab = "3d" | "ebenen" | "schritte" | "material" | "text";

export interface ViewDeps {
	/** Atlas oder ein Versprechen darauf; null = eigene Farben */
	atlas: Promise<Atlas | null> | Atlas | null;
	dark: boolean;
	/** Höhe der 3D-Fläche in Pixeln */
	height?: number;
	/** Anzeige der Quelle in der Fußzeile, z. B. „plan.toon“ */
	source?: string;
	/** Nur in der Dateiansicht: Text bearbeiten. `set` läuft bei jeder Eingabe, neu gezeichnet wird nach einer kurzen Pause */
	text?: { get(): string; set(v: string): void };
}

interface State extends SceneState {
	mod: string;
	tab: Tab;
	layer: number | "alle" | null;
}

const ARROW: Record<string, string> = { north: "↑", south: "↓", east: "→", west: "←", down: "•", up: "∘" };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const BIG_LAYERS = 2500;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (html !== undefined) e.innerHTML = html;
	return e;
}

/** Komplette Ansicht eines Plans: Kopf, Reiter, Bedienleiste, 3D/Ebenen/Schritte/Material. */
export class DesignView {
	private root: HTMLElement;
	private scene: DesignScene | null = null;
	private page: TexturePage;
	private atlasReady = false;
	private atlasVersion = MC_VERSION;
	/** Kachelzahl aus `ansicht:` oder von Hand: gilt dann auch für andere Module */
	private ownTiles: boolean;
	private state: State;
	private io: IntersectionObserver | null = null;
	private sleepTimer = 0;
	private typeTimer = 0;
	private visible = false;
	private thumbs = new Map<string, string | null>();
	private dead = false;
	private parts!: {
		title: HTMLElement; sub: HTMLElement; badges: HTMLElement; problems: HTMLElement; tabs: HTMLElement; ctrl: HTMLElement;
		mod: HTMLSelectElement; tiles: HTMLElement; tilesVal: HTMLElement; phase: HTMLInputElement; phaseVal: HTMLElement; phaseBox: HTMLElement;
		cut: HTMLInputElement; cutVal: HTMLElement; cutBox: HTMLElement; air: HTMLInputElement; stepBox: HTMLElement;
		p3d: HTMLElement; pLayers: HTMLElement; pSteps: HTMLElement; pMat: HTMLElement; pText: HTMLElement; tip: HTMLElement; compass: HTMLElement; foot: HTMLElement;
	};

	constructor(host: HTMLElement, private plan: Plan, private deps: ViewDeps) {
		const v = plan.view;
		const first = plan.modules.find((m) => m.id === v.modul) ?? plan.modules[0];
		this.state = {
			mod: first?.id ?? "", tab: v.tab ?? "3d", tiles: v.kacheln ?? first?.tiles ?? 1, phase: v.phase ?? null, cut: v.schnitt ?? null,
			air: true, step: null, layer: null,
		};
		this.ownTiles = v.kacheln !== undefined;
		this.page = new TexturePage(null);
		this.root = el("div", `mcd ${deps.dark ? "mcd-dark" : ""}`);
		host.appendChild(this.root);
		this.build();
		this.renderAll(false);
		const a = deps.atlas;
		if (a && "then" in a) a.then((atlas) => this.useAtlas(atlas)).catch(() => undefined);
		else this.useAtlas(a as Atlas | null);
	}

	private useAtlas(atlas: Atlas | null) {
		if (this.dead || !atlas) return;
		this.page = new TexturePage(atlas);
		this.atlasReady = true;
		this.atlasVersion = atlas.version ?? MC_VERSION;
		this.thumbs.clear();
		if (this.scene) { this.scene.setPage(this.page); this.rebuild(true); }
		this.renderFoot();
		if (this.state.tab === "ebenen") this.renderLayers();
		if (this.state.tab === "schritte") this.renderSteps();
		if (this.state.tab === "material") this.renderMaterial();
	}

	/** Neuer Planinhalt (Datei geändert): Auswahl bleibt, soweit möglich. */
	update(plan: Plan) {
		this.plan = plan;
		if (!plan.modules.some((m) => m.id === this.state.mod)) this.state.mod = plan.modules[0]?.id ?? "";
		this.fillModules();
		this.renderAll(true);
	}

	dispose() {
		this.dead = true;
		this.io?.disconnect();
		window.clearTimeout(this.sleepTimer);
		window.clearTimeout(this.typeTimer);
		this.scene?.dispose();
		this.root.remove();
	}

	/** Text im Reiter „Text“ von außen ersetzen (Datei extern geändert). */
	setText(v: string) {
		const ta = this.parts.pText.querySelector("textarea");
		if (!ta || ta.value === v) return;
		const { value: old, selectionStart, selectionEnd } = ta;
		ta.value = v;
		if (document.activeElement !== ta) return;
		// Wer gerade schreibt, schreibt an derselben Stelle weiter, auch wenn davor etwas dazukam
		const shift = v.startsWith(old.slice(0, selectionStart)) ? 0 : v.length - old.length;
		ta.setSelectionRange(selectionStart + shift, selectionEnd + shift);
	}

	/** PNG der 3D-Ansicht (Daten-URL) oder null. */
	snapshot(): string | null { return this.scene?.snapshot() ?? null; }

	get module(): Module | undefined { return this.plan.modules.find((m) => m.id === this.state.mod) ?? this.plan.modules[0]; }

	// ---------- Aufbau ----------

	private build() {
		const r = this.root;
		const head = r.appendChild(el("div", "mcd-head"));
		const ht = head.appendChild(el("div"));
		const title = ht.appendChild(el("div", "mcd-title"));
		const sub = ht.appendChild(el("div", "mcd-sub"));
		const badges = head.appendChild(el("div", "mcd-badges"));
		const problems = r.appendChild(el("div", "mcd-problems"));
		const tabs = r.appendChild(el("div", "mcd-tabs"));
		const names: [Tab, string][] = [["3d", "3D"], ["ebenen", "Ebenen"], ["schritte", "Schritte"], ["material", "Material"]];
		if (this.deps.text) names.push(["text", "Text"]);
		for (const [t, label] of names) {
			const b = tabs.appendChild(el("button", "", esc(label)));
			b.dataset.tab = t;
			b.onclick = () => { this.state.tab = t; this.renderAll(true); };
		}
		const ctrl = r.appendChild(el("div", "mcd-ctrl"));
		const lm = ctrl.appendChild(el("label", "", "Modul "));
		const mod = lm.appendChild(el("select"));
		mod.onchange = () => { this.state.mod = mod.value; this.state.phase = null; this.state.cut = null; this.state.step = null; this.state.layer = null; if (!this.ownTiles) this.state.tiles = this.module?.tiles ?? 1; this.renderAll(false); };
		const tiles = ctrl.appendChild(el("label", "", "Kacheln "));
		const st = tiles.appendChild(el("span", "mcd-stepper"));
		const minus = st.appendChild(el("button", "", "−"));
		const tilesVal = st.appendChild(el("b"));
		const plus = st.appendChild(el("button", "", "+"));
		const setTiles = (n: number) => { this.ownTiles = true; this.state.tiles = Math.max(1, Math.min(32, n)); this.renderAll(true); };
		minus.onclick = () => setTiles(this.state.tiles - 1);
		plus.onclick = () => setTiles(this.state.tiles + 1);
		const phaseBox = ctrl.appendChild(el("label", "mcd-range", "Bauphase "));
		const phase = phaseBox.appendChild(el("input"));
		phase.type = "range"; phase.step = "1";
		const phaseVal = phaseBox.appendChild(el("b"));
		phase.oninput = () => {
			const m = this.module; if (!m) return;
			const i = Number(phase.value);
			this.state.phase = i >= m.phases.length - 1 ? null : m.phases[i];
			this.renderAll(true);
		};
		const cutBox = ctrl.appendChild(el("label", "mcd-range", "Schnitt "));
		const cut = cutBox.appendChild(el("input"));
		cut.type = "range"; cut.step = "1";
		const cutVal = cutBox.appendChild(el("b"));
		cut.oninput = () => {
			const m = this.module; if (!m) return;
			const [, y1] = yRange(m);
			const v = Number(cut.value);
			this.state.cut = v >= y1 ? null : v;
			this.renderAll(true);
		};
		const la = ctrl.appendChild(el("label", "mcd-chk"));
		const air = la.appendChild(el("input"));
		air.type = "checkbox"; air.checked = true;
		la.appendChild(document.createTextNode(" Luft"));
		air.onchange = () => { this.state.air = air.checked; this.renderAll(true); };
		const stepBox = ctrl.appendChild(el("span", "mcd-stepmark"));

		const body = r.appendChild(el("div", "mcd-body"));
		const p3d = body.appendChild(el("div", "mcd-pane mcd-3d"));
		p3d.style.height = `${this.deps.height ?? 430}px`;
		const tip = p3d.appendChild(el("div", "mcd-tip"));
		p3d.appendChild(el("div", "mcd-hint", "Ziehen dreht · Rad/Pinch zoomt · rechte Taste/zwei Finger verschiebt · Doppelklick: Ausgangsansicht"));
		const compass = p3d.appendChild(el("div", "mcd-compass", "<span>N</span>"));
		const pLayers = body.appendChild(el("div", "mcd-pane mcd-layers-pane"));
		const pSteps = body.appendChild(el("div", "mcd-pane mcd-steps-pane"));
		const pMat = body.appendChild(el("div", "mcd-pane mcd-mat-pane"));
		const pText = body.appendChild(el("div", "mcd-pane mcd-text-pane"));
		const foot = r.appendChild(el("div", "mcd-foot"));
		this.parts = { title, sub, badges, problems, tabs, ctrl, mod, tiles, tilesVal, phase, phaseVal, phaseBox, cut, cutVal, cutBox, air, stepBox, p3d, pLayers, pSteps, pMat, pText, tip, compass, foot };
		this.fillModules();

		if (this.deps.text) {
			const ta = pText.appendChild(el("textarea", "mcd-textarea"));
			ta.spellcheck = false;
			ta.value = this.deps.text.get();
			ta.oninput = () => {
				this.deps.text!.set(ta.value);
				window.clearTimeout(this.typeTimer);
				this.typeTimer = window.setTimeout(() => this.update(parsePlan(ta.value)), 500);
			};
		}

		if (typeof IntersectionObserver !== "undefined") {
			this.io = new IntersectionObserver((entries) => {
				this.visible = entries.some((e) => e.isIntersecting);
				this.syncGL();
			}, { rootMargin: "200px" });
			this.io.observe(p3d);
		} else this.visible = true;
	}

	private fillModules() {
		const sel = this.parts.mod;
		sel.innerHTML = "";
		for (const m of this.plan.modules) {
			const o = sel.appendChild(el("option"));
			o.value = m.id;
			o.textContent = m.id + (m.baseId ? ` (= ${m.baseId} + Änderungen)` : "");
		}
		sel.value = this.state.mod;
		(sel.parentElement as HTMLElement).style.display = this.plan.modules.length > 1 ? "" : "none";
	}

	/** WebGL nur, solange die 3D-Fläche sichtbar ist (Kontext-Grenze des Browsers). */
	private syncGL() {
		const want = this.visible && this.state.tab === "3d" && !!this.module;
		window.clearTimeout(this.sleepTimer);
		if (want) {
			if (!this.scene) {
				this.scene = new DesignScene(this.parts.p3d, this.page, this.deps.dark);
				this.scene.onHover = (t, x, y) => this.tooltip(t, x, y);
				this.scene.onDraw = (az) => { this.parts.compass.style.transform = `rotate(${az}rad)`; };
				this.rebuild(false);
			}
			this.scene.wake();
			this.scene.resize();
		} else if (this.scene?.awake) {
			this.sleepTimer = window.setTimeout(() => this.scene?.sleep(), this.visible ? 0 : 1500);
		}
	}

	private rebuild(keepCam: boolean) {
		const m = this.module;
		if (!m || !this.scene) return;
		this.scene.setModel(m, this.state, keepCam);
	}

	// ---------- Darstellung ----------

	/** Bauphase und Schnitt auf Werte bringen, die das Modul hat, damit Regler, Anzeige und Modell dasselbe sagen. */
	private fitState(m: Module) {
		const s = this.state;
		if (s.phase !== null && m.phases.length && !m.phases.includes(s.phase)) {
			const before = m.phases.filter((p) => p < s.phase!);
			s.phase = before.length === m.phases.length ? null : m.phases[Math.max(0, before.length - 1)];
		}
		if (s.cut !== null) {
			const [y0, y1] = yRange(m);
			s.cut = s.cut > y1 ? null : Math.max(y0, s.cut);
		}
	}

	private renderAll(keepCam: boolean) {
		const m = this.module;
		if (m) this.fitState(m);
		const P = this.parts;
		const plan = this.plan;
		P.title.textContent = plan.title || m?.id || "Minecraft-Design";
		P.sub.textContent = m ? [plan.title ? m.id : "", m.purpose].filter(Boolean).join(" · ") : "";
		const tiles = m && m.pitch > 0 ? this.state.tiles : 1;
		P.badges.innerHTML = m
			? [m.footprint && `Grundfläche ${esc(m.footprint)}`, m.pitch > 0 && `Raster ${m.pitch}`, tiles > 1 && `${tiles} Kacheln`, m.baseId && `basiert auf ${esc(m.baseId)}`]
				.filter(Boolean).map((t) => `<span>${t}</span>`).join("")
			: "";
		this.renderProblems();
		for (const b of Array.from(P.tabs.querySelectorAll("button"))) b.classList.toggle("on", b.dataset.tab === this.state.tab);
		for (const [t, pane] of [["3d", P.p3d], ["ebenen", P.pLayers], ["schritte", P.pSteps], ["material", P.pMat], ["text", P.pText]] as [Tab, HTMLElement][])
			pane.style.display = t === this.state.tab ? "" : "none";
		P.ctrl.style.display = m && this.state.tab !== "text" ? "" : "none";
		if (m) {
			P.tiles.style.display = m.pitch > 0 ? "" : "none";
			P.tilesVal.textContent = String(this.state.tiles);
			P.phaseBox.style.display = m.phases.length > 1 ? "" : "none";
			P.phase.min = "0"; P.phase.max = String(m.phases.length - 1);
			const pi = this.state.phase === null ? m.phases.length - 1 : Math.max(0, m.phases.indexOf(this.state.phase));
			P.phase.value = String(pi);
			P.phaseVal.textContent = this.state.phase === null ? "alle" : `bis ${this.state.phase}`;
			const [y0, y1] = yRange(m);
			P.cutBox.style.display = y1 > y0 ? "" : "none";
			P.cut.min = String(y0); P.cut.max = String(y1);
			P.cut.value = String(this.state.cut ?? y1);
			P.cutVal.textContent = this.state.cut === null ? "ganz" : `bis y ${this.state.cut}`;
			P.air.parentElement!.style.display = m.blocks.some((b) => b.id === "air") ? "" : "none";
			P.stepBox.innerHTML = "";
			if (this.state.step) {
				P.stepBox.append(`Schritt ${this.state.step} markiert `);
				const x = P.stepBox.appendChild(el("button", "mcd-link", "aufheben"));
				x.onclick = () => { this.state.step = null; this.renderAll(true); };
			}
		}
		this.renderFoot();
		if (!m) {
			P.p3d.style.display = "none";
			return;
		}
		if (this.state.tab === "ebenen") this.renderLayers();
		if (this.state.tab === "schritte") this.renderSteps();
		if (this.state.tab === "material") this.renderMaterial();
		if (this.scene) this.rebuild(keepCam);
		this.syncGL();
	}

	private renderProblems() {
		const pr = this.plan.problems;
		const box = this.parts.problems;
		box.innerHTML = "";
		box.style.display = pr.length ? "" : "none";
		if (!pr.length) return;
		const err = pr.filter((p) => p.level === "fehler").length;
		const d = box.appendChild(el("details"));
		if (err || !this.plan.modules.length) d.open = true;
		d.appendChild(el("summary", err ? "mcd-err" : "", [err && `${err} ${err === 1 ? "Fehler" : "Fehler"}`, pr.length - err && `${pr.length - err} ${pr.length - err === 1 ? "Hinweis" : "Hinweise"}`].filter(Boolean).join(" · ")));
		const ul = d.appendChild(el("ul"));
		for (const p of pr.slice(0, 200)) ul.appendChild(el("li", p.level === "fehler" ? "mcd-err" : "", `<b>${esc(p.where)}:</b> ${esc(p.message)}`));
		if (pr.length > 200) ul.appendChild(el("li", "", `… und ${pr.length - 200} weitere`));
	}

	private renderFoot() {
		const v = this.plan.meta.minecraft ?? this.plan.meta.version ?? MC_VERSION;
		this.parts.foot.innerHTML = [
			this.deps.source ? `Quelle: <code>${esc(this.deps.source)}</code>` : "",
			this.atlasReady ? `Texturen: Minecraft ${esc(this.atlasVersion)}` : "eigene Farben",
			esc(`Koordinaten lokal: x Osten, +z Süden, y oben`),
			v !== MC_VERSION ? `Plan für ${esc(v)}` : "",
		].filter(Boolean).join(" · ");
	}

	private tooltip(t: PickTarget | null, x: number, y: number) {
		const tip = this.parts.tip;
		if (!t) { tip.style.display = "none"; return; }
		const m = this.module;
		const multi = m && m.pitch > 0 && this.state.tiles > 1;
		let html = "";
		if (t.kind === "block" && t.block) {
			const b = t.block;
			html = `<b>${esc(b.name || blockLabel(b.id))}</b> <span class="mcd-mono">${esc(stateText(b))}</span><br><span class="mcd-mono">${b.x} ${b.y} ${b.z}</span>${multi ? ` · Kachel ${t.tile + 1}` : ""} · Schritt ${b.phase}.${b.seq}`;
			if (b.note) html += `<br>${esc(b.note)}`;
			if (b.slots) html += `<br><span class="mcd-dim">Inhalt:</span> ${esc(b.slots)}`;
		} else if (t.entity) {
			const e = t.entity;
			html = `<b>${esc(e.name || blockLabel(e.id))}</b> <span class="mcd-mono">${esc(e.id)}</span><br><span class="mcd-mono">${e.x} ${e.y} ${e.z}</span>${multi ? ` · Kachel ${t.tile + 1}` : ""} · Schritt ${e.phase}.${e.seq}`;
			if (e.note) html += `<br>${esc(e.note)}`;
		}
		tip.innerHTML = html;
		tip.style.display = "block";
		const w = this.parts.p3d.clientWidth;
		tip.style.left = `${Math.max(4, Math.min(x + 14, w - 270))}px`;
		tip.style.top = `${y + 14}px`;
	}

	/** Kleines Texturbild für Ebenenplan und Materialliste (nur mit Atlas). */
	private thumb(b: { id: string; props: Record<string, string> }): string | null {
		if (!this.atlasReady) return null;
		const key = b.id;
		if (this.thumbs.has(key)) return this.thumbs.get(key)!;
		let url: string | null = null;
		const shape = shapeOf(b.id);
		if (!["air", "wire", "fluid"].includes(shape)) {
			const cands = faceCandidates(b.id, {}, shape === "cube" || shape === "slab" || shape === "stairs" ? "top" : "north");
			const name = cands.find((c) => this.page.rects[c]);
			const r = name ? this.page.rects[name] : null;
			if (r && !tintFor(name!)) {
				const c = document.createElement("canvas");
				c.width = c.height = 16;
				c.getContext("2d")!.drawImage(this.page.canvas, r[0], r[1], r[2], r[2], 0, 0, 16, 16);
				url = c.toDataURL();
			}
		}
		this.thumbs.set(key, url);
		return url;
	}

	private cellStyle(b: { id: string; props: Record<string, string> }): string {
		const t = this.thumb(b);
		return `--c:${blockColor(b.id)}${t ? `;--t:url(${t})` : ""}`;
	}

	private renderLayers() {
		const m = this.module!;
		const pane = this.parts.pLayers;
		pane.innerHTML = "";
		const tiles = m.pitch > 0 ? this.state.tiles : 1;
		const bl: PlacedBlock[] = [];
		for (let t = 0; t < tiles; t++) for (const b of m.blocks) if (this.state.phase === null || b.phase <= this.state.phase) bl.push(t ? { ...b, x: b.x + t * m.pitch } : b);
		if (!bl.length) { pane.appendChild(el("div", "mcd-dim", "Keine Blöcke.")); return; }
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
		const at = new Map<string, PlacedBlock>();
		for (const b of bl) {
			x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x); z0 = Math.min(z0, b.z); z1 = Math.max(z1, b.z); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y);
			at.set(`${b.x},${b.y},${b.z}`, b);
		}
		const ids = [...new Set(bl.map((b) => b.id))].sort();
		const codes = shortCodes(ids);
		const cells = (x1 - x0 + 1) * (z1 - z0 + 1);
		const big = cells * (y1 - y0 + 1) > BIG_LAYERS;
		let pick = this.state.layer;
		if (pick === null) pick = big ? y0 : "alle";
		if (typeof pick === "number" && (pick < y0 || pick > y1)) pick = y0;

		const bar = pane.appendChild(el("div", "mcd-layerbar"));
		bar.append("Ebene ");
		const sel = bar.appendChild(el("select"));
		if (!big) sel.appendChild(Object.assign(el("option", "", "alle"), { value: "alle" }));
		for (let y = y1; y >= y0; y--) sel.appendChild(Object.assign(el("option", "", `y = ${y}`), { value: String(y) }));
		sel.value = String(pick);
		sel.onchange = () => { this.state.layer = sel.value === "alle" ? "alle" : Number(sel.value); this.renderLayers(); };
		if (big) bar.appendChild(el("span", "mcd-dim", ` · großes Design: eine Ebene je Ansicht (${x1 - x0 + 1} × ${z1 - z0 + 1})`));

		const wrap = pane.appendChild(el("div", "mcd-layers"));
		const ys = pick === "alle" ? Array.from({ length: y1 - y0 + 1 }, (_, i) => y1 - i) : [pick];
		for (const y of ys) {
			let html = `<div class="mcd-lh">Ebene y = ${y}</div><table><tr><td></td>`;
			for (let x = x0; x <= x1; x++) html += `<td class="mcd-ax">${x}</td>`;
			html += "</tr>";
			for (let z = z0; z <= z1; z++) {
				html += `<tr><td class="mcd-ax">${z}</td>`;
				for (let x = x0; x <= x1; x++) {
					const b = at.get(`${x},${y},${z}`);
					if (!b) { html += `<td class="mcd-c mcd-empty"></td>`; continue; }
					const dir = outputDir(b);
					const tipText = `${stateText(b)} · ${x} ${y} ${z} · Schritt ${b.phase}.${b.seq}${b.note ? ` · ${b.note}` : ""}${b.slots ? ` · Inhalt: ${b.slots}` : ""}`;
					html += `<td class="mcd-c ${b.id === "air" ? "mcd-air" : ""}" style="${this.cellStyle(b)}" title="${esc(tipText)}"><span>${esc(codes.get(b.id))}</span>${dir && ARROW[dir] ? `<i>${ARROW[dir]}</i>` : ""}</td>`;
				}
				html += "</tr>";
			}
			wrap.appendChild(el("div", "mcd-layer", html + "</table>"));
		}
		const legend = pane.appendChild(el("div", "mcd-legend"));
		legend.innerHTML = ids.map((id) => `<span><b style="${this.cellStyle({ id, props: {} })}" class="${id === "air" ? "mcd-air" : ""}">${esc(codes.get(id))}</b>${esc(blockLabel(id))}</span>`).join("")
			+ `<span><b class="mcd-key">→</b>Ausgaberichtung</span><span class="mcd-dim">Norden oben, x nach rechts</span>`;
	}

	private renderSteps() {
		const m = this.module!;
		const pane = this.parts.pSteps;
		pane.innerHTML = "";
		const t = pane.appendChild(el("table", "mcd-steps"));
		t.innerHTML = "<tr><th>Schritt</th><th>Op</th><th>Koordinaten</th><th>Block</th><th>Notiz</th></tr>";
		let last: number | null = null;
		for (const s of m.steps) {
			if (s.phase !== last) { t.appendChild(el("tr", "mcd-phase-row", `<td colspan="5">Phase ${s.phase}</td>`)); last = s.phase; }
			const key = `${s.phase}.${s.seq}`;
			const op = s.op.toLowerCase();
			const ref = op === "run" || op === "set-slot" ? null : parseBlock(s.block);
			const blk = op === "run" ? `<code>${esc(s.block || s.a)}</code>` : op === "set-slot" ? `<span class="mcd-dim">Inhalt:</span> ${esc(s.block)}` : ref ? `<span class="mcd-sw" style="${this.cellStyle(ref)}"></span>${esc(stateText(ref))}` : esc(s.block);
			const coords = op === "run" ? "" : `${esc(s.a)}${s.b && op === "fill" ? ` → ${esc(s.b)}` : ""}`;
			const later = this.state.phase !== null && s.phase > this.state.phase;
			const row = el("tr", `${later ? "mcd-later" : ""} ${this.state.step === key ? "mcd-on" : ""} ${op === "run" ? "" : "mcd-click"}`,
				`<td>${key}</td><td><span class="mcd-op mcd-op-${esc(op)}">${esc(s.op)}</span></td><td class="mcd-mono">${coords}</td><td class="mcd-mono">${blk}</td><td>${esc(s.note)}${s.name ? ` <span class="mcd-dim">(${esc(s.name)})</span>` : ""}</td>`);
			if (op !== "run") {
				row.title = "Im 3D-Modell markieren";
				row.onclick = () => { this.state.step = this.state.step === key ? null : key; this.state.tab = "3d"; this.renderAll(true); };
			}
			t.appendChild(row);
		}
	}

	private renderMaterial() {
		const m = this.module!;
		const tiles = m.pitch > 0 ? this.state.tiles : 1;
		const c = materialCounts(m, tiles);
		const pane = this.parts.pMat;
		let html = `<table class="mcd-mat"><tr><th></th><th>Block</th><th class="mcd-r">Anzahl</th><th class="mcd-r">Stacks</th></tr>`;
		for (const [id, n] of c.blocks) {
			const stacks = n >= 64 ? `${Math.floor(n / 64)} × 64${n % 64 ? ` + ${n % 64}` : ""}` : "";
			html += `<tr><td><b class="mcd-sw" style="${this.cellStyle({ id, props: {} })}"></b></td><td>${esc(blockLabel(id))} <span class="mcd-mono mcd-dim">${esc(id)}</span></td><td class="mcd-r">${n}</td><td class="mcd-r">${stacks}</td></tr>`;
		}
		html += "</table>";
		html += `<div class="mcd-dim mcd-small">für ${tiles} ${tiles === 1 ? "Kachel" : "Kacheln"} · Luft nicht gezählt</div>`;
		if (c.slots.length) {
			html += `<div class="mcd-sub2">Inhalte (set-slot, je Kachel)</div><table class="mcd-mat"><tr><th>Position</th><th>Inhalt</th></tr>`;
			for (const s of c.slots) html += `<tr><td class="mcd-mono">${esc(s.at)}</td><td>${esc(s.text)}</td></tr>`;
			html += "</table>";
		}
		const runs = m.steps.filter((s) => s.op.toLowerCase() === "run");
		if (runs.length) html += `<div class="mcd-dim mcd-small">${runs.length} Befehl${runs.length === 1 ? "" : "e"} (run) nur in der Schrittliste.</div>`;
		if (this.plan.materials.length) {
			html += `<div class="mcd-sub2">Materialrollen</div><table class="mcd-mat">`;
			for (const r of this.plan.materials) html += `<tr><td>${esc(r.role)}</td><td class="mcd-mono">${esc(r.block)}</td></tr>`;
			html += "</table>";
		}
		pane.innerHTML = html;
	}
}

function yRange(m: Module): [number, number] {
	let a = Infinity, b = -Infinity;
	for (const x of m.blocks) { a = Math.min(a, x.y); b = Math.max(b, x.y); }
	for (const e of m.entities) { a = Math.min(a, Math.floor(e.y)); b = Math.max(b, Math.floor(e.y)); }
	return Number.isFinite(a) ? [a, b] : [0, 0];
}
