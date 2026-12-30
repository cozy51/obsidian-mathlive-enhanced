// Everything the plugin saves in its data.json: settings, favorites and the user's templates.
// Formulas and simulations themselves are never stored here: they stay as text in the notes.

import type { LanguageSetting } from "./i18n";
import type { Favorite } from "./favorites/store";
import type { UserTemplate } from "./templates/store";
import type { UserSimulation } from "./simulation/templates";
import type { CalcDisplay } from "./calc/calc-block";
import type { RoundingMode } from "./calc/format";

export type InsertMode = "auto" | "inline" | "block";
export type EditorView = "gui" | "latex" | "both";
export type LivePreviewMode = "widgets" | "rendered";
export type ClickTrigger = "click" | "dblclick" | "mod-click" | "off";
export type KeyboardPolicy = "auto" | "manual" | "sandboxed";
export type FavoriteSort = "manual" | "frequent" | "recent" | "name";

export interface PluginSettings {
	// Data layout version, for migrations.
	dataVersion: number;

	// General
	language: LanguageSetting;
	showRibbonIcon: boolean;
	defaultInsertMode: InsertMode;
	showContextMenu: boolean;

	// Editor window
	editorView: EditorView;
	showToolbar: boolean;
	showPreview: boolean;
	confirmOnCancel: boolean;
	rememberWindowSize: boolean;
	rememberViewSettings: boolean;
	windowWidth: number;
	windowHeight: number;
	// The editor window was widened to (nearly) the whole screen.
	windowMaximized: boolean;
	// The formula's size in the editor window, in px.
	editorFontSize: number;
	// The toolbar tab used last, and how often each toolbar button was used ("Frequently used").
	lastToolbarTab: string;
	paletteUsage: Record<string, number>;

	// Live Preview: MathLive editors in place of formulas, or Obsidian's drawing with a click.
	livePreviewMode: LivePreviewMode;
	enableInlineMathWidgets: boolean;
	enableBlockMathWidgets: boolean;
	immediateInlineUpdate: boolean;
	arrowKeyNavigation: boolean;
	editOnlyAtCursor: boolean;

	// Appearance
	widgetFontScale: number;
	compactToolbar: boolean;

	// Math keyboard
	keyboardPolicy: KeyboardPolicy;
	showKeyboardOnOpen: boolean;
	useJapaneseKeyboardLayouts: boolean;

	// Clicks on formulas
	livePreviewClick: ClickTrigger;
	sourceModeClick: ClickTrigger;
	readingModeClick: ClickTrigger;

	// Favorites
	favorites: Favorite[];
	favoriteSort: FavoriteSort;
	recentLimit: number;

	// Templates
	userTemplates: UserTemplate[];
	hiddenBuiltinTemplates: string[];
	showBuiltinTemplates: boolean;
	userSimulations: UserSimulation[];

	// Calculation: what a formula with a calculation shows in the note, and how results are rounded.
	calcDisplay: CalcDisplay;
	calcAlign: "center" | "left";
	calcRounding: RoundingMode;
	calcSignificantDigits: number;
	calcDecimalPlaces: number;

	// Formula recognition (optional; a recognizer that runs on this computer)
	enableLocalRecognition: boolean;
	localRecognitionUrl: string;

	// Advanced
	shorthandPreset: boolean;
	shorthands: string;
	shorthandsInSource: "auto" | "on" | "off";
	disableWhenOriginalEnabled: boolean;
	debugLogging: boolean;
	conflictNoticeShown: boolean;
}

export const DATA_VERSION = 1;

export const DEFAULT_SETTINGS: PluginSettings = {
	dataVersion: DATA_VERSION,

	language: "auto",
	showRibbonIcon: true,
	defaultInsertMode: "auto",
	showContextMenu: true,

	editorView: "both",
	showToolbar: true,
	showPreview: false,
	confirmOnCancel: true,
	rememberWindowSize: true,
	rememberViewSettings: true,
	windowWidth: 0,
	windowHeight: 0,
	windowMaximized: false,
	editorFontSize: 24,
	lastToolbarTab: "frequent",
	paletteUsage: {},

	livePreviewMode: "widgets",
	enableInlineMathWidgets: true,
	enableBlockMathWidgets: true,
	immediateInlineUpdate: true,
	arrowKeyNavigation: true,
	editOnlyAtCursor: false,

	widgetFontScale: 100,
	compactToolbar: false,

	keyboardPolicy: "manual",
	showKeyboardOnOpen: false,
	useJapaneseKeyboardLayouts: true,

	livePreviewClick: "dblclick",
	sourceModeClick: "mod-click",
	readingModeClick: "dblclick",

	favorites: [],
	favoriteSort: "manual",
	recentLimit: 8,

	userTemplates: [],
	hiddenBuiltinTemplates: [],
	showBuiltinTemplates: true,
	userSimulations: [],

	calcDisplay: "full",
	calcAlign: "center",
	calcRounding: "significant",
	calcSignificantDigits: 4,
	calcDecimalPlaces: 2,

	enableLocalRecognition: false,
	localRecognitionUrl: "http://localhost:8502",

	shorthandPreset: false,
	shorthands: "",
	shorthandsInSource: "auto",
	disableWhenOriginalEnabled: true,
	debugLogging: false,
	conflictNoticeShown: false,
};

const LIMITS: Partial<Record<keyof PluginSettings, [number, number]>> = {
	windowWidth: [0, 4000],
	windowHeight: [0, 3000],
	editorFontSize: [12, 64],
	widgetFontScale: [70, 200],
	recentLimit: [0, 30],
	calcSignificantDigits: [1, 15],
	calcDecimalPlaces: [0, 10],
};

const CHOICES: Partial<Record<keyof PluginSettings, readonly string[]>> = {
	calcDisplay: ["formula", "result", "full"],
	calcAlign: ["center", "left"],
	calcRounding: ["significant", "decimals"],
};

// Saved data from this or an older version, made whole: unknown keys dropped, wrong types and
// out-of-range numbers replaced by defaults. Never throws, so broken data can't stop the plugin.
export function normalizeSettings(saved: unknown): PluginSettings {
	const result: PluginSettings = structuredCloneSafe(DEFAULT_SETTINGS);
	if (!saved || typeof saved !== "object") {
		return result;
	}
	const data = saved as Record<string, unknown>;
	for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof PluginSettings)[]) {
		if (!(key in data)) {
			continue;
		}
		const value = data[key];
		const fallback = DEFAULT_SETTINGS[key];
		if (Array.isArray(fallback)) {
			if (Array.isArray(value)) {
				(result as unknown as Record<string, unknown>)[key] = value;
			}
			continue;
		}
		if (typeof value !== typeof fallback) {
			continue;
		}
		if (typeof fallback === "object" && (value === null || Array.isArray(value))) {
			continue;
		}
		const choices = CHOICES[key];
		if (choices && !choices.includes(value as string)) {
			continue;
		}
		if (typeof value === "number") {
			const limits = LIMITS[key];
			if (!Number.isFinite(value) || (limits && (value < limits[0] || value > limits[1]))) {
				continue;
			}
		}
		(result as unknown as Record<string, unknown>)[key] = value;
	}
	result.dataVersion = DATA_VERSION;
	return result;
}

function structuredCloneSafe<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

// The original MathLive plugin's settings that mean the same here. Its account, scanner and phone
// settings have no counterpart and are left out on purpose.
export const ORIGINAL_PLUGIN_ID = "mathlive";

export function settingsFromOriginal(original: unknown): Partial<PluginSettings> {
	if (!original || typeof original !== "object") {
		return {};
	}
	const data = original as Record<string, unknown>;
	const result: Partial<PluginSettings> = {};
	const copyBoolean = (from: string, to: keyof PluginSettings) => {
		if (typeof data[from] === "boolean") {
			(result as Record<string, unknown>)[to] = data[from];
		}
	};
	copyBoolean("enableInlineMathWidgets", "enableInlineMathWidgets");
	copyBoolean("enableBlockMathWidgets", "enableBlockMathWidgets");
	copyBoolean("immediateInlineUpdate", "immediateInlineUpdate");
	copyBoolean("arrowKeyNavigation", "arrowKeyNavigation");
	copyBoolean("editOnlyAtCursor", "editOnlyAtCursor");
	copyBoolean("shorthandPreset", "shorthandPreset");
	if (typeof data.shorthands === "string") {
		result.shorthands = data.shorthands;
	}
	if (data.shorthandsInSource === "auto" || data.shorthandsInSource === "on" || data.shorthandsInSource === "off") {
		result.shorthandsInSource = data.shorthandsInSource;
	}
	if (data.enableInlineEditorMode === false) {
		result.livePreviewMode = "rendered";
	}
	return result;
}
