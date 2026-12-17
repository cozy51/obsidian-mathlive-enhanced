// What the plugin's windows need from the plugin, so they don't import main.ts.

import type { App } from "obsidian";
import type { FavoriteStore } from "./favorites/store";
import type { PluginSettings } from "./settings";
import type { FormulaTemplate, TemplateStore } from "./templates/store";
import type { NumberFormat } from "./calc/format";
import type { VariableHint } from "./calc/note-model";

export interface PluginHost {
	app: App;
	settings: PluginSettings;
	saveSettings(): Promise<void>;
	favorites: FavoriteStore;
	templates: TemplateStore;
	// Opens the template list to pick one; `onPick` gets a copy of its LaTeX.
	pickTemplate(onPick: (latex: string) => void): void;
	// Opens the favorites to pick one; `onPick` gets a copy of its LaTeX.
	pickFavorite(onPick: (latex: string) => void): void;
	// Asks for a name and saves the LaTeX as a favorite.
	addFavorite(latex: string): void;
	openHelp(): void;
	// Formula recognition on this computer, when it is set up in the settings.
	recognitionEnabled(): boolean;
	recognizeClipboardImage(): Promise<string | null>;
	// Calculation: the template a formula came from, what it says about the variables, and how
	// results are rounded.
	calcTemplate(latex: string, id?: string): FormulaTemplate | undefined;
	calcHints(latex: string, id?: string): Map<string, VariableHint> | null;
	numberFormat(): NumberFormat;
}
