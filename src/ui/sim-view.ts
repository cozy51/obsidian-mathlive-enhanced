// One simulation on screen: title, formula, controls, results, graph and animation, kept in step.
// Used by the blocks in notes and by the editor window's preview. The view owns every listener,
// frame and observer it starts, and destroy() ends them all.
//
// Changes are drawn once per frame, and only the parts they reach.

import { setIcon, setTooltip } from "obsidian";
import { t } from "../i18n";
import { formatNumber, type NumberFormat } from "../calc/format";
import { createStaticMath, type StaticMath } from "../mathlive/shared";
import { constantValue, parseSimulation, type SimConfig, type SimProblem, type SimVariable, tidy } from "../simulation/config";
import { type ItemResult, percentText, SimulationModel } from "../simulation/model";
import { toCsv } from "../simulation/plot";
import { SimGraphView } from "./sim-graph";
import { formulaIssueText, itemLabel, numberIssueText, problemText, unitText } from "./sim-text";

export interface SimViewState {
	values: Map<string, number>;
	collapsed: boolean;
	// Whether the formulas are folded; left out: as the definition says.
	formulaCollapsed?: boolean;
}

export interface SimViewHooks {
	format(): NumberFormat;
	onEdit?(): void;
	onMenu?(anchor: HTMLElement, event: MouseEvent): void;
}

const SPEEDS = [0.25, 0.5, 1, 2, 4];
// MathLive lays a formula out in a few milliseconds: often enough to read while it moves.
const MATH_INTERVAL = 80;
// Presets, reset and the like move there instead of jumping, so the eye can follow.
const GLIDE_TIME = 260;
// Whole ticks of a logarithmic slider, whose real steps depend on the value.
const LOG_TICKS = 1000;

interface Control {
	variable: SimVariable;
	slider: HTMLInputElement | null;
	input: HTMLInputElement | null;
	output: HTMLElement | null;
	// The name of the current value, for a variable with named presets.
	name: HTMLElement | null;
	presets: { el: HTMLElement; value: number }[];
}

interface ResultCells {
	value: HTMLElement;
	// What the result means.
	level?: HTMLElement;
	error?: HTMLElement;
	relativeError?: HTMLElement;
	achievementRate?: HTMLElement;
}

export class SimulationView {
	private config!: SimConfig;
	private model: SimulationModel | null = null;
	private graph: SimGraphView | null = null;
	private graphParent: HTMLElement | null = null;
	private controls: Control[] = [];
	private substitutions: { index: number; math: StaticMath }[] = [];
	private cells: ResultCells[] = [];
	private referenceCell: HTMLElement | null = null;
	private playButton: HTMLElement | null = null;
	private bodyEl: HTMLElement | null = null;
	private collapsed = false;
	private formulaCollapsed = false;
	private frame: number | null = null;
	private changed = new Set<string>();
	private lastMath = 0;
	private mathTimer: number | null = null;
	private glide: { frame: number; targets: [string, number][] } | null = null;
	private player: { variable: string; speed: number; loop: boolean; duration: number; position: number; before: number | null; frame: number | null; last: number } | null = null;

	constructor(
		private readonly el: HTMLElement,
		private readonly hooks: SimViewHooks
	) {
		el.addClass("mle-sim");
	}

	// Builds the simulation from its YAML, with the values and folding of an earlier view if given.
	load(source: string, state?: SimViewState) {
		this.clear();
		this.config = parseSimulation(source);
		const { config } = this;
		this.collapsed = state?.collapsed ?? config.collapsed;
		this.formulaCollapsed = state?.formulaCollapsed ?? config.display.formulaCollapsed;
		if (config.problems.some((problem) => problem.fatal)) {
			this.header();
			this.problems(this.el, config.problems);
			return;
		}
		this.model = new SimulationModel(config);
		for (const [key, value] of state?.values ?? []) {
			const variable = config.variables.find((each) => each.key === key);
			if (variable) {
				this.model.set(variable.name, value);
			}
		}
		this.header();
		this.bodyEl = this.el.createDiv({ cls: "mle-sim-body" });
		this.build(this.bodyEl);
		this.applyCollapsed();
	}

	get problemsFound(): SimProblem[] {
		return this.config?.problems ?? [];
	}

	get title(): string {
		return this.config?.title ?? "";
	}

	get hasGraph(): boolean {
		return this.graph !== null || this.graphParent !== null;
	}

	get canSaveDefaults(): boolean {
		this.endGlide();
		return this.model !== null && !this.model.isAtDefaults();
	}

	state(): SimViewState {
		this.endGlide();
		const values = new Map<string, number>();
		for (const variable of this.config?.variables ?? []) {
			values.set(variable.key, tidy(this.model?.get(variable.name) ?? variable.default));
		}
		return { values, collapsed: this.collapsed, formulaCollapsed: this.formulaCollapsed };
	}

	destroy() {
		this.clear();
		this.el.removeClass("mle-sim");
	}

	private clear() {
		this.stopFrames();
		this.graph?.destroy();
		this.graph = null;
		this.graphParent = null;
		this.model = null;
		this.controls = [];
		this.substitutions = [];
		this.cells = [];
		this.referenceCell = null;
		this.playButton = null;
		this.bodyEl = null;
		this.changed.clear();
		this.el.empty();
	}

	private stopFrames() {
		const { win } = this.el;
		if (this.frame !== null) {
			win.cancelAnimationFrame(this.frame);
			this.frame = null;
		}
		if (this.mathTimer !== null) {
			win.clearTimeout(this.mathTimer);
			this.mathTimer = null;
		}
		if (this.glide) {
			win.cancelAnimationFrame(this.glide.frame);
			this.glide = null;
		}
		if (this.player?.frame) {
			win.cancelAnimationFrame(this.player.frame);
		}
		this.player = null;
	}

	// ---------------------------------------------------------------- building

	private header() {
		const { config } = this;
		const header = this.el.createDiv({ cls: "mle-sim-header" });
		const fold = header.createEl("button", { cls: "clickable-icon mle-sim-fold", attr: { type: "button", "aria-label": t("sim.fold") } });
		setIcon(fold, "chevron-down");
		fold.addEventListener("click", () => {
			this.collapsed = !this.collapsed;
			this.applyCollapsed();
		});
		header.createDiv({ cls: "mle-sim-title", text: config.display.title ? config.title || t("sim.untitled") : "" });
		const actions = header.createDiv({ cls: "mle-sim-actions" });
		if (this.hooks.onEdit) {
			this.iconButton(actions, "pencil", t("sim.edit"), () => this.hooks.onEdit?.()).addClass("mle-sim-edit");
		}
		if (this.hooks.onMenu) {
			const more = this.iconButton(actions, "more-horizontal", t("sim.more"), (event) => this.hooks.onMenu?.(more, event));
			more.addClass("mle-sim-more");
		}
	}

	private applyCollapsed() {
		this.el.toggleClass("is-collapsed", this.collapsed);
		this.el.querySelector(".mle-sim-fold")?.setAttribute("aria-expanded", this.collapsed ? "false" : "true");
		if (this.collapsed) {
			this.pause();
		} else {
			this.refreshAll();
		}
	}

	private iconButton(parent: HTMLElement, icon: string, label: string, run: (event: MouseEvent) => void): HTMLElement {
		const button = parent.createEl("button", { cls: "clickable-icon mle-sim-button", attr: { type: "button", "aria-label": label } });
		setIcon(button, icon);
		setTooltip(button, label);
		button.addEventListener("click", run);
		return button;
	}

	private problems(parent: HTMLElement, problems: SimProblem[]) {
		if (problems.length === 0) {
			return;
		}
		const errors = problems.some((problem) => problem.severity === "error");
		const box = parent.createDiv({ cls: `mle-sim-problems ${errors ? "is-error" : "is-warning"}`, attr: { role: "alert" } });
		if (errors) {
			box.createDiv({ cls: "mle-sim-problems-title", text: problems.some((problem) => problem.fatal) ? t("sim.error.yamlTitle") : t("sim.error.title") });
		}
		const list = box.createEl("ul");
		for (const problem of problems.slice(0, 12)) {
			list.createEl("li", { text: problemText(problem) });
		}
	}

	private build(body: HTMLElement) {
		const { config } = this;
		const model = this.model as SimulationModel;
		const { display } = config;
		this.problems(body, config.problems);
		if (display.description && config.description) {
			body.createDiv({ cls: "mle-sim-description", text: config.description });
		}
		if (display.formula || display.substitution) {
			this.formulas(body);
		}
		const main = body.createDiv({ cls: "mle-sim-main" });
		const side = main.createDiv({ cls: "mle-sim-side" });
		if (display.controls && config.variables.length > 0) {
			const controls = side.createDiv({ cls: "mle-sim-controls" });
			for (const variable of config.variables) {
				this.control(controls, variable);
			}
		}
		if (config.variables.length > 0 && ((display.animation && config.animation) || display.reset)) {
			this.playback(side);
		}
		if (display.result || (display.reference && config.reference)) {
			this.results(side);
		}
		if (config.graph.enabled && display.graph && config.items.some((item) => item.expr)) {
			this.graphParent = main.createDiv({ cls: "mle-sim-graph-pane" });
		}
		main.toggleClass("has-side", side.childElementCount > 0);
		main.toggleClass("has-graph", this.graphParent !== null);
		if (side.childElementCount === 0) {
			side.remove();
		}
		if (display.controls) {
			model.config.variables.forEach((variable) => this.changed.add(variable.name));
		}
	}

	private label(index: number): string {
		const { items, title } = this.config;
		return itemLabel(items[index], index, title, items.length);
	}

	private formulas(parent: HTMLElement) {
		const model = this.model as SimulationModel;
		const { display, items } = this.config;
		if (!items.some((item) => item.source)) {
			return;
		}
		const area = parent.createDiv({ cls: "mle-sim-formula-area" });
		const fold = area.createEl("button", { cls: "clickable-icon mle-sim-formula-fold", attr: { type: "button", "aria-label": t("sim.foldFormula") } });
		setIcon(fold.createSpan({ cls: "mle-sim-formula-fold-icon" }), "chevron-down");
		fold.createSpan({ cls: "mle-sim-formula-fold-text", text: t("sim.show.formula") });
		const apply = () => {
			area.toggleClass("is-folded", this.formulaCollapsed);
			fold.setAttr("aria-expanded", this.formulaCollapsed ? "false" : "true");
		};
		fold.addEventListener("click", () => {
			this.formulaCollapsed = !this.formulaCollapsed;
			apply();
			this.scheduleMath();
		});
		apply();
		const list = area.createDiv({ cls: "mle-sim-formulas" });
		items.forEach((item, index) => {
			if (!item.source) {
				return;
			}
			const row = list.createDiv({ cls: "mle-sim-formula" });
			if (items.length > 1) {
				const name = row.createDiv({ cls: "mle-sim-formula-label" });
				name.createSpan({ cls: `mle-sim-swatch is-${item.type} is-${item.lineStyle}` }).style.setProperty("--mle-sim-color", item.color);
				name.createSpan({ text: this.label(index) });
			}
			const math = row.createDiv({ cls: "mle-sim-formula-math" });
			if (!item.expr) {
				math.createEl("code", { text: item.source });
				if (item.issue) {
					math.createDiv({ cls: "mle-sim-formula-issue", text: formulaIssueText(item.issue) });
				}
				return;
			}
			if (display.formula) {
				createStaticMath(math, "mle-sim-math").set(model.formulaLatex(item));
			}
			if (display.substitution && this.config.variables.length > 0) {
				this.substitutions.push({ index, math: createStaticMath(math, "mle-sim-math mle-sim-substitution") });
			}
		});
	}

	// ---- controls

	private control(parent: HTMLElement, variable: SimVariable) {
		const { config } = this;
		const row = parent.createDiv({ cls: "mle-sim-control", attr: { "data-variable": variable.key } });
		const head = row.createDiv({ cls: "mle-sim-control-head" });
		const name = head.createDiv({ cls: "mle-sim-control-name" });
		if (variable.label) {
			name.createSpan({ cls: "mle-sim-control-label", text: variable.label });
		}
		if (variable.label !== variable.key) {
			name.createSpan({ cls: "mle-sim-symbol", text: variable.name.replace("_", "") });
		}
		if (config.graph.enabled && config.variables.length > 1 && config.graph.x === variable.name) {
			name.createSpan({ cls: "mle-sim-badge", text: t("sim.axisBadge") });
		}
		const title = `${variable.label || variable.key}${variable.unit ? ` [${variable.unit}]` : ""}`;
		const value = head.createDiv({ cls: "mle-sim-control-value" });
		const control: Control = { variable, slider: null, input: null, output: null, name: null, presets: [] };
		if (variable.presetLabels.some(Boolean)) {
			value.addClass("has-names");
			// Full-width letters take twice the room.
			const width = (text: string) => Array.from(text).reduce((sum, letter) => sum + (letter > "\u2e7f" ? 2 : 1), 0);
			const longest = variable.presetLabels.reduce((a, b) => (width(b) > width(a) ? b : a));
			control.name = value.createSpan({ cls: "mle-sim-preset-name", attr: { "data-longest": longest } }).createSpan();
		}
		if (variable.control === "slider") {
			control.output = value.createSpan({ cls: "mle-sim-output" });
		} else {
			control.input = this.valueInput(value, variable, title);
		}
		if (variable.unit) {
			value.createSpan({ cls: "mle-sim-unit", text: unitText(variable.unit) });
		}
		if (variable.control !== "input") {
			control.slider = this.slider(row, variable, title);
		}
		if (config.display.presets && variable.presets.length > 0) {
			const presets = row.createDiv({ cls: "mle-sim-presets" });
			variable.presets.forEach((preset, index) => {
				const button = presets.createEl("button", { cls: "mle-sim-preset", attr: { type: "button" } });
				const label = variable.presetLabels[index];
				if (label) {
					button.createSpan({ cls: "mle-sim-preset-label", text: label, attr: { title: label } });
				}
				button.createSpan({ text: this.model?.valueText(variable.name, preset) ?? "" });
				button.addEventListener("click", () => this.glideTo([[variable.name, preset]]));
				control.presets.push({ el: button, value: preset });
			});
		}
		this.controls.push(control);
	}

	private valueInput(parent: HTMLElement, variable: SimVariable, title: string): HTMLInputElement {
		// A text box, not type=number: 1e6, 1,000 and full-width digits can be typed.
		const input = parent.createEl("input", { cls: "mle-sim-input", attr: { type: "text", inputmode: "decimal", autocomplete: "off", spellcheck: "false", "aria-label": title } });
		const commit = () => {
			const value = constantValue(input.value.normalize("NFKC"));
			input.toggleClass("is-invalid", false);
			if (value !== null) {
				this.setValue(variable.name, value, true);
			}
			input.value = this.model?.valueText(variable.name) ?? "";
		};
		input.addEventListener("focus", () => input.select());
		input.addEventListener("input", () => input.toggleClass("is-invalid", constantValue(input.value.normalize("NFKC")) === null));
		input.addEventListener("change", commit);
		input.addEventListener("blur", commit);
		input.addEventListener("keydown", (event) => {
			if (event.isComposing) {
				return;
			}
			if (event.key === "Enter") {
				event.preventDefault();
				commit();
				input.select();
			} else if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				input.value = this.model?.valueText(variable.name) ?? "";
				input.blur();
			} else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
				event.preventDefault();
				this.nudge(variable, event.key === "ArrowUp" ? 1 : -1);
				input.value = this.model?.valueText(variable.name) ?? "";
			}
		});
		return input;
	}

	private slider(parent: HTMLElement, variable: SimVariable, title: string): HTMLInputElement {
		const logarithmic = variable.scale === "logarithmic";
		const slider = parent.createEl("input", { cls: "mle-sim-slider", attr: { type: "range", "aria-label": title } });
		// A slider counts steps, so its positions are whole numbers without rounding noise.
		const choices = this.model?.choiceCount(variable.name) ?? null;
		const steps = choices !== null ? Math.max(1, choices - 1) : logarithmic ? LOG_TICKS : Math.min(1e6, Math.max(1, Math.round((variable.max - variable.min) / variable.step)));
		slider.min = "0";
		slider.max = String(steps);
		slider.step = "1";
		slider.addEventListener("input", () => {
			const model = this.model;
			if (model) {
				this.setValue(variable.name, model.valueAt(variable.name, Number(slider.value) / steps), true);
			}
		});
		slider.addEventListener("keydown", (event) => {
			const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
			if (direction !== 0) {
				event.preventDefault();
				this.nudge(variable, direction);
			}
		});
		return slider;
	}

	// One step up or down: the variable's step, or about 1 % of the way on a logarithmic scale.
	private nudge(variable: SimVariable, direction: 1 | -1) {
		const model = this.model;
		if (!model) {
			return;
		}
		const value = model.get(variable.name);
		const choices = model.choiceCount(variable.name);
		if (choices !== null) {
			this.setValue(variable.name, model.valueAt(variable.name, model.position(variable.name) + direction / Math.max(1, choices - 1)), true);
			return;
		}
		let next = tidy(value + direction * variable.step);
		if (variable.scale === "logarithmic") {
			const moved = model.valueAt(variable.name, model.position(variable.name) + direction / 100);
			next = variable.integer && Math.abs(moved - value) < 1 ? value + direction : moved;
		}
		this.setValue(variable.name, next, true);
	}

	private setValue(name: string, value: number, manual: boolean) {
		this.endGlide();
		this.move(name, value, manual);
	}

	// Moves variables to new values in a short, slowing motion.
	private glideTo(targets: [string, number][]) {
		this.endGlide();
		const { model } = this;
		const { win } = this.el;
		if (!model || this.playing || win.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			targets.forEach(([name, value]) => this.move(name, value, true));
			return;
		}
		const from = targets.map(([name]) => model.position(name));
		const to = targets.map(([name, value]) => model.position(name, value));
		const start = win.performance.now();
		const step = (now: number) => {
			const share = Math.min(1, Math.max(0, (now - start) / GLIDE_TIME));
			if (share >= 1 || !this.glide) {
				this.endGlide();
				return;
			}
			const eased = 1 - Math.pow(1 - share, 3);
			targets.forEach(([name], index) => this.move(name, model.valueAt(name, from[index] + (to[index] - from[index]) * eased, false), true));
			this.glide.frame = win.requestAnimationFrame(step);
		};
		this.glide = { targets, frame: win.requestAnimationFrame(step) };
	}

	// Puts the values where they were going: anything else that reads or sets them comes after.
	private endGlide() {
		const { glide } = this;
		if (glide) {
			this.glide = null;
			this.el.win.cancelAnimationFrame(glide.frame);
			glide.targets.forEach(([name, value]) => this.move(name, value, true));
		}
	}

	private move(name: string, value: number, manual: boolean) {
		const model = this.model;
		if (!model) {
			return;
		}
		const before = model.get(name);
		model.set(name, value);
		if (manual && this.player?.variable === name) {
			// The animation goes on from where the slider was put.
			this.player.position = model.position(name);
		}
		if (model.get(name) !== before) {
			this.changed.add(name);
			this.schedule();
		}
	}

	// ---- animation

	private playback(parent: HTMLElement) {
		const { config } = this;
		const bar = parent.createDiv({ cls: "mle-sim-playback" });
		const { animation } = config;
		if (animation && config.display.animation) {
			this.player = { variable: animation.variable, speed: animation.speed, loop: animation.loop, duration: animation.duration, position: 0, before: null, frame: null, last: 0 };
			this.playButton = this.iconButton(bar, "play", t("sim.play"), () => (this.player?.frame ? this.pause() : this.play()));
			this.playButton.addClass("mle-sim-play");
			this.iconButton(bar, "square", t("sim.stop"), () => this.stop()).addClass("mle-sim-stop");
			const loop = this.iconButton(bar, "repeat", t("sim.loop"), () => {
				if (this.player) {
					this.player.loop = !this.player.loop;
					loop.toggleClass("is-active", this.player.loop);
					loop.setAttr("aria-pressed", this.player.loop ? "true" : "false");
				}
			});
			loop.addClass("mle-sim-loop");
			loop.toggleClass("is-active", animation.loop);
			loop.setAttr("aria-pressed", animation.loop ? "true" : "false");
			const speeds = [...new Set([...SPEEDS, animation.speed])].sort((a, b) => a - b);
			const speed = bar.createEl("select", { cls: "dropdown mle-sim-select mle-sim-speed", attr: { "aria-label": t("sim.speed") } });
			setTooltip(speed, t("sim.speed"));
			for (const value of speeds) {
				speed.createEl("option", { text: `${value}×`, value: String(value) });
			}
			speed.value = String(animation.speed);
			speed.addEventListener("change", () => {
				if (this.player) {
					this.player.speed = Number(speed.value);
				}
			});
			if (config.variables.length > 1) {
				const target = bar.createEl("select", { cls: "dropdown mle-sim-select mle-sim-target", attr: { "aria-label": t("sim.animated") } });
				setTooltip(target, t("sim.animated"));
				for (const variable of config.variables) {
					target.createEl("option", { text: variable.label || variable.key, value: variable.name });
				}
				target.value = animation.variable;
				target.addEventListener("change", () => {
					const playing = Boolean(this.player?.frame);
					this.pause();
					if (this.player) {
						this.player.variable = target.value;
						this.player.before = null;
						if (playing) {
							this.play();
						}
					}
				});
			}
		}
		if (config.display.reset) {
			const reset = bar.createEl("button", { cls: "mle-sim-reset", attr: { type: "button" } });
			setIcon(reset.createSpan({ cls: "mle-sim-reset-icon" }), "rotate-ccw");
			reset.createSpan({ text: t("sim.reset") });
			reset.addEventListener("click", () => this.reset());
		}
	}

	get playing(): boolean {
		return Boolean(this.player?.frame);
	}

	play() {
		// A preset still on its way counts as reached.
		this.endGlide();
		const { player, model } = this;
		if (!player || !model || player.frame) {
			return;
		}
		player.before ??= model.get(player.variable);
		player.position = model.position(player.variable);
		if (player.position >= 1) {
			player.position = 0;
		}
		player.last = this.el.win.performance.now();
		player.frame = this.el.win.requestAnimationFrame(this.tick);
		this.showPlaying(true);
	}

	private tick = (now: number) => {
		const { player, model } = this;
		if (!player || !model) {
			return;
		}
		player.frame = null;
		// Removed from the note, or in a tab that isn't shown: nothing runs on out of sight.
		if (!this.el.isConnected || this.el.offsetParent === null) {
			this.showPlaying(false);
			return;
		}
		// A long gap (the window was hidden) isn't caught up.
		const elapsed = Math.min(100, Math.max(0, now - player.last));
		player.last = now;
		player.position += (elapsed * player.speed) / player.duration;
		let ended = false;
		if (player.position >= 1) {
			if (player.loop) {
				player.position %= 1;
			} else {
				player.position = 1;
				ended = true;
			}
		}
		this.setValue(player.variable, model.valueAt(player.variable, player.position, false), false);
		if (ended) {
			this.showPlaying(false);
			return;
		}
		player.frame = this.el.win.requestAnimationFrame(this.tick);
	};

	pause() {
		if (this.player?.frame) {
			this.el.win.cancelAnimationFrame(this.player.frame);
			this.player.frame = null;
			// Paused on one of the variable's own steps.
			const { variable, position } = this.player;
			this.setValue(variable, this.model?.valueAt(variable, position) ?? 0, false);
		}
		this.showPlaying(false);
	}

	// Ends the animation and puts the value back where it was before it.
	stop() {
		this.pause();
		if (this.player && this.player.before !== null) {
			this.setValue(this.player.variable, this.player.before, false);
			this.player.before = null;
		}
	}

	reset() {
		this.pause();
		if (this.player) {
			this.player.before = null;
		}
		this.glideTo(this.config.variables.map((variable) => [variable.name, variable.default]));
	}

	private showPlaying(playing: boolean) {
		const button = this.playButton;
		if (button && button.hasClass("is-playing") !== playing) {
			setIcon(button, playing ? "pause" : "play");
			const label = playing ? t("sim.pause") : t("sim.play");
			button.setAttr("aria-label", label);
			setTooltip(button, label);
			button.toggleClass("is-playing", playing);
		}
	}

	// ---- results

	private results(parent: HTMLElement) {
		const { display, items, reference } = this.config;
		const compare = reference !== null;
		const columns = {
			error: compare && display.error,
			relativeError: compare && display.relativeError,
			achievementRate: compare && display.achievementRate,
		};
		const box = parent.createDiv({ cls: "mle-sim-results" });
		if (display.result && items.length === 1) {
			// One formula: a list of its values.
			let level: HTMLElement | undefined;
			const row = (label: string, cls = "") => {
				const line = box.createDiv({ cls: `mle-sim-result-row ${cls}`.trim() });
				line.createSpan({ cls: "mle-sim-result-label", text: label });
				const levels = cls === "is-main" && this.config.levels.length > 0;
				const place = levels ? line.createDiv({ cls: "mle-sim-result-meaning" }) : line;
				const value = place.createSpan({ cls: "mle-sim-result-value" });
				if (levels) {
					level = place.createSpan({ cls: "mle-sim-level" });
				}
				return value;
			};
			const cells: ResultCells = { value: row(items[0].label || t("sim.result"), "is-main") };
			cells.level = level;
			if (reference && display.reference) {
				this.referenceCell = row(reference.label ? t("sim.referenceNamed", { name: reference.label }) : t("sim.reference"), "is-reference");
			}
			if (columns.error) {
				cells.error = row(t("sim.difference"), "is-difference");
			}
			if (columns.relativeError) {
				cells.relativeError = row(t("sim.relativeError"), "is-relative");
			}
			if (columns.achievementRate) {
				cells.achievementRate = row(t("sim.achievementRate"), "is-rate");
			}
			this.cells = [cells];
			return;
		}
		const table = box.createEl("table", { cls: "mle-sim-result-table" });
		if (display.result) {
			if (columns.error || columns.relativeError || columns.achievementRate) {
				const head = table.createEl("thead").createEl("tr");
				head.createEl("th");
				head.createEl("th", { text: t("sim.result") });
				for (const [key, label] of [["error", t("sim.difference")], ["relativeError", t("sim.relativeError")], ["achievementRate", t("sim.achievementRate")]] as const) {
					if (columns[key]) {
						head.createEl("th", { text: label });
					}
				}
			}
			const body = table.createEl("tbody");
			this.cells = items.map((item, index) => {
				const line = body.createEl("tr");
				const name = line.createEl("td", { cls: "mle-sim-result-label" });
				name.createSpan({ cls: `mle-sim-swatch is-${item.type} is-${item.lineStyle}` }).style.setProperty("--mle-sim-color", item.color);
				name.createSpan({ text: this.label(index) });
				const level = this.config.levels.length > 0 ? name.createSpan({ cls: "mle-sim-level" }) : undefined;
				const cell = () => line.createEl("td", { cls: "mle-sim-result-value" });
				return {
					value: cell(),
					level,
					error: columns.error ? cell() : undefined,
					relativeError: columns.relativeError ? cell() : undefined,
					achievementRate: columns.achievementRate ? cell() : undefined,
				};
			});
		}
		if (reference && display.reference) {
			const line = table.createEl("tfoot").createEl("tr");
			line.createEl("td", { cls: "mle-sim-result-label", text: reference.label ? t("sim.referenceNamed", { name: reference.label }) : t("sim.reference") });
			this.referenceCell = line.createEl("td", { cls: "mle-sim-result-value" });
		}
	}

	// ---------------------------------------------------------------- redrawing

	private schedule() {
		if (this.frame === null && !this.collapsed) {
			this.frame = this.el.win.requestAnimationFrame(() => {
				this.frame = null;
				this.refresh();
			});
		}
	}

	private refreshAll() {
		this.config?.variables.forEach((variable) => this.changed.add(variable.name));
		this.refresh();
		if (this.model && this.graphParent && !this.graph) {
			this.graph = new SimGraphView(this.graphParent, {
				model: this.model,
				format: () => this.format(),
				itemLabel: (_item, index) => this.label(index),
				onPick: this.config.display.controls ? (x) => this.pick(x) : undefined,
			});
		}
		this.graph?.draw();
	}

	// The point was dragged on the graph: the same as moving the slider there.
	private pick(x: number) {
		const { model } = this;
		const name = this.config.graph.x;
		if (model) {
			this.setValue(name, model.valueAt(name, model.position(name, x)), true);
		}
	}

	private format(): NumberFormat {
		return this.model?.numberFormat(this.hooks.format()) ?? this.hooks.format();
	}

	private refresh() {
		const { model } = this;
		if (!model) {
			return;
		}
		const changed = this.changed;
		this.changed = new Set();
		this.showControls(model);
		this.showResults(model.results());
		this.scheduleMath();
		const onlyPosition = changed.size === 1 && changed.has(this.config.graph.x) && !model.limitsMove;
		if (this.graph) {
			if (onlyPosition) {
				this.graph.drawMarkers();
			} else {
				this.graph.draw();
			}
		}
	}

	private showControls(model: SimulationModel) {
		for (const { variable, slider, input, output, name, presets } of this.controls) {
			const value = model.get(variable.name);
			const text = model.valueText(variable.name);
			const label = name ? model.presetLabel(variable.name) : "";
			if (name && name.textContent !== label) {
				name.setText(label);
			}
			if (slider) {
				slider.value = String(Math.round(model.position(variable.name) * Number(slider.max)));
				slider.setAttr("aria-valuetext", `${text}${variable.unit ? ` ${variable.unit}` : ""}${label ? ` ${label}` : ""}`);
				slider.style.setProperty("--mle-sim-share", String(model.position(variable.name)));
			}
			// Never under the typing cursor.
			if (input && input.doc.activeElement !== input) {
				input.value = text;
			}
			output?.setText(text);
			for (const preset of presets) {
				preset.el.toggleClass("is-active", preset.value === value);
			}
		}
	}

	private showResults(results: ItemResult[]) {
		const format = this.format();
		const number = (value: number, unit: string) => `${formatNumber(value, format).text}${unit ? ` ${unitText(unit)}` : ""}`;
		const cells = this.cells;
		results.forEach(({ item, result, error, relativeError, achievementRate, level }, index) => {
			const cell = cells[index];
			if (!cell) {
				return;
			}
			const issue = item.issue ? formulaIssueText(item.issue) : result?.issue ? numberIssueText(result.issue) : null;
			setCell(cell.value, issue ?? number(result?.value ?? Number.NaN, item.unit), issue !== null);
			cell.value.dataset.value = issue === null && result ? String(result.value) : "";
			if (cell.level) {
				const known = level === "unknown" ? null : level;
				setCell(cell.level, level === "unknown" ? t("sim.levelUnknown") : (level?.label ?? ""));
				// Without a colour of its own a judged result is plain: the usual green would say that all is well.
				cell.value.addClass("has-level");
				cell.level.toggleClass("has-level", Boolean(known?.color));
				for (const el of [cell.value, cell.level]) {
					el.style.setProperty("--mle-sim-level", known?.color || "var(--text-normal)");
				}
			}
			const share = (value: number) => (Number.isFinite(value) ? percentText(value) : "—");
			if (cell.error) {
				setCell(cell.error, Number.isFinite(error) ? number(error, item.unit) : "—");
			}
			if (cell.relativeError) {
				setCell(cell.relativeError, Number.isFinite(relativeError) ? `${formatNumber(relativeError * 100, { mode: "significant", digits: 4, thousands: this.config.display.thousandsSeparator }).text} %` : "—");
			}
			if (cell.achievementRate) {
				setCell(cell.achievementRate, share(achievementRate));
			}
		});
		if (this.referenceCell) {
			const { reference } = this.config;
			const value = results[0]?.reference;
			const issue = reference?.issue ? formulaIssueText(reference.issue) : value?.issue ? numberIssueText(value.issue) : null;
			setCell(this.referenceCell, issue ?? number(value?.value ?? Number.NaN, results[0]?.item.unit ?? ""), issue !== null);
		}
	}

	private scheduleMath() {
		// Folded formulas are brought up to date when they are opened.
		if (this.formulaCollapsed || this.substitutions.length === 0 || this.mathTimer !== null) {
			return;
		}
		const { win } = this.el;
		const wait = Math.max(0, this.lastMath + MATH_INTERVAL - win.performance.now());
		if (wait === 0) {
			this.showMath();
			return;
		}
		this.mathTimer = win.setTimeout(() => {
			this.mathTimer = null;
			this.showMath();
		}, wait);
	}

	private showMath() {
		const { model } = this;
		if (!model) {
			return;
		}
		this.lastMath = this.el.win.performance.now();
		for (const { index, math } of this.substitutions) {
			math.set(`=${model.substitution(this.config.items[index]) ?? ""}`);
		}
	}

	// ---------------------------------------------------------------- export

	exportSvg(): string | null {
		return this.graph?.exportSvg()?.text ?? null;
	}

	exportPng(): Promise<ArrayBuffer | null> {
		return this.graph?.exportPng() ?? Promise.resolve(null);
	}

	exportCsv(): string | null {
		const { model, graph } = this;
		if (!model || !graph) {
			return null;
		}
		const { config } = this;
		const named = (label: string, unit: string) => (unit ? `${label} [${unit}]` : label);
		const header = [named(config.graph.xLabel || config.graph.x, config.graph.xUnit), ...config.items.map((item, index) => named(this.label(index), item.unit || config.graph.yUnit))];
		const reference = Boolean(config.reference?.expr);
		if (reference) {
			header.push(config.reference?.label || t("sim.reference"));
		}
		return toCsv(header, graph.exportPositions().map((x) => [x, ...model.valuesAt(x), ...(reference ? [model.referenceAt(x)] : [])]));
	}
}

function setCell(cell: HTMLElement, text: string, issue = false) {
	if (cell.textContent !== text) {
		cell.setText(text);
	}
	cell.toggleClass("is-issue", issue);
}
