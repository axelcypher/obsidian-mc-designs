// Eine Seite ohne Browser: Elemente mit Text, Klassen und Ereignissen, dazu ein kleiner Leser für die HTML-Stücke,
// die das Plugin zusammensetzt. Zeitgeber und Bilder laufen nur, wenn der Test sie auslöst (wait, frames).
// Vor dem Plugin laden: setzt document, window und die übrigen Browser-Namen.

const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e]);
const TOKEN = /<(\/?)([a-z][a-z0-9]*)((?:\s+[^\s=>"]+(?:=(?:"[^"]*"|[^\s">]+))?)*)\s*>|([^<]+)/giy;

class Text {
	parentNode = null;
	constructor(data) { this.textContent = String(data); }
	remove() { this.parentNode?.removeChild(this); }
}

export class Element {
	parentNode = null;
	childNodes = [];
	attrs = {};
	dataset = {};
	style = {};
	listeners = [];
	clientWidth = 900;
	clientHeight = 430;
	selectionStart = 0;
	selectionEnd = 0;
	#value = "";
	constructor(tag) {
		this.tagName = tag.toUpperCase();
		this.ownerDocument = globalThis.document;
		this.classList = {
			contains: (name) => this.classes.includes(name),
			toggle: (name, on) => { this.className = [...this.classes.filter((c) => c !== name), ...(on ? [name] : [])].join(" "); },
		};
	}

	get classes() { return this.className.split(/\s+/).filter(Boolean); }
	get className() { return this.attrs.class ?? ""; }
	set className(names) { this.attrs.class = names; }
	get title() { return this.attrs.title ?? ""; }
	set title(text) { this.attrs.title = text; }

	// Auswahlfelder nehmen nur vorhandene Werte an, Regler bleiben zwischen min und max.
	get value() {
		if (this.tagName === "SELECT") return this.children.some((o) => o.value === this.#value) ? this.#value : "";
		if (this.type === "range") return String(Math.min(Number(this.max), Math.max(Number(this.min), Number(this.#value))));
		return this.#value;
	}
	set value(v) {
		this.#value = String(v);
		this.setSelectionRange(this.#value.length, this.#value.length);
	}

	get parentElement() { return this.parentNode; }
	get children() { return this.childNodes.filter((n) => n instanceof Element); }
	get textContent() { return this.childNodes.map((n) => n.textContent).join(""); }
	set textContent(text) {
		this.empty();
		if (String(text)) this.append(text);
	}
	set innerHTML(html) {
		this.empty();
		let at = this;
		TOKEN.lastIndex = 0;
		while (TOKEN.lastIndex < html.length) {
			const from = TOKEN.lastIndex;
			const m = TOKEN.exec(html);
			if (!m) throw new Error(`nicht lesbar: ${html.slice(from, from + 60)}`);
			const [, close, tag, attrs, text] = m;
			if (text !== undefined) at.append(decode(text));
			else if (close) {
				if (at.tagName !== tag.toUpperCase()) throw new Error(`</${tag}> schließt <${at.tagName.toLowerCase()}>`);
				at = at.parentNode;
			} else {
				at = at.appendChild(new Element(tag));
				for (const [, name, quoted, bare] of attrs.matchAll(/([^\s=]+)(?:=(?:"([^"]*)"|(\S+)))?/g)) at.attrs[name] = decode(quoted ?? bare ?? "");
				if (/^(br|img|input)$/i.test(tag)) at = at.parentNode;
			}
		}
		if (at !== this) throw new Error(`<${at.tagName.toLowerCase()}> bleibt offen`);
	}

	appendChild(node) {
		node.remove();
		node.parentNode = this;
		this.childNodes.push(node);
		return node;
	}
	append(...nodes) { for (const n of nodes) this.appendChild(typeof n === "object" ? n : new Text(n)); }
	prepend(node) {
		this.appendChild(node);
		this.childNodes.unshift(this.childNodes.pop());
	}
	removeChild(node) {
		if (node instanceof Element && node.contains(document.activeElement)) document.activeElement = document.body;
		this.childNodes = this.childNodes.filter((n) => n !== node);
		node.parentNode = null;
	}
	remove() { this.parentNode?.removeChild(this); }
	contains(node) {
		for (; node; node = node.parentNode) if (node === this) return true;
		return false;
	}

	/** Alle Elemente darunter in Seitenreihenfolge. */
	all() { return this.children.flatMap((c) => [c, ...c.all()]); }
	/** Tag, Klassen und Vorfahren („.a td.b“); alles andere ist ein Fehler. */
	matches(selector) {
		const above = selector.trim().split(/\s+/);
		const own = above.pop();
		if (!/^[a-z0-9]*(\.[\w-]+)*$/i.test(own)) throw new Error(`Auswahl ${selector} kennt der Nachbau nicht`);
		const [tag, ...classes] = own.split(".");
		if ((tag && tag.toUpperCase() !== this.tagName) || !classes.every((c) => this.classes.includes(c))) return false;
		if (!above.length) return true;
		for (let e = this.parentNode; e; e = e.parentNode) if (e.matches(above.join(" "))) return true;
		return false;
	}
	querySelectorAll(selector) { return this.all().filter((e) => e.matches(selector)); }
	querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }

	addEventListener(type, run) { this.listeners.push({ type, run }); }
	removeEventListener(type, run) { this.listeners = this.listeners.filter((l) => l.type !== type || l.run !== run); }
	/** Was die Person hier tut: ruft die Handler bis zur Seite hinauf. */
	fire(type, details = {}) {
		const event = { type, target: this, buttons: 0, preventDefault() {}, stopPropagation() {}, ...details };
		for (let e = this; e; e = e.parentNode) {
			e[`on${type}`]?.(event);
			for (const l of e.listeners) if (l.type === type) l.run(event);
		}
	}
	click() { this.fire("click"); }
	focus() { document.activeElement = this; }
	setSelectionRange(from, to) { Object.assign(this, { selectionStart: from, selectionEnd: to }); }
	getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
	getContext() { return { fillRect() {}, drawImage() {} }; }
	toDataURL() { return "data:image/png;base64,AA=="; }

	// Zusätze von Obsidian
	empty() { for (const n of [...this.childNodes]) this.removeChild(n); }
	addClass(name) { this.classList.toggle(name, true); }
	createEl(tag, { cls = "", text = "" } = {}) {
		const e = this.appendChild(new Element(tag));
		e.className = cls;
		e.textContent = text;
		return e;
	}
	createDiv(options) { return this.createEl("div", options); }
}

// ---------- Zeitgeber ----------

let now = 0, nextId = 1;
let timers = [], drawing = [];
const setTimer = (run, ms = 0) => { timers.push({ id: nextId, at: now + ms, run }); return nextId++; };
const clearTimer = (id) => { timers = timers.filter((t) => t.id !== id); };
/** Lässt so viele Millisekunden vergehen; fällige Zeitgeber laufen der Reihe nach, danach alles, was sie anstoßen. */
export async function wait(ms) {
	const end = now + ms;
	for (;;) {
		await settle();
		const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
		if (!due) break;
		now = due.at;
		clearTimer(due.id);
		due.run();
	}
	now = end;
}
/** Lässt angefangene Lese- und Schreibvorgänge zu Ende laufen. */
export const settle = () => new Promise((done) => setImmediate(done));
/** Zeichnet die angeforderten Bilder. */
export function frames() {
	const list = drawing;
	drawing = [];
	for (const run of list) run();
}

/** Meldet dem Plugin, ob eine Fläche im sichtbaren Bereich liegt. */
export function scrollTo(el, visible = true) { for (const o of observers) if (o.el === el) o.report([{ isIntersecting: visible }]); }
let observers = [];
class Observer {
	constructor(report) { this.report = report; }
	observe(el) { this.el = el; observers.push(this); }
	disconnect() { observers = observers.filter((o) => o !== this); }
}

globalThis.document = {
	createElement: (tag) => new Element(tag),
	createTextNode: (text) => new Text(text),
	addEventListener() {},
	removeEventListener() {},
};
document.body = new Element("body");
document.activeElement = document.body;
globalThis.window = { devicePixelRatio: 1, setTimeout: setTimer, clearTimeout: clearTimer };
globalThis.requestAnimationFrame = (run) => drawing.push(run);
globalThis.IntersectionObserver = Observer;
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
