// The settings tab, in sections: General, Language, Editor window, Live Preview, Appearance, Math
// keyboard, Clicks, Favorites, Templates, Recognition and Advanced. Settings that need technical
// knowledge are in Advanced.

import { type App, Notice, PluginSettingTab, Setting } from "obsidian";
import { t, type MessageKey } from "../i18n";
import type { LanguageSetting } from "../i18n";
import { DEFAULT_SETTINGS, type ClickTrigger, type EditorView, type InsertMode, type KeyboardPolicy, type LivePreviewMode, type PluginSettings } from "../settings";
import { isLocalAddress } from "../recognition/local";
import { confirmDialog } from "./common";
import type MathLiveEnhancedPlugin from "../main";

type BooleanKey = { [K in keyof PluginSettings]: PluginSettings[K] extends boolean ? K : never }[keyof PluginSettings];

export class MathLiveEnhancedSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: MathLiveEnhancedPlugin
	) {
		super(app, plugin);
	}

	display(): void {
		this.redraw();
	}

	private redraw(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass("mle-settings");
		containerEl.createEl("p", { cls: "mle-settings-intro", text: t("settings.intro") });

		if (this.plugin.originalPluginEnabled()) {
			const warning = containerEl.createDiv({ cls: "mle-settings-warning" });
			warning.setText(t("settings.conflictWarning"));
		}

		this.general();
		this.language();
		this.editorWindow();
		this.livePreview();
		this.appearance();
		this.keyboard();
		this.clicks();
		this.favorites();
		this.templates();
		this.calculation();
		this.recognition();
		this.advanced();
	}

	private heading(key: MessageKey) {
		new Setting(this.containerEl).setName(t(key)).setHeading();
	}

	private toggle(key: BooleanKey, name: MessageKey, desc: MessageKey, after?: () => void) {
		new Setting(this.containerEl)
			.setName(t(name))
			.setDesc(t(desc))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings[key]).onChange(async (value) => {
					this.plugin.settings[key] = value;
					await this.plugin.saveSettings();
					after?.();
				})
			);
	}

	private dropdown<T extends string>(
		name: MessageKey,
		desc: MessageKey,
		options: [T, MessageKey][],
		get: () => T,
		set: (value: T) => void,
		after?: () => void
	) {
		new Setting(this.containerEl)
			.setName(t(name))
			.setDesc(t(desc))
			.addDropdown((dropdown) => {
				for (const [value, label] of options) {
					dropdown.addOption(value, t(label));
				}
				dropdown.setValue(get()).onChange(async (value) => {
					set(value as T);
					await this.plugin.saveSettings();
					after?.();
				});
			});
	}

	private slider(name: MessageKey, desc: MessageKey, min: number, max: number, step: number, get: () => number, set: (value: number) => void) {
		new Setting(this.containerEl)
			.setName(t(name))
			.setDesc(t(desc))
			.addSlider((slider) =>
				slider
					.setLimits(min, max, step)
					.setValue(get())
					.onChange(async (value) => {
						set(value);
						await this.plugin.saveSettings();
					})
			);
	}

	private general() {
		this.heading("settings.general");
		this.toggle("showRibbonIcon", "settings.showRibbonIcon", "settings.showRibbonIconDesc", () => this.plugin.updateRibbon());
		this.dropdown<InsertMode>(
			"settings.defaultInsertMode",
			"settings.defaultInsertModeDesc",
			[
				["auto", "settings.insertAuto"],
				["inline", "settings.insertInline"],
				["block", "settings.insertBlock"],
			],
			() => this.plugin.settings.defaultInsertMode,
			(value) => (this.plugin.settings.defaultInsertMode = value)
		);
		this.toggle("showContextMenu", "settings.showContextMenu", "settings.showContextMenuDesc");
	}

	private language() {
		this.heading("settings.language");
		this.dropdown<LanguageSetting>(
			"settings.languageSetting",
			"settings.languageSettingDesc",
			[
				["auto", "settings.languageAuto"],
				["ja", "settings.languageJa"],
				["en", "settings.languageEn"],
			],
			() => this.plugin.settings.language,
			(value) => (this.plugin.settings.language = value),
			() => {
				this.plugin.applyLanguage();
				this.redraw();
				new Notice(t("settings.languageChanged"));
			}
		);
	}

	private editorWindow() {
		this.heading("settings.editor");
		this.dropdown<EditorView>(
			"settings.editorView",
			"settings.editorViewDesc",
			[
				["gui", "settings.viewGui"],
				["latex", "settings.viewLatex"],
				["both", "settings.viewBoth"],
			],
			() => this.plugin.settings.editorView,
			(value) => (this.plugin.settings.editorView = value)
		);
		this.toggle("showToolbar", "settings.showToolbar", "settings.showToolbarDesc");
		this.toggle("showPreview", "settings.showPreview", "settings.showPreviewDesc");
		this.toggle("confirmOnCancel", "settings.confirmOnCancel", "settings.confirmOnCancelDesc");
		this.toggle("rememberWindowSize", "settings.rememberWindowSize", "settings.rememberWindowSizeDesc");
		this.toggle("rememberViewSettings", "settings.rememberViewSettings", "settings.rememberViewSettingsDesc");
		new Setting(this.containerEl)
			.setName(t("settings.resetWindowSize"))
			.setDesc(t("settings.resetWindowSizeDesc"))
			.addButton((button) =>
				button.setButtonText(t("settings.reset")).onClick(async () => {
					this.plugin.settings.windowWidth = 0;
					this.plugin.settings.windowHeight = 0;
					await this.plugin.saveSettings();
					new Notice(t("settings.resetDone"));
				})
			);
	}

	private livePreview() {
		this.heading("settings.livePreview");
		this.dropdown<LivePreviewMode>(
			"settings.livePreviewMode",
			"settings.livePreviewModeDesc",
			[
				["widgets", "settings.livePreviewWidgets"],
				["rendered", "settings.livePreviewRendered"],
			],
			() => this.plugin.settings.livePreviewMode,
			(value) => (this.plugin.settings.livePreviewMode = value),
			() => this.redraw()
		);
		if (this.plugin.settings.livePreviewMode === "widgets") {
			this.toggle("enableInlineMathWidgets", "settings.inlineWidgets", "settings.inlineWidgetsDesc");
			this.toggle("enableBlockMathWidgets", "settings.blockWidgets", "settings.blockWidgetsDesc");
			this.toggle("editOnlyAtCursor", "settings.editOnlyAtCursor", "settings.editOnlyAtCursorDesc");
			this.toggle("arrowKeyNavigation", "settings.arrowKeys", "settings.arrowKeysDesc");
		}
	}

	private appearance() {
		this.heading("settings.appearance");
		this.slider("settings.editorFontSize", "settings.editorFontSizeDesc", 12, 64, 1, () => this.plugin.settings.editorFontSize, (value) => (this.plugin.settings.editorFontSize = value));
		this.slider("settings.widgetFontScale", "settings.widgetFontScaleDesc", 70, 200, 5, () => this.plugin.settings.widgetFontScale, (value) => {
			this.plugin.settings.widgetFontScale = value;
			this.plugin.applyAppearance();
		});
		this.toggle("compactToolbar", "settings.compactToolbar", "settings.compactToolbarDesc");
	}

	private keyboard() {
		this.heading("settings.keyboard");
		this.dropdown<KeyboardPolicy>(
			"settings.keyboardPolicy",
			"settings.keyboardPolicyDesc",
			[
				["manual", "settings.keyboardManual"],
				["auto", "settings.keyboardAuto"],
			],
			() => (this.plugin.settings.keyboardPolicy === "sandboxed" ? "manual" : this.plugin.settings.keyboardPolicy),
			(value) => (this.plugin.settings.keyboardPolicy = value)
		);
		this.toggle("showKeyboardOnOpen", "settings.showKeyboardOnOpen", "settings.showKeyboardOnOpenDesc");
		this.toggle("useJapaneseKeyboardLayouts", "settings.engineeringLayout", "settings.engineeringLayoutDesc", () => this.plugin.applyLanguage());
	}

	private clicks() {
		this.heading("settings.clicks");
		const triggers: [ClickTrigger, MessageKey][] = [
			["dblclick", "settings.triggerDblclick"],
			["click", "settings.triggerClick"],
			["mod-click", "settings.triggerModClick"],
			["off", "settings.triggerOff"],
		];
		this.dropdown<ClickTrigger>("settings.readingClick", "settings.readingClickDesc", triggers, () => this.plugin.settings.readingModeClick, (value) => (this.plugin.settings.readingModeClick = value));
		this.dropdown<ClickTrigger>("settings.livePreviewClick", "settings.livePreviewClickDesc", triggers, () => this.plugin.settings.livePreviewClick, (value) => (this.plugin.settings.livePreviewClick = value));
		this.dropdown<ClickTrigger>(
			"settings.sourceClick",
			"settings.sourceClickDesc",
			[
				["mod-click", "settings.triggerModClick"],
				["off", "settings.triggerOff"],
			],
			() => this.plugin.settings.sourceModeClick,
			(value) => (this.plugin.settings.sourceModeClick = value)
		);
	}

	private favorites() {
		this.heading("settings.favorites");
		new Setting(this.containerEl)
			.setName(t("settings.manageFavorites"))
			.setDesc(t("settings.manageFavoritesDesc", { count: this.plugin.settings.favorites.length }))
			.addButton((button) => button.setButtonText(t("settings.open")).onClick(() => this.plugin.openFavorites()));
		this.slider("settings.recentLimit", "settings.recentLimitDesc", 0, 30, 1, () => this.plugin.settings.recentLimit, (value) => (this.plugin.settings.recentLimit = value));
	}

	private calculation() {
		this.heading("settings.calc");
		this.dropdown<PluginSettings["calcDisplay"]>(
			"settings.calcDisplay",
			"settings.calcDisplayDesc",
			[
				["formula", "calc.display.formula"],
				["result", "calc.display.result"],
				["full", "calc.display.full"],
			],
			() => this.plugin.settings.calcDisplay,
			(value) => (this.plugin.settings.calcDisplay = value)
		);
		this.dropdown<PluginSettings["calcAlign"]>(
			"settings.calcAlign",
			"settings.calcAlignDesc",
			[
				["center", "settings.calcAlignCenter"],
				["left", "settings.calcAlignLeft"],
			],
			() => this.plugin.settings.calcAlign,
			(value) => (this.plugin.settings.calcAlign = value)
		);
		this.dropdown<PluginSettings["calcRounding"]>(
			"settings.calcRounding",
			"settings.calcRoundingDesc",
			[
				["significant", "settings.calcSignificant"],
				["decimals", "settings.calcDecimals"],
			],
			() => this.plugin.settings.calcRounding,
			(value) => (this.plugin.settings.calcRounding = value),
			() => this.redraw()
		);
		const decimals = this.plugin.settings.calcRounding === "decimals";
		this.slider(
			"settings.calcDigits",
			"settings.calcDigitsDesc",
			decimals ? 0 : 1,
			decimals ? 10 : 15,
			1,
			() => (decimals ? this.plugin.settings.calcDecimalPlaces : this.plugin.settings.calcSignificantDigits),
			(value) => {
				if (decimals) {
					this.plugin.settings.calcDecimalPlaces = value;
				} else {
					this.plugin.settings.calcSignificantDigits = value;
				}
			}
		);
	}

	private templates() {
		this.heading("settings.templates");
		new Setting(this.containerEl)
			.setName(t("settings.manageTemplates"))
			.setDesc(t("settings.manageTemplatesDesc", { count: this.plugin.settings.userTemplates.length }))
			.addButton((button) => button.setButtonText(t("settings.open")).onClick(() => this.plugin.openTemplates()));
		this.toggle("showBuiltinTemplates", "settings.showBuiltinTemplates", "settings.showBuiltinTemplatesDesc");
		new Setting(this.containerEl)
			.setName(t("settings.restoreTemplates"))
			.setDesc(t("settings.restoreTemplatesDesc", { count: this.plugin.settings.hiddenBuiltinTemplates.length }))
			.addButton((button) =>
				button.setButtonText(t("settings.restore")).onClick(async () => {
					await this.plugin.templates.restoreBuiltins();
					new Notice(t("templates.restored"));
					this.redraw();
				})
			);
	}

	private recognition() {
		this.heading("settings.recognition");
		this.containerEl.createEl("p", { cls: "setting-item-description mle-settings-note", text: t("settings.recognitionIntro") });
		this.toggle("enableLocalRecognition", "settings.enableRecognition", "settings.enableRecognitionDesc", () => this.redraw());
		if (this.plugin.settings.enableLocalRecognition) {
			new Setting(this.containerEl)
				.setName(t("settings.recognitionUrl"))
				.setDesc(t("settings.recognitionUrlDesc"))
				.addText((text) => {
					text.inputEl.placeholder = DEFAULT_SETTINGS.localRecognitionUrl;
					return text
						.setValue(this.plugin.settings.localRecognitionUrl)
						.onChange(async (value) => {
							this.plugin.settings.localRecognitionUrl = value.trim();
							await this.plugin.saveSettings();
						});
				});
			if (!isLocalAddress(this.plugin.settings.localRecognitionUrl)) {
				this.containerEl.createDiv({ cls: "mle-settings-warning", text: t("settings.recognitionNotLocal") });
			}
		}
	}

	private advanced() {
		this.heading("settings.advanced");
		this.toggle("immediateInlineUpdate", "settings.immediateUpdate", "settings.immediateUpdateDesc");
		this.toggle("shorthandPreset", "settings.shorthandPreset", "settings.shorthandPresetDesc");
		new Setting(this.containerEl)
			.setName(t("settings.shorthands"))
			.setDesc(t("settings.shorthandsDesc"))
			.addTextArea((text) => {
				text.inputEl.rows = 5;
				text.inputEl.addClass("mle-code-input");
				text
					.setPlaceholder("rr:::\\mathbb{R};\nvec:::\\vec{#cursor};")
					.setValue(this.plugin.settings.shorthands)
					.onChange(async (value) => {
						this.plugin.settings.shorthands = value;
						await this.plugin.saveSettings();
					});
			});
		this.dropdown<PluginSettings["shorthandsInSource"]>(
			"settings.shorthandsInSource",
			"settings.shorthandsInSourceDesc",
			[
				["auto", "settings.optionAuto"],
				["on", "settings.optionOn"],
				["off", "settings.optionOff"],
			],
			() => this.plugin.settings.shorthandsInSource,
			(value) => (this.plugin.settings.shorthandsInSource = value)
		);
		this.toggle("disableWhenOriginalEnabled", "settings.disableWhenOriginal", "settings.disableWhenOriginalDesc", () => this.plugin.refreshEditors());
		new Setting(this.containerEl)
			.setName(t("settings.importOriginal"))
			.setDesc(t("settings.importOriginalDesc"))
			.addButton((button) =>
				button.setButtonText(t("settings.import")).onClick(async () => {
					const imported = await this.plugin.importOriginalSettings();
					new Notice(imported ? t("settings.importOriginalDone") : t("settings.importOriginalNone"));
					this.redraw();
				})
			);
		this.toggle("debugLogging", "settings.debugLogging", "settings.debugLoggingDesc");
		new Setting(this.containerEl)
			.setName(t("settings.resetAll"))
			.setDesc(t("settings.resetAllDesc"))
			.addButton((button) =>
				button
					.setClass("mod-warning")
					.setButtonText(t("settings.reset"))
					.onClick(async () => {
						const yes = await confirmDialog(this.app, {
							title: t("settings.resetAll"),
							message: t("settings.resetAllConfirm"),
							confirm: t("settings.reset"),
							danger: true,
						});
						if (yes) {
							await this.plugin.resetSettings();
							this.redraw();
						}
					})
			);
	}
}
