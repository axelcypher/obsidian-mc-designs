import { App, Editor, MarkdownRenderChild, normalizePath, Plugin, PluginSettingTab, requestUrl, Setting, TAbstractFile, TextFileView, TFile, WorkspaceLeaf } from "obsidian";
import { MC_VERSION } from "./blocks";
import { parseBlockSource, parsePlan, Plan, Problem } from "./plan";
import { Atlas, atlasFromBytes, atlasUrls } from "./render/textures";
import { DesignView } from "./render/view";

const VIEW_TYPE = "axlc-mc-design";

interface Settings {
	textures: boolean;
	version: string;
	height: number;
}
const DEFAULTS: Settings = { textures: true, version: MC_VERSION, height: 430 };

const isDark = () => document.body.classList.contains("theme-dark");

export default class McDesignsPlugin extends Plugin {
	settings: Settings = { ...DEFAULTS };
	private atlasP: Promise<Atlas | null> | null = null;

	async onload() {
		this.settings = { ...DEFAULTS, ...((await this.loadData()) ?? {}) };
		this.addSettingTab(new McDesignsSettings(this.app, this));

		this.registerMarkdownCodeBlockProcessor("mc-design", (source, el, ctx) => {
			ctx.addChild(new DesignBlock(this, el, source, ctx.sourcePath));
		});

		this.registerView(VIEW_TYPE, (leaf) => new ToonFileView(leaf, this));
		this.registerExtensions(["toon"], VIEW_TYPE);

		this.addCommand({
			id: "insert-block",
			name: "Codeblock mc-design einfügen",
			editorCallback: (editor: Editor) => {
				// Der Block braucht eigene Zeilen: Text vor und hinter der Schreibmarke rückt davor und dahinter
				const { line, ch } = editor.getCursor();
				const text = editor.getLine(line);
				const before = text.slice(0, ch).trim(), after = text.slice(ch);
				const from = { line, ch: before ? ch : 0 };
				const to = { line, ch: ch + after.length - after.trimStart().length };
				editor.replaceRange(`${before ? "\n" : ""}\`\`\`mc-design\ndatei: [[]]\n\`\`\`\n`, from, to);
				editor.setCursor({ line: line + (before ? 2 : 1), ch: "datei: [[".length });
			},
		});
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private get atlasDir() {
		return normalizePath(`${this.manifest.dir}/atlas/${this.settings.version}`);
	}

	/** Block-Atlas der eingestellten Version: einmal aus dem Netz (misode/mcmeta), danach aus dem Plugin-Ordner. */
	atlas(): Promise<Atlas | null> {
		if (!this.settings.textures) return Promise.resolve(null);
		if (this.atlasP) return this.atlasP;
		const loading: Promise<Atlas | null> = (async () => {
			const version = this.settings.version;
			const ad = this.app.vault.adapter;
			const dir = this.atlasDir;
			const png = `${dir}/atlas.png`, json = `${dir}/data.min.json`;
			if ((await ad.exists(png)) && (await ad.exists(json))) return atlasFromBytes(await ad.readBinary(png), await ad.read(json), version);
			const u = atlasUrls(version);
			const [a, b] = await Promise.all([requestUrl({ url: u.png }), requestUrl({ url: u.json })]);
			const bytes = a.arrayBuffer, text = b.text;
			const atlas = await atlasFromBytes(bytes, text, version);
			try {
				if (!(await ad.exists(dir))) await ad.mkdir(dir);
				await ad.writeBinary(png, bytes);
				await ad.write(json, text);
			} catch (e) {
				console.warn("MC Designs: Atlas nicht zwischengespeichert", e);
			}
			return atlas;
		})().catch((e) => {
			console.warn("MC Designs: Texturen nicht geladen, eigene Farben", e);
			// Beim nächsten Öffnen neu versuchen
			if (this.atlasP === loading) this.atlasP = null;
			return null;
		});
		this.atlasP = loading;
		return loading;
	}

	async clearAtlas() {
		this.atlasP = null;
		const dir = normalizePath(`${this.manifest.dir}/atlas`);
		if (await this.app.vault.adapter.exists(dir)) await this.app.vault.adapter.rmdir(dir, true);
	}

	resolveFile(target: string, from: string): TFile | null {
		const t = target.trim();
		if (!t) return null;
		const viaLink = this.app.metadataCache.getFirstLinkpathDest(t, from);
		if (viaLink) return viaLink;
		const f = this.app.vault.getAbstractFileByPath(normalizePath(t));
		return f instanceof TFile ? f : null;
	}
}

/** Passt die Datei zum Verweis (ganzer Pfad oder dessen Ende)? */
const isTarget = (f: TFile, target: string) => `/${f.path}`.endsWith(`/${normalizePath(target)}`);

/** Ein Codeblock `mc-design` in einer Notiz. */
class DesignBlock extends MarkdownRenderChild {
	private view: DesignView | null = null;
	private file: TFile | null = null;
	private dark = isDark();
	/** Verweis, zu dem es noch keine Datei gibt */
	private missing: string | null = null;
	/** Zähler der Durchläufe: Ein älterer, der noch auf die Datei wartet, zeichnet nicht mehr */
	private run = 0;

	constructor(private plugin: McDesignsPlugin, el: HTMLElement, private source: string, private sourcePath: string) {
		super(el);
	}

	async onload() {
		const { vault } = this.plugin.app;
		this.registerEvent(vault.on("modify", (f) => {
			if (this.file && f.path === this.file.path) void this.render();
		}));
		const appeared = (f: TAbstractFile) => {
			if (this.missing && f instanceof TFile && isTarget(f, this.missing)) void this.render(f);
		};
		this.registerEvent(vault.on("create", appeared));
		this.registerEvent(vault.on("rename", appeared));
		this.registerEvent(this.plugin.app.workspace.on("css-change", () => {
			if (isDark() !== this.dark) { this.dark = isDark(); this.view?.dispose(); this.view = null; void this.render(); }
		}));
		await this.render();
	}

	onunload() {
		this.run++;
		this.view?.dispose();
		this.view = null;
	}

	/** `created`: gerade angelegte Datei, die Obsidian über den Link vielleicht noch nicht findet. */
	private async render(created?: TFile) {
		const run = ++this.run;
		const src = parseBlockSource(this.source);
		let plan: Plan | undefined = src.plan;
		let label = "Codeblock";
		if (src.file !== undefined) {
			this.file = this.plugin.resolveFile(src.file, this.sourcePath) ?? created ?? null;
			this.missing = this.file ? null : src.file;
			if (!this.file) return this.error(src.file ? `Datei „${src.file}“ nicht gefunden. Angabe als datei: [[plan.toon]] oder Pfad im Vault.` : "datei: ist leer. Beispiel: datei: [[plan.toon]]");
			const text = await this.plugin.app.vault.cachedRead(this.file);
			if (run !== this.run) return;
			plan = parsePlan(text);
			plan.view = { ...plan.view, ...src.view };
			plan.problems = [...src.problems, ...plan.problems];
			label = this.file.name;
		}
		if (!plan) return this.error("Kein Plan gefunden.");
		if (plan.view.modul && !plan.modules.some((m) => m.id === plan!.view.modul)) {
			const p: Problem = { level: "hinweis", where: "ansicht.modul", message: `Modul „${plan.view.modul}“ gibt es nicht` };
			if (!plan.problems.some((q) => q.where === p.where)) plan.problems.push(p);
		}
		if (this.view) { this.view.update(plan); return; }
		this.containerEl.empty();
		this.view = new DesignView(this.containerEl, plan, { atlas: this.plugin.atlas(), dark: this.dark, height: this.plugin.settings.height, source: label });
	}

	private error(msg: string) {
		this.view?.dispose();
		this.view = null;
		this.containerEl.empty();
		this.containerEl.createDiv({ cls: "mcd-error", text: `mc-design: ${msg}` });
	}
}

/** .toon-Dateien direkt als Ansicht öffnen (mit Reiter „Text“ zum Bearbeiten). */
class ToonFileView extends TextFileView {
	private view: DesignView | null = null;

	constructor(leaf: WorkspaceLeaf, private plugin: McDesignsPlugin) {
		super(leaf);
	}

	getViewType() { return VIEW_TYPE; }
	getDisplayText() { return this.file?.basename ?? "TOON"; }
	getIcon() { return "box"; }
	getViewData() { return this.data; }

	setViewData(data: string, clear: boolean) {
		this.data = data;
		const plan = parsePlan(data);
		if (this.view && !clear) {
			this.view.update(plan);
			this.view.setText(data);
			return;
		}
		this.view?.dispose();
		this.contentEl.empty();
		this.contentEl.addClass("mcd-file-view");
		this.view = new DesignView(this.contentEl, plan, {
			atlas: this.plugin.atlas(), dark: isDark(), height: Math.max(this.plugin.settings.height, 520), source: this.file?.name,
			text: {
				get: () => this.data,
				set: (v) => { this.data = v; this.requestSave(); },
			},
		});
	}

	clear() {
		this.view?.dispose();
		this.view = null;
		this.contentEl.empty();
	}

	async onClose() {
		this.clear();
	}
}

class McDesignsSettings extends PluginSettingTab {
	constructor(app: App, private plugin: McDesignsPlugin) {
		super(app, plugin);
	}

	display() {
		const { containerEl: c } = this;
		c.empty();
		const s = this.plugin.settings;
		new Setting(c)
			.setName("Minecraft-Texturen")
			.setDesc("Lädt den Block-Atlas einmal von GitHub (misode/mcmeta) und speichert ihn im Plugin-Ordner. Aus: eigene Farben, kein Netz.")
			.addToggle((t) => t.setValue(s.textures).onChange(async (v) => { s.textures = v; await this.plugin.saveSettings(); }));
		new Setting(c)
			.setName("Texturen-Version")
			.setDesc(`Minecraft-Version des Atlas (Tag <version>-atlas in misode/mcmeta). Standard ${MC_VERSION}; die Blockprüfung bleibt bei ${MC_VERSION}.`)
			.addText((t) => t.setValue(s.version).onChange(async (v) => { s.version = v.trim() || MC_VERSION; await this.plugin.clearAtlas(); await this.plugin.saveSettings(); }));
		new Setting(c)
			.setName("Höhe der 3D-Ansicht")
			.setDesc("In Pixeln, für Codeblöcke in Notizen.")
			.addText((t) => t.setValue(String(s.height)).onChange(async (v) => { const n = Number(v); if (n >= 200 && n <= 1500) { s.height = n; await this.plugin.saveSettings(); } }));
		new Setting(c)
			.setName("Texturen neu laden")
			.setDesc("Löscht den gespeicherten Atlas; er wird beim nächsten Öffnen neu geladen.")
			.addButton((b) => b.setButtonText("Neu laden").onClick(async () => { await this.plugin.clearAtlas(); b.setButtonText("Gelöscht"); }));
		c.createEl("p", { cls: "setting-item-description", text: "Neue Einstellungen gelten für neu geöffnete Notizen." });
	}
}
