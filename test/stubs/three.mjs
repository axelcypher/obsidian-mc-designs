// three.js ohne Grafikkarte: Geometrie, Kamera und Strahlen sind echt, nur das Zeichnen fehlt.
export * from "three";

/** Alle angelegten Zeichner; `lost` heißt, der WebGL-Kontext ist wieder frei. */
export const renderers = [];
export class WebGLRenderer {
	draws = 0;
	lost = false;
	constructor({ canvas }) {
		this.domElement = canvas;
		renderers.push(this);
	}
	setPixelRatio() {}
	setSize(w, h) { this.size = [w, h]; }
	render() { this.draws++; }
	dispose() {}
	forceContextLoss() { this.lost = true; }
}
