// Nachbau von Obsidian für die Tests: Vault im Speicher, dazu die Teile der Schnittstelle, die das Plugin nutzt,
// so wie sie in obsidian.d.ts beschrieben sind.
import { Element, settle } from "./page.mjs";

class Events {
	handlers = [];
	on(name, run) {
		const ref = { name, run, off: () => { this.handlers = this.handlers.filter((h) => h !== ref); } };
		this.handlers.push(ref);
		return ref;
	}
	trigger(name, ...args) { for (const h of this.handlers) if (h.name === name) h.run(...args); }
}

export class Component {
	loaded = false;
	cleanup = [];
	load() {
		this.loaded = true;
		return this.onload();
	}
	/** Räumt auf, was bis dahin angemeldet ist; was später dazukommt, räumt niemand mehr weg. */
	unload() {
		this.loaded = false;
		for (const run of this.cleanup.splice(0)) run();
		this.onunload();
	}
	register(run) { this.cleanup.push(run); }
	registerEvent(ref) { this.register(ref.off); }
	onload() {}
	onunload() {}
}

export class MarkdownRenderChild extends Component {
	constructor(containerEl) {
		super();
		this.containerEl = containerEl;
	}
}

export class TFile {
	constructor(path) {
		this.path = path;
		this.name = path.split("/").pop();
		this.basename = this.name.replace(/\.[^.]+$/, "");
	}
}

class TFolder {
	constructor(path) { this.path = path; }
}

/** Vault im Speicher: `texts` sind die Notizen und Pläne, `adapter` die Dateien im Plugin-Ordner. */
class Vault extends Events {
	texts = new Map();
	files = new Map();
	/** Jede Änderung an einer Datei des Vaults als [Pfad, Inhalt]. */
	writes = [];
	/** Jede gelesene Datei. */
	reads = [];
	async create(path, text) {
		this.texts.set(path, text);
		this.files.set(path, new TFile(path));
		this.trigger("create", this.files.get(path));
		await settle();
	}
	getAbstractFileByPath(path) { return this.files.get(path) ?? ([...this.files.keys()].some((f) => f.startsWith(`${path}/`)) ? new TFolder(path) : null); }
	async read(file) {
		this.reads.push(file.path);
		await settle();
		return this.texts.get(file.path);
	}
	async cachedRead(file) { return this.read(file); }
	async modify(file, text) {
		this.writes.push([file.path, text]);
		await this.changeOutside(file.path, text);
	}
	/** Wie in Obsidian bleibt das Dateiobjekt dasselbe, nur Pfad und Name ändern sich. */
	rename(from, to) {
		const file = Object.assign(this.files.get(from), new TFile(to));
		for (const [map, value] of [[this.files, file], [this.texts, this.texts.get(from)]]) {
			map.delete(from);
			map.set(to, value);
		}
	}
	/** Ein anderes Programm (oder der Abgleich) ändert die Datei. */
	async changeOutside(path, text) {
		this.texts.set(path, text);
		this.trigger("modify", this.files.get(path));
		await settle();
		await settle();
	}
	adapter = {
		files: new Map(),
		exists: async (path) => [...this.adapter.files.keys()].some((f) => f === path || f.startsWith(`${path}/`)),
		read: async (path) => this.adapter.files.get(path),
		readBinary: async (path) => this.adapter.files.get(path),
		write: async (path, data) => {
			if (!(await this.adapter.exists(path.replace(/\/[^/]*$/, "")))) throw new Error(`ENOENT: ${path}`);
			this.adapter.files.set(path, data);
		},
		writeBinary: async (path, bytes) => this.adapter.write(path, bytes),
		mkdir: async (path) => { this.adapter.files.set(`${path}/.`, null); },
		rmdir: async (path, recursive) => {
			const below = [...this.adapter.files.keys()].filter((f) => f.startsWith(`${path}/`));
			if (below.length && !recursive) throw new Error("ENOTEMPTY");
			for (const f of below) this.adapter.files.delete(f);
		},
	};
}

export class App {
	vault = new Vault();
	workspace = new Events();
	metadataCache = {
		/** Ein leerer Verweis meint die Notiz selbst; gibt es den Namen mehrfach, gewinnt die Datei im Ordner der Notiz. */
		getFirstLinkpathDest: (link, from) => {
			if (!link) return this.vault.files.get(from) ?? null;
			const found = [...this.vault.files.values()].filter((f) => f.path === link || f.name === link || f.path === `${link}.md`);
			const folder = from.slice(0, from.lastIndexOf("/") + 1);
			return found.find((f) => f.path === folder + f.name) ?? found[0] ?? null;
		},
	};
}

export class Plugin extends Component {
	views = {};
	extensions = {};
	processors = {};
	commands = {};
	constructor(app, manifest, saved) {
		super();
		this.app = app;
		this.manifest = manifest;
		this.saved = saved;
	}
	async loadData() { return this.saved; }
	async saveData(data) { this.saved = structuredClone(data); }
	addSettingTab(tab) { this.settingTab = tab; }
	addCommand(command) { this.commands[command.id] = command; }
	registerView(type, create) { this.views[type] = create; }
	registerExtensions(extensions, type) { for (const e of extensions) this.extensions[e] = type; }
	registerMarkdownCodeBlockProcessor(language, run) { this.processors[language] = run; }
}

/** Dateiansicht nach obsidian.d.ts: lädt beim Öffnen, sichert zwei Sekunden nach requestSave und beim Verlassen der Datei. */
export class TextFileView extends Component {
	data = "";
	file = null;
	contentEl = new Element("div");
	constructor(leaf) {
		super();
		this.app = leaf.app;
		let pending = 0;
		this.requestSave = () => {
			window.clearTimeout(pending);
			pending = window.setTimeout(() => this.save(), 2000);
		};
		this.registerEvent(this.app.vault.on("modify", async (file) => {
			if (file !== this.file || this.saving) return;
			this.stored = await this.app.vault.read(file);
			this.setViewData(this.stored, false);
		}));
	}
	async onLoadFile(file) {
		this.file = file;
		this.stored = await this.app.vault.read(file);
		this.setViewData(this.stored, true);
	}
	async onUnloadFile() { await this.save(true); }
	async save(clear) {
		const data = this.getViewData();
		const changed = this.file && data !== this.stored;
		this.stored = data;
		if (clear) this.clear();
		if (!changed) return;
		this.saving = true;
		await this.app.vault.modify(this.file, data);
		this.saving = false;
	}
	/** Öffnet eine andere Datei im selben Tab. */
	async open(path) {
		if (this.file) await this.onUnloadFile(this.file);
		await this.onLoadFile(this.app.vault.getAbstractFileByPath(path));
	}
	async close() {
		await this.onUnloadFile(this.file);
		this.file = null;
		await this.onClose();
		this.unload();
	}
	async onClose() {}
}

export class PluginSettingTab {
	containerEl = new Element("div");
	constructor(app, plugin) { this.app = app; }
}

/** Eine Zeile der Einstellungen; das Bedienelement liegt mit seinem Namen in `Setting.rows`. */
export class Setting {
	static rows = {};
	constructor() { this.control = { text: "", setValue: (v) => this.keep("value", v), onChange: (run) => this.keep("change", run), onClick: (run) => this.keep("click", run), setButtonText: (t) => this.keep("text", t) }; }
	keep(name, value) {
		this.control[name] = value;
		return this.control;
	}
	setName(name) {
		Setting.rows[name] = this.control;
		return this;
	}
	setDesc() { return this; }
	add(build) {
		build(this.control);
		return this;
	}
	addToggle(build) { return this.add(build); }
	addText(build) { return this.add(build); }
	addButton(build) { return this.add(build); }
}

/** Was das Netz liefert: Adresse → { arrayBuffer, text }; fehlt die Adresse, schlägt die Abfrage fehl. */
export const net = { pages: {}, asked: [] };
export async function requestUrl({ url }) {
	net.asked.push(url);
	await settle();
	if (!net.pages[url]) throw new Error("Request failed, status 404");
	return net.pages[url];
}

export const normalizePath = (path) => path.replace(/[\\/]+/g, "/").replace(/^\/|\/$/g, "");
