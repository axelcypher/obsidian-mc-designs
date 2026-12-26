import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Module, parseXYZ, PlacedBlock } from "../plan";
import { emitBlock, emitEntity, MeshBuilder, PickTarget, TexturePage } from "./geometry";

export interface SceneState {
	tiles: number;
	/** höchste sichtbare Phase (null = alle) */
	phase: number | null;
	/** höchste sichtbare Ebene y (null = ganz) */
	cut: number | null;
	air: boolean;
	/** hervorgehobener Schritt phase.seq */
	step: string | null;
}

const AIR = 0xf2a33a;
const PHASE_EDGE = 0x3b82f6;
const STEP_EDGE = 0xe0457b;
const MAX_LABELS = 40;
/** Näher geht die Ausgangsansicht nicht heran, sonst füllt ein einzelner Block das Bild. */
const MIN_DIST = 4;

/**
 * 3D-Ansicht eines Moduls. Zeichnet nur bei Bedarf (Kamera bewegt, Modell geändert).
 * Der WebGL-Kontext lässt sich mit sleep() freigeben und mit wake() neu anlegen,
 * damit viele Blöcke in einer Notiz nicht die Kontext-Grenze des Browsers sprengen.
 */
export class DesignScene {
	readonly scene = new THREE.Scene();
	readonly camera = new THREE.PerspectiveCamera(35, 1, 0.05, 2000);
	private renderer: THREE.WebGLRenderer | null = null;
	private controls: OrbitControls | null = null;
	private world = new THREE.Group();
	private pickMeshes: THREE.Mesh[] = [];
	private owners: PickTarget[] = [];
	private labels: { pos: THREE.Vector3; el: HTMLElement }[] = [];
	private labelLayer: HTMLElement;
	private materials: THREE.Material[] = [];
	private home = { center: new THREE.Vector3(), half: new THREE.Vector3(0.5, 0.5, 0.5) };
	private camSaved: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
	private frame = 0;
	private moved = false;
	private ray = new THREE.Raycaster();
	private ptr = new THREE.Vector2();
	private resizeObs: ResizeObserver;
	module: Module | null = null;
	pitch = 0;
	onHover: ((t: PickTarget | null, x: number, y: number) => void) | null = null;

	constructor(private host: HTMLElement, public page: TexturePage, private dark: boolean) {
		this.scene.add(this.world);
		this.labelLayer = host.appendChild(Object.assign(document.createElement("div"), { className: "mcd-labels" }));
		this.resizeObs = new ResizeObserver(() => this.resize());
		this.resizeObs.observe(host);
	}

	get awake() { return !!this.renderer; }
	onDraw: ((azimuth: number) => void) | null = null;

	/** Andere Texturseite (z. B. wenn der Atlas fertig geladen ist); danach setModel aufrufen. */
	setPage(p: TexturePage) {
		if (p === this.page) return;
		this.page.texture.dispose();
		this.page = p;
	}

	wake() {
		if (this.renderer) return;
		const canvas = document.createElement("canvas");
		canvas.className = "mcd-canvas";
		this.host.prepend(canvas);
		const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
		r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		r.outputColorSpace = THREE.SRGBColorSpace;
		this.renderer = r;
		const c = new OrbitControls(this.camera, canvas);
		c.enableDamping = false;
		c.screenSpacePanning = true;
		c.addEventListener("change", () => this.request());
		c.addEventListener("start", () => { this.moved = true; });
		this.controls = c;
		if (this.camSaved) { c.target.copy(this.camSaved.target); this.camera.position.copy(this.camSaved.pos); c.update(); }
		else this.resetCam();
		canvas.addEventListener("pointermove", (e) => this.hover(e));
		canvas.addEventListener("pointerleave", () => this.onHover?.(null, 0, 0));
		canvas.addEventListener("dblclick", () => { this.moved = false; this.resetCam(); });
		this.resize();
	}

	sleep() {
		if (!this.renderer) return;
		this.camSaved = { pos: this.camera.position.clone(), target: this.controls!.target.clone() };
		this.controls!.dispose();
		this.controls = null;
		const canvas = this.renderer.domElement;
		this.renderer.dispose();
		this.renderer.forceContextLoss();
		canvas.remove();
		this.renderer = null;
	}

	dispose() {
		this.sleep();
		this.resizeObs.disconnect();
		this.clear();
		this.page.texture.dispose();
	}

	private clear() {
		this.world.traverse((o) => {
			const g = (o as THREE.Mesh).geometry;
			if (g) g.dispose();
		});
		for (const m of this.materials) m.dispose();
		this.materials = [];
		this.scene.remove(this.world);
		this.world = new THREE.Group();
		this.scene.add(this.world);
		this.pickMeshes = [];
		this.owners = [];
		for (const l of this.labels) l.el.remove();
		this.labels = [];
	}

	/** Baut die Geometrie für ein Modul neu auf. keepCam: Kamera nicht zurücksetzen. */
	setModel(m: Module, s: SceneState, keepCam: boolean) {
		this.clear();
		this.module = m;
		this.pitch = m.pitch;
		const tiles = m.pitch > 0 ? s.tiles : 1;
		const vis = (b: { phase: number; y: number }) => (s.phase === null || b.phase <= s.phase) && (s.cut === null || b.y <= s.cut);
		const shown = m.blocks.filter(vis);
		const solidMap = new Map<string, string>();
		for (let t = 0; t < tiles; t++) for (const b of shown) if (b.id !== "air") solidMap.set(`${b.x + t * m.pitch},${b.y},${b.z}`, b.id);
		const solid = (x: number, y: number, z: number) => solidMap.get(`${x},${y},${z}`) ?? null;

		const mb = new MeshBuilder(this.page);
		const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
		const grow = (x: number, y: number, z: number) => {
			min[0] = Math.min(min[0], x); min[1] = Math.min(min[1], y); min[2] = Math.min(min[2], z);
			max[0] = Math.max(max[0], x + 1); max[1] = Math.max(max[1], y + 1); max[2] = Math.max(max[2], z + 1);
		};
		const air: number[] = [];
		const phaseEdges: number[] = [];
		const stepEdges: number[] = [];
		const stepCells: [number, number, number][] = [];
		const markPhase = s.phase !== null && s.phase < Math.max(...m.phases);
		const edgeBox = (out: number[], x: number, y: number, z: number, pad: number) => {
			const before = mb.edges.length;
			mb.edgeBox(x, y, z, pad);
			out.push(...mb.edges.splice(before));
		};
		const markStep = (x: number, y: number, z: number) => { edgeBox(stepEdges, x, y, z, 0.03); stepCells.push([x, y, z]); };
		// Inhalte (set-slot) haben keinen eigenen Block: markiert wird der Behälter
		const slotCells = m.steps.filter((q) => q.op.toLowerCase() === "set-slot" && `${q.phase}.${q.seq}` === s.step).map((q) => parseXYZ(q.a)).filter((c) => c !== null);
		for (let t = 0; t < tiles; t++) {
			const dx = t * m.pitch;
			for (const [x, y, z] of slotCells) markStep(x + dx, y, z);
			for (const b of shown) {
				const wx = b.x + dx;
				grow(wx, b.y, b.z);
				const owner = mb.owner({ kind: "block", block: b, tile: t });
				if (b.id === "air") {
					if (!s.air) continue;
					mb.box(new THREE.Matrix4().makeTranslation(wx, b.y, b.z).multiply(new THREE.Matrix4().makeScale(1 / 16, 1 / 16, 1 / 16)), 1.5, 1.5, 1.5, 14.5, 14.5, 14.5,
						{ top: { color: "#f2a33a" }, bottom: { color: "#f2a33a" }, north: { color: "#f2a33a" }, south: { color: "#f2a33a" }, east: { color: "#f2a33a" }, west: { color: "#f2a33a" } }, owner, "air");
					edgeBox(air, wx + 0.04, b.y + 0.04, b.z + 0.04, -0.04);
				} else emitBlock(mb, b, wx, owner, solid);
				if (markPhase && b.phase === s.phase) edgeBox(phaseEdges, wx, b.y, b.z, 0.015);
				if (`${b.phase}.${b.seq}` === s.step) markStep(wx, b.y, b.z);
				if (b.name && t === 0) this.addLabel(new THREE.Vector3(wx + 0.5, b.y + 1.15, b.z + 0.5), b.name);
			}
			for (const e of m.entities) {
				if (!vis(e)) continue;
				grow(Math.floor(e.x + dx), Math.floor(e.y), Math.floor(e.z));
				emitEntity(mb, e, dx, mb.owner({ kind: "entity", entity: e, tile: t }));
				if (`${e.phase}.${e.seq}` === s.step) markStep(Math.floor(e.x + dx), Math.floor(e.y), Math.floor(e.z));
				if (e.name && t === 0) this.addLabel(new THREE.Vector3(e.x + dx + 0.5, e.y + 1.2, e.z + 0.5), e.name);
			}
		}
		this.owners = mb.owners;
		const tex = this.page.texture;
		const layers: ["opaque" | "trans" | "air", THREE.Material][] = [
			["opaque", new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, alphaTest: 0.35, side: THREE.DoubleSide })],
			["trans", new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, opacity: this.page.hasAtlas ? 1 : 0.6, depthWrite: false, side: THREE.DoubleSide })],
			["air", new THREE.MeshBasicMaterial({ color: AIR, transparent: true, opacity: 0.13, depthWrite: false })],
		];
		for (const [layer, mat] of layers) {
			this.materials.push(mat);
			const g = mb.geometry(layer);
			if (!g) continue;
			const mesh = new THREE.Mesh(g, mat);
			mesh.userData.owner = mb.bufs[layer].owner;
			if (mat.transparent) mesh.renderOrder = 1;
			this.world.add(mesh);
			this.pickMeshes.push(mesh);
		}
		if (stepCells.length) {
			// markierter Schritt: durch andere Blöcke hindurch sichtbar
			const g = new THREE.BoxGeometry(1.04, 1.04, 1.04);
			const mat = new THREE.MeshBasicMaterial({ color: STEP_EDGE, transparent: true, opacity: 0.28, depthTest: false, depthWrite: false });
			this.materials.push(mat);
			const im = new THREE.InstancedMesh(g, mat, stepCells.length);
			const t = new THREE.Matrix4();
			stepCells.forEach(([x, y, z], i) => im.setMatrixAt(i, t.makeTranslation(x + 0.5, y + 0.5, z + 0.5)));
			im.renderOrder = 3;
			this.world.add(im);
		}
		const lines = (pts: number[], color: number, dashed = false, onTop = false) => {
			if (!pts.length) return;
			const g = new THREE.BufferGeometry();
			g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
			const mat = dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.08, gapSize: 0.06 }) : new THREE.LineBasicMaterial({ color, depthTest: !onTop });
			this.materials.push(mat);
			const l = new THREE.LineSegments(g, mat);
			if (dashed) l.computeLineDistances();
			l.renderOrder = onTop ? 4 : 2;
			this.world.add(l);
		};
		lines(air, AIR, true);
		lines(phaseEdges, PHASE_EDGE);
		lines(stepEdges, STEP_EDGE, false, true);

		if (!Number.isFinite(min[0])) { min[0] = min[1] = min[2] = 0; max[0] = max[1] = max[2] = 1; }
		// Bodenraster
		const pad = 1;
		const size = Math.ceil(Math.max(max[0] - min[0], max[2] - min[2])) + pad * 2;
		const grid = new THREE.GridHelper(size, size, this.dark ? 0x55555f : 0xc4c4cc, this.dark ? 0x37373f : 0xe2e2e6);
		grid.position.set(Math.floor(min[0]) - pad + size / 2, min[1] - 0.002, Math.floor(min[2]) - pad + size / 2);
		this.materials.push(...([] as THREE.Material[]).concat(grid.material));
		this.world.add(grid);

		this.home = {
			center: new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2),
			half: new THREE.Vector3((max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2),
		};
		if (!keepCam) { this.camSaved = null; this.moved = false; this.resetCam(); }
		this.request();
	}

	private addLabel(pos: THREE.Vector3, text: string) {
		if (this.labels.length >= MAX_LABELS) return;
		const el = document.createElement("div");
		el.className = "mcd-label";
		el.textContent = text;
		this.labelLayer.appendChild(el);
		this.labels.push({ pos, el });
	}

	resetCam() {
		const { center, half } = this.home;
		const dir = new THREE.Vector3(0.62, 0.55, 0.82).normalize();
		const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
		const up = dir.clone().cross(right);
		const corners: THREE.Vector3[] = [];
		for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push(new THREE.Vector3(half.x * sx, half.y * sy, half.z * sz).add(center));
		// Kleinster Abstand, bei dem alle acht Ecken mit etwas Rand im Bild liegen (Hoch- und Querformat).
		// Nahe Ecken wirken größer, deshalb rückt das Ziel schrittweise in die Mitte des Bildausschnitts.
		const tanV = Math.tan((this.camera.fov * Math.PI) / 360) * 0.88, tanH = tanV * this.camera.aspect;
		const target = center.clone();
		let dist = MIN_DIST;
		for (let round = 0; round < 5; round++) {
			const seen = corners.map((c) => { const d = c.clone().sub(target); return { x: d.dot(right), y: d.dot(up), z: d.dot(dir) }; });
			dist = Math.max(MIN_DIST, ...seen.map((c) => c.z + Math.max(Math.abs(c.x) / tanH, Math.abs(c.y) / tanV)));
			if (round === 4) break;
			const mid = (k: "x" | "y") => { const at = seen.map((c) => c[k] / (dist - c.z)); return ((Math.min(...at) + Math.max(...at)) / 2) * dist; };
			target.addScaledVector(right, mid("x")).addScaledVector(up, mid("y"));
		}
		this.camera.position.copy(target).addScaledVector(dir, dist);
		this.camera.near = Math.max(0.05, dist / 200);
		this.camera.far = dist * 20 + 100;
		this.camera.updateProjectionMatrix();
		if (this.controls) { this.controls.target.copy(target); this.controls.update(); }
		else this.camera.lookAt(target);
		this.request();
	}

	resize() {
		if (!this.renderer) return;
		const w = this.host.clientWidth, h = this.host.clientHeight;
		if (!w || !h) return;
		this.renderer.setSize(w, h, false);
		const before = this.camera.aspect;
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
		if (!this.camSaved && !this.moved && Math.abs(before - this.camera.aspect) > 0.01) this.resetCam();
		this.request();
	}

	request() {
		if (!this.renderer || this.frame) return;
		this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
	}

	/** Zeichnet sofort (für Bildexport und Tests). */
	draw() {
		if (!this.renderer) return;
		this.renderer.render(this.scene, this.camera);
		const tg = this.controls?.target ?? this.home.center;
		this.onDraw?.(Math.atan2(this.camera.position.x - tg.x, this.camera.position.z - tg.z));
		const w = this.host.clientWidth, h = this.host.clientHeight;
		const v = new THREE.Vector3();
		for (const l of this.labels) {
			v.copy(l.pos).project(this.camera);
			const on = v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
			l.el.style.display = on ? "" : "none";
			if (on) l.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
		}
	}

	private hover(e: PointerEvent) {
		if (!this.renderer || e.buttons) return;
		const r = this.renderer.domElement.getBoundingClientRect();
		this.ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
		this.ray.setFromCamera(this.ptr, this.camera);
		const hit = this.ray.intersectObjects(this.pickMeshes, false)[0];
		if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) { this.onHover?.(null, 0, 0); return; }
		const owners = hit.object.userData.owner as number[];
		const t = this.owners[owners[hit.faceIndex]];
		this.onHover?.(t ?? null, e.clientX - r.left, e.clientY - r.top);
	}

	/** Bild der aktuellen Ansicht als PNG-Daten-URL. */
	snapshot(): string | null {
		if (!this.renderer) return null;
		this.draw();
		return this.renderer.domElement.toDataURL("image/png");
	}
}

export type { PickTarget, PlacedBlock };
