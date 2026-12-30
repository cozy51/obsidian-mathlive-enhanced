// A simulation's graph, drawn as SVG: lines, points, bars and steps on linear or logarithmic axes,
// with the current position, the reference value, a readout under the pointer and zoom. SVG rather
// than a chart library: the theme's colours apply as CSS, the SVG export is the drawing itself, and
// there is nothing to download, keep alive or destroy beyond the element.
//
// Moving a slider redraws only what it changes: the position markers when it is the horizontal
// axis's variable, the curves otherwise.

import { setIcon, setTooltip } from "obsidian";
import { t } from "../i18n";
import { formatNumber, type NumberFormat } from "../calc/format";
import type { SimItem } from "../simulation/config";
import { type SimulationModel } from "../simulation/model";
import { limitLabel, limitWarnings, unitText } from "./sim-text";
import { type LevelBand, levelBands, type AxisScale, axisScale, axisTicks, type CurvePoint, tickText, valueRange } from "../simulation/plot";

const DASHES: Record<SimItem["lineStyle"], string> = { solid: "", dashed: "7 4", dotted: "2 4" };
// How close to the point a mouse and a finger have to be to take hold of it, in px.
const REACH = { mouse: 16, touch: 28 };
const FULL = { x0: 0, x1: 1, y0: 0, y1: 1 };

export interface GraphHooks {
	model: SimulationModel;
	format(): NumberFormat;
	itemLabel(item: SimItem, index: number): string;
	// The point was dragged to this horizontal value. Without it the point can't be moved.
	onPick?(x: number): void;
}

interface Layout {
	width: number;
	height: number;
	left: number;
	right: number;
	top: number;
	bottom: number;
	x: AxisScale;
	y: AxisScale;
}

export class SimGraphView {
	private readonly el: HTMLElement;
	private readonly svg: SVGSVGElement;
	private readonly tooltip: HTMLElement;
	private readonly note: HTMLElement;
	private readonly resetButton: HTMLElement | null = null;
	private readonly observer: ResizeObserver;
	private readonly clipId = `mle-sim-clip-${Math.random().toString(36).slice(2, 10)}`;
	private markers: SVGGElement | null = null;
	private hover: SVGGElement | null = null;
	private layout: Layout | null = null;
	private curves: CurvePoint[][] = [];
	private zoom = { ...FULL };
	private readonly hidden = new Set<number>();
	private drag: { x: number; y: number; zoom: typeof FULL } | null = null;
	// Moving the point: "waiting" until a finger has clearly gone sideways, so scrolling stays possible.
	private grab: { id: number; x: number; waiting: boolean } | null = null;
	private width = 0;
	// Where the names of lines already stand, so another one doesn't cover them.
	private labels: { left: number; right: number; at: number }[] = [];

	constructor(
		parent: HTMLElement,
		private readonly hooks: GraphHooks
	) {
		const { graph } = hooks.model.config;
		this.el = parent.createDiv({ cls: "mle-sim-graph" });
		const bar = this.el.createDiv({ cls: "mle-sim-graph-bar" });
		this.legend(bar.createDiv({ cls: "mle-sim-legend" }));
		if (graph.zoom) {
			const tools = bar.createDiv({ cls: "mle-sim-graph-tools" });
			this.resetButton = this.tool(tools, "maximize", t("sim.zoomReset"), () => this.setZoom(FULL));
			this.tool(tools, "zoom-out", t("sim.zoomOut"), () => this.zoomBy(1.5, 0.5, 0.5));
			this.tool(tools, "zoom-in", t("sim.zoomIn"), () => this.zoomBy(1 / 1.5, 0.5, 0.5));
			this.resetButton.addClass("is-hidden");
		}
		const frame = this.el.createDiv({ cls: "mle-sim-graph-frame" });
		frame.style.height = `${graph.height}px`;
		this.svg = frame.createSvg("svg", { cls: "mle-sim-svg", attr: { role: "img", "aria-label": this.description() } });
		this.svg.toggleClass("is-movable", this.movable);
		this.tooltip = frame.createDiv({ cls: "mle-sim-tooltip" });
		this.note = this.el.createDiv({ cls: "mle-sim-graph-note" });
		this.listen();
		this.observer = new ResizeObserver(() => {
			const width = Math.floor(frame.clientWidth);
			if (width > 0 && width !== this.width) {
				this.width = width;
				this.draw();
			}
		});
		this.observer.observe(frame);
		this.width = Math.floor(frame.clientWidth);
	}

	destroy() {
		this.observer.disconnect();
		this.el.remove();
	}

	private description(): string {
		const { config } = this.hooks.model;
		return `${config.title || t("sim.graph")}: ${config.items.map((item, index) => this.hooks.itemLabel(item, index)).join(", ")}`;
	}

	private tool(parent: HTMLElement, icon: string, label: string, run: () => void): HTMLElement {
		const button = parent.createEl("button", { cls: "clickable-icon mle-sim-tool", attr: { type: "button", "aria-label": label } });
		setIcon(button, icon);
		setTooltip(button, label);
		button.addEventListener("click", run);
		return button;
	}

	private legend(parent: HTMLElement) {
		const { items, graph } = this.hooks.model.config;
		if (!(graph.legend ?? items.length > 1)) {
			return;
		}
		items.forEach((item, index) => {
			const entry = parent.createEl("button", { cls: "mle-sim-legend-item", attr: { type: "button", "aria-pressed": "true" } });
			swatch(entry, item);
			entry.createSpan({ text: this.hooks.itemLabel(item, index) });
			setTooltip(entry, t("sim.legendToggle"));
			entry.addEventListener("click", () => {
				const hide = !this.hidden.has(index);
				if (hide) {
					this.hidden.add(index);
				} else {
					this.hidden.delete(index);
				}
				entry.toggleClass("is-off", hide);
				entry.setAttr("aria-pressed", hide ? "false" : "true");
				this.draw();
			});
		});
	}

	// ---------------------------------------------------------------- drawing

	private baseX(): AxisScale {
		const { model } = this.hooks;
		const { graph } = model.config;
		const variable = model.variable(graph.x);
		return axisScale(graph.xScale, graph.xMin ?? variable?.min ?? 0, graph.xMax ?? variable?.max ?? 1);
	}

	private visible(curves: CurvePoint[][]): CurvePoint[][] {
		return curves.map((curve, index) => (this.hidden.has(index) ? [] : curve));
	}

	// Everything: axes, curves and markers.
	draw() {
		if (this.width <= 0) {
			return;
		}
		const { model } = this.hooks;
		const { graph, items } = model.config;
		const base = this.baseX();
		const zoomed = this.zoom.x0 !== 0 || this.zoom.x1 !== 1 || this.zoom.y0 !== 0 || this.zoom.y1 !== 1;
		const whole = model.curves(base);
		const x = zoomed ? axisScale(graph.xScale, base.value(this.zoom.x0), base.value(this.zoom.x1)) : base;
		const shown = zoomed ? model.curves(x) : whole;
		this.curves = this.visible(shown.curves);
		const reference = graph.referenceLine && !model.referenceMoves ? [model.referenceAt(model.get(graph.x))] : [];
		const limits = model.limitValues();
		const auto = valueRange(this.visible(whole.curves), graph.yScale, [...reference, ...limits.map((limit) => limit?.value ?? Number.NaN), ...(model.fillsLevels ? model.levelBounds().flatMap(({ min, max }) => [min ?? Number.NaN, max ?? Number.NaN]) : [])], items.some((item) => item.type === "bar"));
		let low = graph.yMin ?? auto[0];
		let high = graph.yMax ?? auto[1];
		if (low >= high) {
			// One end is set and the curve lies beyond it.
			[low, high] = graph.yMin !== null ? [low, graph.yScale === "logarithmic" ? low * 10 : low + 1] : [graph.yScale === "logarithmic" ? high / 10 : high - 1, high];
		}
		const baseY = axisScale(graph.yScale, low, high);
		const y = zoomed ? axisScale(graph.yScale, baseY.value(this.zoom.y0), baseY.value(this.zoom.y1)) : baseY;
		this.note.setText([...(shown.tooHeavy ? [t("sim.issue.tooHeavy")] : []), ...limitWarnings(model, limits)].join("\n"));
		this.paint(x, y);
	}

	private paint(x: AxisScale, y: AxisScale) {
		const { graph, items, display } = this.hooks.model.config;
		const width = this.width;
		const height = graph.height;
		const svg = this.svg;
		svg.empty();
		svg.setAttrs({ width: String(width), height: String(height), viewBox: `0 0 ${width} ${height}` });
		const yTicks = axisTicks(y, Math.max(2, Math.floor(height / 45)));
		const labels = yTicks.filter((tick) => !tick.minor).map((tick) => tickText(tick.value, display.thousandsSeparator));
		const yTitle = axisTitle(graph.yLabel, graph.yUnit);
		const xTitle = axisTitle(graph.xLabel, graph.xUnit);
		const left = Math.min(width * 0.35, 10 + Math.max(14, ...labels.map((label) => label.length * 7.2)) + (yTitle ? 18 : 0));
		const layout: Layout = { width, height, left, right: width - 14, top: 10, bottom: height - (xTitle ? 40 : 24), x, y };
		this.layout = layout;
		const { right, top, bottom } = layout;

		const clip = svg.createSvg("defs").createSvg("clipPath", { attr: { id: this.clipId } });
		clip.createSvg("rect", { attr: { x: left, y: top - 1, width: Math.max(0, right - left), height: Math.max(0, bottom - top + 2) } });

		const bands = this.hooks.model.fillsLevels ? levelBands(this.hooks.model.levelBounds(), y.min, y.max) : null;
		if (bands) {
			this.levelAreas(svg, bands);
		} else {
			this.allowedArea(svg);
		}
		const grid = svg.createSvg("g", { cls: "mle-sim-grid" });
		const text = svg.createSvg("g", { cls: "mle-sim-axis-text" });
		for (const tick of yTicks) {
			const at = this.py(tick.value);
			if (graph.grid) {
				grid.createSvg("line", { cls: tick.minor ? "mle-sim-grid-minor" : "mle-sim-grid-line", attr: { x1: left, x2: right, y1: at, y2: at } });
			}
			if (!tick.minor) {
				svgText(text, tickText(tick.value, display.thousandsSeparator), { x: left - 8, y: at + 4, "text-anchor": "end" });
			}
		}
		let lastEnd = -Infinity;
		for (const tick of axisTicks(x, Math.max(2, Math.floor((right - left) / 80)))) {
			const at = this.px(tick.value);
			if (graph.grid) {
				grid.createSvg("line", { cls: tick.minor ? "mle-sim-grid-minor" : ["mle-sim-grid-line", "is-vertical"], attr: { x1: at, x2: at, y1: top, y2: bottom } });
			}
			const label = tickText(tick.value, display.thousandsSeparator);
			const half = label.length * 3.7;
			if (!tick.minor && at - half > lastEnd + 6) {
				svgText(text, label, { x: Math.min(at, width - half - 1), y: bottom + 17, "text-anchor": "middle" });
				lastEnd = at + half;
			}
		}
		grid.createSvg("path", { cls: "mle-sim-axis", attr: { d: `M${left} ${top}V${bottom}H${right}`, fill: "none" } });
		if (xTitle) {
			svgText(text, xTitle, { x: (left + right) / 2, y: height - 6, "text-anchor": "middle", class: "mle-sim-axis-title" });
		}
		if (yTitle) {
			svgText(text, yTitle, { x: 0, y: 0, transform: `translate(12 ${(top + bottom) / 2}) rotate(-90)`, "text-anchor": "middle", class: "mle-sim-axis-title" });
		}

		const plot = svg.createSvg("g", { attr: { "clip-path": `url(#${this.clipId})` } });
		this.labels = [];
		if (graph.referenceLine) {
			this.referenceLine(plot);
		}
		this.limitLines(plot);
		this.levelNames(plot, bands ?? []);
		const bars = items.map((item, index) => ({ item, index })).filter(({ item, index }) => item.type === "bar" && !this.hidden.has(index));
		items.forEach((item, index) => this.curve(plot, item, this.curves[index] ?? [], bars.findIndex((each) => each.index === index), bars.length));
		// Not clipped, so a point at the very edge is whole; those outside aren't drawn at all.
		this.markers = svg.createSvg("g", { cls: "mle-sim-markers" });
		this.hover = svg.createSvg("g", { cls: "mle-sim-hover" });
		this.drawMarkers();
	}

	private px(value: number): number {
		const layout = this.layout as Layout;
		return round(layout.left + layout.x.position(value) * (layout.right - layout.left));
	}

	private py(value: number): number {
		const layout = this.layout as Layout;
		const at = layout.bottom - layout.y.position(value) * (layout.bottom - layout.top);
		// Far outside the picture is as good as just outside, and keeps the numbers drawable.
		return round(Math.min(1e5, Math.max(-1e5, at)));
	}

	private drawable(value: number): boolean {
		return Number.isFinite(value) && ((this.layout as Layout).y.type === "linear" || value > 0);
	}

	private curve(parent: SVGElement, item: SimItem, points: CurvePoint[], bar: number, barCount: number) {
		if (points.length === 0) {
			return;
		}
		const layout = this.layout as Layout;
		const group = parent.createSvg("g", { cls: ["mle-sim-curve", `is-${item.type}`] });
		group.style.setProperty("--mle-sim-color", item.color);
		if (item.type === "bar") {
			const slot = (layout.right - layout.left) / Math.max(1, points.length);
			const width = Math.max(1, Math.min(24, (slot * 0.85) / barCount - 1));
			const base = Math.min(layout.bottom, Math.max(layout.top, this.py(layout.y.type === "linear" ? 0 : layout.y.min)));
			for (const point of points) {
				if (this.drawable(point.y)) {
					const at = this.py(point.y);
					const x = this.px(point.x) + (bar - barCount / 2) * (width + 2) + 1;
					group.createSvg("rect", { cls: "mle-sim-bar", attr: { x: round(x), y: Math.min(at, base), width: round(width), height: Math.max(0.5, Math.abs(base - at)), rx: Math.min(3, width / 4) } });
				}
			}
			return;
		}
		const dot = (point: CurvePoint) => group.createSvg("circle", { cls: "mle-sim-dot", attr: { cx: this.px(point.x), cy: this.py(point.y), r: 3.5 } });
		if (item.type === "scatter") {
			points.filter((point) => this.drawable(point.y)).forEach(dot);
			return;
		}
		let d = "";
		let open = false;
		let previous = Number.NaN;
		for (const point of points) {
			if (!this.drawable(point.y)) {
				open = false;
				continue;
			}
			const x = this.px(point.x);
			const y = this.py(point.y);
			// From far above the picture to far below in one step is a pole, not a line.
			const jump = open && ((previous < layout.top && y > layout.bottom) || (previous > layout.bottom && y < layout.top));
			d += !open || jump ? `M${x} ${y}` : item.type === "step" ? `H${x}V${y}` : `L${x} ${y}`;
			open = true;
			previous = y;
		}
		group.createSvg("path", { cls: "mle-sim-line", attr: { d, fill: "none", "stroke-width": item.lineWidth, "stroke-dasharray": DASHES[item.lineStyle] || "none" } });
		if (points.length <= 24 && item.type === "line") {
			points.filter((point) => this.drawable(point.y)).forEach(dot);
		}
	}

	private referenceLine(parent: SVGElement) {
		const { model } = this.hooks;
		const { config } = model;
		const layout = this.layout as Layout;
		if (!config.reference?.expr) {
			return;
		}
		if (model.referenceMoves) {
			const count = 200;
			let d = "";
			for (let index = 0; index <= count; index += 1) {
				const x = layout.x.value(index / count);
				const y = model.referenceAt(x);
				if (this.drawable(y)) {
					d += `${d ? "L" : "M"}${this.px(x)} ${this.py(y)}`;
				}
			}
			parent.createSvg("path", { cls: "mle-sim-reference", attr: { d, fill: "none" } });
			return;
		}
		const value = model.referenceAt(model.get(config.graph.x));
		if (!this.drawable(value)) {
			return;
		}
		const y = this.py(value);
		parent.createSvg("line", { cls: "mle-sim-reference", attr: { x1: layout.left, x2: layout.right, y1: y, y2: y } });
		this.lineLabel(parent, `${config.reference.label || t("sim.reference")} ${this.short(value)}`, y, "mle-sim-reference-text");
	}

	// The range the limits allow, behind everything else and only where it is in the picture.
	private allowedArea(parent: SVGElement) {
		const allowed = this.hooks.model.allowedRange();
		if (!allowed || typeof allowed === "string") {
			return;
		}
		const { left, right, top, bottom, y } = this.layout as Layout;
		const at = (value: number, open: number) => (Number.isFinite(value) ? Math.min(bottom, Math.max(top, y.type === "logarithmic" && value <= 0 ? bottom : this.py(value))) : open);
		const from = at(allowed.high, top);
		const height = at(allowed.low, bottom) - from;
		if (height > 0) {
			parent.createSvg("rect", { cls: "mle-sim-allowed", attr: { x: left, y: from, width: Math.max(0, right - left), height: round(height) } });
		}
	}

	// What each part of the graph means, in its colour, behind everything else.
	private levelAreas(parent: SVGElement, bands: LevelBand[]) {
		const { left, right } = this.layout as Layout;
		const { levels } = this.hooks.model.config;
		for (const { low, high, index } of bands) {
			const from = this.py(high);
			const height = this.py(low) - from;
			if (levels[index].color && height > 0) {
				parent
					.createSvg("rect", { cls: "mle-sim-level-area", attr: { x: left, y: from, width: Math.max(0, right - left), height: round(height), "data-level": String(index) } })
					.style.setProperty("--mle-sim-color", levels[index].color);
			}
		}
	}

	// Their names, only where there is room for them.
	private levelNames(parent: SVGElement, bands: LevelBand[]) {
		const { levels } = this.hooks.model.config;
		for (const { low, high, index } of bands) {
			const { label, color } = levels[index];
			const from = this.py(high);
			const to = this.py(low);
			if (label && color && to - from >= 20) {
				const group = parent.createSvg("g");
				group.style.setProperty("--mle-sim-color", color);
				this.placeLabel(group, label, [(from + to) / 2 + 4], "mle-sim-level-text", 10);
			}
		}
	}

	// Allowed values: level lines at what they are now.
	private limitLines(parent: SVGElement) {
		const { model } = this.hooks;
		const layout = this.layout as Layout;
		const { limits, graph } = model.config;
		model.limitValues().forEach((result, index) => {
			if (!result || !this.drawable(result.value)) {
				return;
			}
			const limit = limits[index];
			const y = this.py(result.value);
			const group = parent.createSvg("g", { cls: "mle-sim-limit" });
			group.style.setProperty("--mle-sim-color", limit.color);
			group.createSvg("line", { cls: "mle-sim-limit-line", attr: { x1: layout.left, x2: layout.right, y1: y, y2: y, "stroke-width": limit.lineWidth, "stroke-dasharray": DASHES[limit.lineStyle] || "none" } });
			if (y >= layout.top - 1 && y <= layout.bottom + 1) {
				const unit = graph.yUnit ? ` ${unitText(graph.yUnit)}` : "";
				this.lineLabel(group, `${limitLabel(limit, index)} ${this.short(result.value)}${unit}`, y, "mle-sim-limit-text");
			}
		});
	}

	private short(value: number): string {
		return formatNumber(value, this.hooks.model.withSeparator({ mode: "significant", digits: 5 })).text;
	}

	// The name of a horizontal line.
	private lineLabel(parent: SVGElement, label: string, y: number, cls: string) {
		const layout = this.layout as Layout;
		// Above the line, or under it when there is no room, at the end where the curves are further off.
		const above = y - 5;
		const below = y + 13;
		this.placeLabel(parent, label, above < layout.top + 8 ? [below] : below > layout.bottom - 2 ? [above] : [above, below], cls);
	}

	// Writes a text at the first of the heights that is free. With `clear` it is left out unless there is
	// one, that far from the curves.
	private placeLabel(parent: SVGElement, label: string, heights: number[], cls: string, clear?: number) {
		const layout = this.layout as Layout;
		const size = 12 + Array.from(label).reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 11 : 6.5), 0);
		const places = heights.flatMap((at) => {
			const room = (from: number, to: number) =>
				Math.min(1e6, ...this.curves.flatMap((curve) => curve.filter((point) => this.drawable(point.y) && this.px(point.x) >= from && this.px(point.x) <= to).map((point) => Math.abs(this.py(point.y) - at + 4))));
			const left = { left: layout.left, right: layout.left + size, at, end: false, room: room(layout.left, layout.left + size) };
			const right = { left: layout.right - size, right: layout.right, at, end: true, room: room(layout.right - size, layout.right) };
			return right.room > left.room ? [right, left] : [left, right];
		});
		const free = places.find((place) => (clear === undefined || place.room >= clear) && !this.labels.some((other) => Math.abs(other.at - place.at) < 13 && other.left < place.right && place.left < other.right));
		if (!free && clear !== undefined) {
			return;
		}
		const place = free ?? places[0];
		this.labels.push(place);
		svgText(parent, label, { x: place.end ? layout.right - 6 : layout.left + 6, y: place.at, "text-anchor": place.end ? "end" : "start", class: cls });
	}

	// The current position only: all that changes when the horizontal axis's variable moves.
	drawMarkers() {
		const layout = this.layout;
		if (!layout || !this.markers) {
			return;
		}
		this.markers.empty();
		const { model } = this.hooks;
		const { graph, items } = model.config;
		const x = model.get(graph.x);
		if (x < layout.x.min || x > layout.x.max) {
			return;
		}
		const at = this.px(x);
		const points = model
			.valuesAt(x)
			.map((value, index) => ({ value, index }))
			.filter(({ value, index }) => this.drawable(value) && !this.hidden.has(index) && value >= layout.y.min && value <= layout.y.max);
		// The only point has the colour of the result; of several, each has its curve's.
		// What the result means, if it has a colour, comes first.
		const levels = model.config.levels.length > 0 ? model.results().map(({ level }) => (level && level !== "unknown" ? level.color : "")) : [];
		const color = (index: number) => levels[index] || (items.length > 1 ? items[index].color : levels.length > 0 ? "var(--text-normal)" : "var(--mle-sim-result)");
		if (graph.currentLine) {
			// From the highest point down to the axis.
			const top = graph.currentPoint && points.length > 0 ? Math.min(...points.map(({ value }) => this.py(value))) : layout.top;
			const line = this.markers.createSvg("line", { cls: "mle-sim-position", attr: { x1: at, x2: at, y1: top, y2: layout.bottom } });
			if (items.length === 1) {
				line.style.setProperty("--mle-sim-color", color(0));
			}
		}
		if (graph.currentPoint) {
			for (const { value, index } of points) {
				for (const [cls, r] of [["mle-sim-halo", 14], ["mle-sim-marker", 7.5]] as const) {
					this.markers.createSvg("circle", { cls, attr: { cx: at, cy: this.py(value), r } }).style.setProperty("--mle-sim-color", color(index));
				}
			}
		}
	}

	// ---------------------------------------------------------------- pointer

	private listen() {
		const { graph } = this.hooks.model.config;
		this.svg.addEventListener("pointermove", (event) => this.onMove(event));
		this.svg.addEventListener("pointerdown", (event) => {
			if (this.takeHold(event)) {
				return;
			}
			if (graph.zoom && event.button === 0 && event.pointerType === "mouse" && this.isZoomed()) {
				this.drag = { x: event.clientX, y: event.clientY, zoom: { ...this.zoom } };
				this.svg.setPointerCapture(event.pointerId);
			}
			this.onMove(event);
		});
		const end = () => {
			this.drag = null;
			this.grab = null;
			this.svg.removeClass("is-moving");
		};
		this.svg.addEventListener("pointerup", end);
		this.svg.addEventListener("pointercancel", end);
		this.svg.addEventListener("pointerleave", () => this.hideTooltip());
		if (graph.zoom) {
			// Only with Ctrl/Cmd: the plain wheel scrolls the note.
			this.svg.addEventListener(
				"wheel",
				(event) => {
					if (!event.ctrlKey && !event.metaKey) {
						return;
					}
					event.preventDefault();
					event.stopPropagation();
					const place = this.place(event);
					if (place) {
						this.zoomBy(Math.exp(Math.max(-1, Math.min(1, event.deltaY / 200))), place.x, place.y);
					}
				},
				{ passive: false }
			);
			this.svg.addEventListener("dblclick", () => this.setZoom(FULL));
		}
	}

	// The pointer's place in the picture, 0…1 from the left and from the bottom.
	private place(event: MouseEvent): { x: number; y: number } | null {
		const layout = this.layout;
		if (!layout) {
			return null;
		}
		const box = this.svg.getBoundingClientRect();
		// The app's zoom scales what is on screen, not the drawing's own units.
		const scale = box.width > 0 ? layout.width / box.width : 1;
		return {
			x: ((event.clientX - box.left) * scale - layout.left) / (layout.right - layout.left),
			y: (layout.bottom - (event.clientY - box.top) * scale) / (layout.bottom - layout.top),
		};
	}

	private get movable(): boolean {
		const { graph } = this.hooks.model.config;
		return this.hooks.onPick !== undefined && (graph.currentPoint || graph.currentLine);
	}

	// Starts moving the point: anywhere in the picture, but only near it when a drag would move a
	// zoomed picture instead.
	private takeHold(event: PointerEvent): boolean {
		const layout = this.layout;
		const place = this.place(event);
		if (!this.movable || !layout || !place || event.button !== 0 || place.x < -0.03 || place.x > 1.03 || place.y < 0 || place.y > 1.05) {
			return false;
		}
		const touch = event.pointerType === "touch";
		const away = Math.abs(place.x - layout.x.position(this.hooks.model.get(this.hooks.model.config.graph.x))) * (layout.right - layout.left);
		const near = away <= (touch ? REACH.touch : REACH.mouse);
		if (this.isZoomed() && !near) {
			return false;
		}
		this.grab = { id: event.pointerId, x: event.clientX, waiting: touch };
		this.svg.setPointerCapture(event.pointerId);
		if (touch) {
			this.onHover(place);
		} else {
			this.pickAt(place.x);
		}
		return true;
	}

	private pickAt(position: number) {
		const layout = this.layout as Layout;
		this.svg.addClass("is-moving");
		this.hideTooltip();
		this.hooks.onPick?.(layout.x.value(Math.min(1, Math.max(0, position))));
	}

	private onMove(event: PointerEvent) {
		const layout = this.layout;
		const place = this.place(event);
		if (!layout || !place) {
			return;
		}
		if (this.grab) {
			if (event.pointerId === this.grab.id && (!this.grab.waiting || Math.abs(event.clientX - this.grab.x) > 6)) {
				this.grab.waiting = false;
				this.pickAt(place.x);
			}
			return;
		}
		if (this.drag) {
			const { zoom } = this.drag;
			const box = this.svg.getBoundingClientRect();
			const scale = box.width > 0 ? layout.width / box.width : 1;
			const dx = (((this.drag.x - event.clientX) * scale) / (layout.right - layout.left)) * (zoom.x1 - zoom.x0);
			const dy = (((event.clientY - this.drag.y) * scale) / (layout.bottom - layout.top)) * (zoom.y1 - zoom.y0);
			this.setZoom({ x0: zoom.x0 + dx, x1: zoom.x1 + dx, y0: zoom.y0 + dy, y1: zoom.y1 + dy });
			return;
		}
		this.onHover(place);
	}

	private onHover(place: { x: number; y: number }) {
		if (place.x < 0 || place.x > 1 || place.y < 0 || place.y > 1) {
			this.hideTooltip();
			return;
		}
		this.showTooltip(place.x);
	}

	private showTooltip(position: number) {
		const layout = this.layout as Layout;
		const { model } = this.hooks;
		const { graph, items, reference, limits } = model.config;
		const variable = model.variable(graph.x);
		let x = layout.x.value(position);
		if (variable?.integer) {
			x = Math.min(Math.floor(layout.x.max), Math.max(Math.ceil(layout.x.min), Math.round(x)));
		}
		const format = this.hooks.format();
		const values = model.valuesAt(x);
		const hover = this.hover;
		const tooltip = this.tooltip;
		tooltip.empty();
		const at = this.px(x);
		hover?.empty();
		hover?.createSvg("line", { cls: "mle-sim-crosshair", attr: { x1: at, x2: at, y1: layout.top, y2: layout.bottom } });
		const unit = (text: string) => (text ? ` ${unitText(text)}` : "");
		tooltip.createDiv({ cls: "mle-sim-tooltip-x", text: `${graph.xLabel} = ${this.short(x)}${unit(graph.xUnit)}` });
		values.forEach((value, index) => {
			if (this.hidden.has(index) || !items[index].expr) {
				return;
			}
			const row = tooltip.createDiv({ cls: "mle-sim-tooltip-row" });
			swatch(row, items[index]);
			row.createSpan({ cls: "mle-sim-tooltip-name", text: this.hooks.itemLabel(items[index], index) });
			row.createSpan({ cls: "mle-sim-tooltip-value", text: Number.isFinite(value) ? `${formatNumber(value, format).text}${unit(items[index].unit || graph.yUnit)}` : t("sim.notCalculable") });
			if (this.drawable(value) && hover && value >= layout.y.min && value <= layout.y.max) {
				const dot = hover.createSvg("circle", { cls: ["mle-sim-marker", "is-hover"], attr: { cx: at, cy: this.py(value), r: 4 } });
				dot.style.setProperty("--mle-sim-color", items[index].color);
			}
		});
		if (reference?.expr) {
			const row = tooltip.createDiv({ cls: "mle-sim-tooltip-row is-reference" });
			row.createSpan({ cls: "mle-sim-tooltip-name", text: reference.label || t("sim.reference") });
			row.createSpan({ cls: "mle-sim-tooltip-value", text: formatNumber(model.referenceAt(x), format).text });
		}
		model.limitValues().forEach((result, index) => {
			if (!result) {
				return;
			}
			const row = tooltip.createDiv({ cls: "mle-sim-tooltip-row is-limit" });
			swatch(row, { ...limits[index], type: "line" });
			row.createSpan({ cls: "mle-sim-tooltip-name", text: limitLabel(limits[index], index) });
			row.createSpan({ cls: "mle-sim-tooltip-value", text: result.issue ? t("sim.notCalculable") : `${formatNumber(result.value, format).text}${unit(graph.yUnit)}` });
		});
		tooltip.addClass("is-visible");
		const width = tooltip.offsetWidth;
		const left = at + 12 + width > layout.width ? at - width - 12 : at + 12;
		tooltip.style.left = `${Math.max(0, left)}px`;
		tooltip.style.top = `${layout.top + 4}px`;
	}

	private hideTooltip() {
		this.hover?.empty();
		this.tooltip.removeClass("is-visible");
	}

	// ---------------------------------------------------------------- zoom

	private isZoomed(): boolean {
		return this.zoom.x1 - this.zoom.x0 < 1 || this.zoom.y1 - this.zoom.y0 < 1;
	}

	private zoomBy(factor: number, x: number, y: number) {
		const { x0, x1, y0, y1 } = this.zoom;
		const width = Math.min(1, Math.max(1e-4, (x1 - x0) * factor));
		const height = Math.min(1, Math.max(1e-4, (y1 - y0) * factor));
		const cx = x0 + (x1 - x0) * x;
		const cy = y0 + (y1 - y0) * y;
		this.setZoom({ x0: cx - width * x, x1: cx + width * (1 - x), y0: cy - height * y, y1: cy + height * (1 - y) });
	}

	private setZoom(zoom: typeof FULL) {
		const fit = (low: number, high: number): [number, number] => {
			const span = Math.min(1, high - low);
			const start = Math.min(1 - span, Math.max(0, low));
			return [start, start + span];
		};
		const [x0, x1] = fit(zoom.x0, zoom.x1);
		const [y0, y1] = fit(zoom.y0, zoom.y1);
		this.zoom = { x0, x1, y0, y1 };
		this.resetButton?.toggleClass("is-hidden", !this.isZoomed());
		this.svg.toggleClass("is-zoomed", this.isZoomed());
		this.hideTooltip();
		this.draw();
	}

	// ---------------------------------------------------------------- export

	// The graph as a file of its own: the theme's colours written into it, with title and legend.
	exportSvg(): { text: string; width: number; height: number } | null {
		if (!this.layout) {
			this.draw();
		}
		const layout = this.layout;
		if (!layout) {
			return null;
		}
		const { config } = this.hooks.model;
		const copy = this.svg.cloneNode(true) as SVGSVGElement;
		const from = [this.svg, ...Array.from(this.svg.querySelectorAll<SVGElement>("*"))];
		const to = [copy, ...Array.from(copy.querySelectorAll<SVGElement>("*"))];
		from.forEach((element, index) => {
			const style = element.win.getComputedStyle(element);
			for (const property of ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "fill-opacity", "font-size", "font-weight", "font-family", "text-anchor"]) {
				const value = style.getPropertyValue(property);
				if (value) {
					to[index].setAttribute(property, value);
				}
			}
			to[index].removeAttribute("class");
			to[index].removeAttribute("style");
		});
		const hover = from.indexOf(this.hover as SVGGElement);
		if (hover >= 0) {
			to[hover].remove();
		}
		const style = this.svg.win.getComputedStyle(this.el);
		const ink = style.color;
		const font = style.fontFamily;
		const shown = config.items.map((item, index) => ({ item, index })).filter(({ index }) => !this.hidden.has(index));
		const legend = shown.length > 1;
		const head = (config.title ? 24 : 0) + (legend ? 20 : 0);
		const height = layout.height + head;
		const box = this.svg.createSvg("svg");
		box.remove();
		box.setAttribute("xmlns", "http://www.w3.org/2000/svg");
		box.setAttrs({ width: String(layout.width), height: String(height), viewBox: `0 0 ${layout.width} ${height}` });
		const background = style.getPropertyValue("--background-primary").trim() || "#ffffff";
		box.createSvg("rect", { attr: { width: layout.width, height, fill: background } });
		if (config.title) {
			svgText(box, config.title, { x: layout.left, y: 18, "font-size": "14", "font-weight": "600", "font-family": font, fill: ink });
		}
		if (legend) {
			let x = layout.left;
			const y = (config.title ? 24 : 0) + 12;
			for (const { item, index } of shown) {
				const label = this.hooks.itemLabel(item, index);
				const probe = this.svg.createSvg("g");
				probe.style.color = item.color;
				const color = probe.win.getComputedStyle(probe).color;
				probe.remove();
				box.createSvg("line", { attr: { x1: x, x2: x + 18, y1: y - 4, y2: y - 4, stroke: color, "stroke-width": 2.5, "stroke-dasharray": DASHES[item.lineStyle] || "none" } });
				svgText(box, label, { x: x + 23, y, "font-size": "12", "font-family": font, fill: ink });
				x += 40 + Array.from(label).reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 12 : 7), 0);
			}
		}
		const body = box.createSvg("g", { attr: { transform: `translate(0 ${head})` } });
		Array.from(copy.childNodes).forEach((node) => body.appendChild(node));
		return { text: new XMLSerializer().serializeToString(box), width: layout.width, height };
	}

	async exportPng(): Promise<ArrayBuffer | null> {
		const svg = this.exportSvg();
		if (!svg) {
			return null;
		}
		const image = new Image();
		image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.text)}`;
		await image.decode();
		const scale = 2;
		const canvas = createEl("canvas");
		canvas.width = svg.width * scale;
		canvas.height = svg.height * scale;
		const context = canvas.getContext("2d");
		if (!context) {
			return null;
		}
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
		return blob ? blob.arrayBuffer() : null;
	}

	// The horizontal values of the curves as drawn, for the data export.
	exportPositions(): number[] {
		const all = new Set<number>();
		for (const curve of this.curves) {
			for (const point of curve) {
				all.add(point.x);
			}
		}
		return [...all].sort((a, b) => a - b);
	}
}

const round = (value: number) => Math.round(value * 100) / 100;

function axisTitle(label: string, rawUnit: string): string {
	const unit = unitText(rawUnit);
	return label && unit ? `${label} [${unit}]` : label || (unit ? `[${unit}]` : "");
}

function svgText(parent: SVGElement, text: string, attr: Record<string, string | number>) {
	const element = parent.createSvg("text", { attr });
	element.textContent = text;
}

function swatch(parent: HTMLElement, item: Pick<SimItem, "type" | "lineStyle" | "color">) {
	const mark = parent.createSpan({ cls: `mle-sim-swatch is-${item.type} is-${item.lineStyle}` });
	mark.style.setProperty("--mle-sim-color", item.color);
}
