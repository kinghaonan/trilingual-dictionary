import { ItemView, WorkspaceLeaf, Notice, setIcon } from "obsidian";
import { lookup, DictionaryResult, AIEnhancedResult, AIMeaning, AIExample, detectLang, LookupOptions } from "./api";
import type { TLDSettings } from "./settings";

export const VIEW_TYPE_DICTIONARY = "trilingual-dictionary-view";

const LANG_LABELS: Record<string, string> = { en: "English", zh: "中文", ja: "日本語" };
const LANG_FLAGS: Record<string, string> = { en: "EN", zh: "中", ja: "日" };

export class DictionaryView extends ItemView {
	private inputEl!: HTMLTextAreaElement;
	private resultContainer!: HTMLElement;
	private statusEl!: HTMLElement;
	private historyStack: string[] = [];
	private getSettings: () => TLDSettings;
	private aiMode: boolean = false;  // Default: don't use AI
	private aiToggleBtn!: HTMLButtonElement;

	constructor(leaf: WorkspaceLeaf, getSettings: () => TLDSettings) {
		super(leaf);
		this.getSettings = getSettings;
	}

	getViewType(): string { return VIEW_TYPE_DICTIONARY; }
	getDisplayText(): string { return "Dictionary"; }
	getIcon(): string { return "book-open"; }

	// ── Lifecycle ────────────────────────────────────────────────

	async onOpen(): Promise<void> {
		const container = this.contentEl;
		container.empty();
		container.addClass("tld-root");

		// Header with mode indicator
		const header = container.createDiv({ cls: "tld-header" });
		header.createEl("span", { text: "Trilingual Dictionary", cls: "tld-title" });

		// Mode indicator in header
		const modeIndicator = header.createDiv({ cls: "tld-mode-toggle" });
		this.renderModeIndicator(modeIndicator);

		// Input area
		const inputWrap = container.createDiv({ cls: "tld-input-wrap" });
		this.inputEl = inputWrap.createEl("textarea", {
			cls: "tld-input",
			attr: { placeholder: "Paste or type text to look up…", rows: "3", spellcheck: "false" },
		});

		const btnRow = inputWrap.createDiv({ cls: "tld-btn-row" });

		// Primary search button
		const searchBtn = btnRow.createEl("button", { cls: "tld-btn tld-btn-primary", text: "Look up" });
		setIcon(searchBtn.createSpan({ cls: "tld-btn-icon" }), "search");

		// AI toggle button - user can click to enable AI translation
		this.aiToggleBtn = btnRow.createEl("button", { 
			cls: "tld-btn tld-btn-ai", 
			text: "AI Mode" 
		});
		setIcon(this.aiToggleBtn.createSpan({ cls: "tld-btn-icon" }), "sparkles");
		this.updateAIButtonState();

		// Clear button
		const clearBtn = btnRow.createEl("button", { cls: "tld-btn tld-btn-secondary", text: "Clear" });

		// Status
		this.statusEl = container.createDiv({ cls: "tld-status" });

		// Results
		this.resultContainer = container.createDiv({ cls: "tld-results" });
		this.showWelcome();

		// Events
		searchBtn.addEventListener("click", () => this.doLookup());
		clearBtn.addEventListener("click", () => this.doClear());
		
		// AI toggle event
		this.aiToggleBtn.addEventListener("click", () => {
			this.aiMode = !this.aiMode;
			this.updateAIButtonState();
			this.setStatus(this.aiMode ? "ok" : "", this.aiMode ? "AI Mode enabled" : "");
		});

		this.inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
			if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); this.doLookup(); }
		});
		this.inputEl.addEventListener("paste", () => { setTimeout(() => this.doLookup(), 50); });

		this.handleExternalLookup = this.handleExternalLookup.bind(this);
		window.addEventListener("tld-lookup", this.handleExternalLookup as EventListener);
	}

	async onClose(): Promise<void> {
		window.removeEventListener("tld-lookup", this.handleExternalLookup as EventListener);
		this.contentEl.empty();
	}

	private renderModeIndicator(container: HTMLElement): void {
		const indicator = container.createSpan({ cls: `tld-mode-indicator ${this.aiMode ? "ai" : "free"}` });
		if (this.aiMode) {
			setIcon(indicator, "sparkles");
			indicator.createEl("span", { text: " AI" });
		} else {
			setIcon(indicator, "book-open");
			indicator.createEl("span", { text: " Free" });
		}
	}

	private updateAIButtonState(): void {
		if (this.aiMode) {
			this.aiToggleBtn.addClass("active");
			this.aiToggleBtn.setText("AI Mode: ON");
		} else {
			this.aiToggleBtn.removeClass("active");
			this.aiToggleBtn.setText("AI Mode");
		}
	}

	private handleExternalLookup(e: CustomEvent): void {
		const text = e.detail?.text;
		if (text) { this.inputEl.value = text; this.doLookup(); }
	}

	// ── Actions ──────────────────────────────────────────────────

	private async copyToClipboard(text: string): Promise<void> {
		try {
			// Prefer Obsidian clipboard API (works in desktop/mobile more reliably)
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			const appAny = this.app as any;
			if (appAny?.clipboard?.writeText) {
				await appAny.clipboard.writeText(text);
				return;
			}
			await navigator.clipboard.writeText(text);
		} catch {
			new Notice("复制失败：系统剪贴板不可用");
		}
	}

	private async doLookup(): Promise<void> {
		const query = this.inputEl.value.trim();
		if (!query) return;

		this.setStatus("loading", `Looking up "${query.slice(0, 30)}${query.length > 30 ? "…" : ""}"…`);
		this.resultContainer.empty();

		const settings = this.getSettings();
		const opts: LookupOptions = {};

		// Check if AI mode is enabled - overrides global setting
		if (this.aiMode && settings.enableAI) {
			const provider = settings.providers.find((p) => p.id === settings.activeProviderId);
			if (provider && provider.apiKey) {
				opts.enableAI = true;
				opts.aiProvider = provider;
			}
		}

		try {
			const result = await lookup(query, opts);
			this.historyStack.push(query);
			this.renderResult(result);
			
			const aiTag = result.aiResult ? " + AI" : "";
			const modeTag = this.aiMode ? "[AI]" : "[Free]";
			this.setStatus("ok", `${modeTag} ${LANG_LABELS[result.detectedLang] ?? result.detectedLang} detected${aiTag}`);
		} catch (err) {
			this.setStatus("error", "Lookup failed. Check your network connection.");
		}
	}

	private doClear(): void {
		this.inputEl.value = "";
		this.resultContainer.empty();
		this.setStatus("", "");
		this.showWelcome();
		this.inputEl.focus();
	}

	private setStatus(type: string, msg: string): void {
		this.statusEl.empty();
		this.statusEl.className = "tld-status";
		if (!msg) return;
		if (type === "loading") { this.statusEl.addClass("tld-status-loading"); this.statusEl.createSpan({ cls: "tld-spinner" }); }
		if (type === "error") this.statusEl.addClass("tld-status-error");
		if (type === "ok") this.statusEl.addClass("tld-status-ok");
		this.statusEl.createSpan({ text: msg });
	}

	// ── Welcome ──────────────────────────────────────────────────

	private showWelcome(): void {
		this.resultContainer.empty();
		const w = this.resultContainer.createDiv({ cls: "tld-welcome" });
		w.createEl("div", { cls: "tld-welcome-icon", text: "📖" });
		w.createEl("div", { cls: "tld-welcome-title", text: "Chinese · English · Japanese" });
		w.createEl("div", { cls: "tld-welcome-sub", text: "Click 'AI Mode' to enable AI-enhanced translations, or use free APIs." });
		
		const tips = w.createEl("ul", { cls: "tld-welcome-tips" });
		tips.createEl("li", { text: 'Try "ephemeral" for English definitions' });
		tips.createEl("li", { text: 'Try "学习" for Chinese translation' });
		tips.createEl("li", { text: 'Try "勉強" for Japanese definitions' });

		const settings = this.getSettings();
		if (!settings.enableAI) {
			const hint = w.createDiv({ cls: "tld-welcome-ai-hint" });
			hint.createEl("span", { text: "Enable AI in settings for richer definitions. Click 'AI Mode' button to use." });
		}
	}

	// ── Render results ───────────────────────────────────────────

	private renderResult(r: DictionaryResult): void {
		this.resultContainer.empty();

		// Query header
		const headSection = this.resultContainer.createDiv({ cls: "tld-head" });
		headSection.createSpan({ cls: "tld-lang-badge", text: LANG_FLAGS[r.detectedLang] ?? r.detectedLang });
		headSection.createSpan({ cls: "tld-query-word", text: r.query });
		if (r.phonetic) headSection.createSpan({ cls: "tld-phonetic", text: r.phonetic });

		// If AI result exists, render it prominently
		if (r.aiResult) {
			this.renderAIResult(r.aiResult);
		}

		// Free API translations
		if (r.translations.length > 0) {
			const tSection = this.resultContainer.createDiv({ cls: "tld-section" });
			const titleRow = tSection.createDiv({ cls: "tld-section-title-row" });
			titleRow.createEl("div", { cls: "tld-section-title", text: r.aiResult ? "Quick Translations" : "Translations" });

			const sources = Array.from(
				new Set(
					r.translations
						.map((t) => (t.source ?? "").trim())
						.filter((s) => s && s !== "None")
				)
			);
			if (sources.length > 0) {
				titleRow.createSpan({
					cls: "tld-source-pill",
					text: sources.length === 1 ? sources[0] : `${sources.length} sources`,
					attr: { title: `来源: ${sources.join(", ")}` },
				});
			}

			for (const t of r.translations) {
				const row = tSection.createDiv({ cls: "tld-translation-row" });
				row.createSpan({ cls: "tld-trans-lang", text: t.targetLangLabel });
				row.createSpan({ cls: "tld-trans-text", text: t.text });
				
				// Source indicator moved to section header to save space
				
				// Row click copies text (mobile-friendly)
				row.addEventListener("click", async () => {
					await this.copyToClipboard(t.text);
					new Notice("已复制");
				});

				const copyBtn = row.createSpan({ cls: "tld-copy-btn", attr: { "aria-label": "Copy" } });
				setIcon(copyBtn, "copy");
				copyBtn.addEventListener("click", async (e) => {
					e.preventDefault();
					e.stopPropagation();
					await this.copyToClipboard(t.text);
					copyBtn.addClass("tld-copied");
					setTimeout(() => copyBtn.removeClass("tld-copied"), 1200);
					new Notice("已复制");
				});
			}
		}

		// Free API definitions (show as supplementary when AI is present)
		if (r.entries.length > 0) {
			const dSection = this.resultContainer.createDiv({ cls: "tld-section" });
			dSection.createEl("div", { cls: "tld-section-title", text: r.aiResult ? "Dictionary API Definitions" : "Definitions" });
			for (const entry of r.entries) {
				const card = dSection.createDiv({ cls: "tld-def-card" });
				if (entry.partOfSpeech) card.createSpan({ cls: "tld-pos", text: entry.partOfSpeech });
				const ol = card.createEl("ol", { cls: "tld-def-list" });
				for (const d of entry.definitions.slice(0, 8)) ol.createEl("li", { text: d });
				if (entry.synonyms && entry.synonyms.length > 0) {
					const synRow = card.createDiv({ cls: "tld-syn-row" });
					synRow.createSpan({ cls: "tld-syn-label", text: "Syn: " });
					synRow.createSpan({ text: entry.synonyms.join(", ") });
				}
				if (entry.antonyms && entry.antonyms.length > 0) {
					const antRow = card.createDiv({ cls: "tld-syn-row" });
					antRow.createSpan({ cls: "tld-syn-label", text: "Ant: " });
					antRow.createSpan({ text: entry.antonyms.join(", ") });
				}
			}
		}

		// Free API example sentences
		if (r.examples.length > 0) {
			const eSection = this.resultContainer.createDiv({ cls: "tld-section" });
			eSection.createEl("div", { cls: "tld-section-title", text: r.aiResult ? "Corpus Examples" : "Example Sentences" });
			for (const ex of r.examples.slice(0, 10)) {
				const card = eSection.createDiv({ cls: "tld-example-card" });
				card.createDiv({ cls: "tld-ex-original", text: ex.original });
				if (ex.translation) card.createDiv({ cls: "tld-ex-trans", text: ex.translation });
				if (ex.source) card.createDiv({ cls: "tld-ex-source", text: ex.source });
			}
		}

		// Empty state
		if (r.entries.length === 0 && r.translations.length === 0 && r.examples.length === 0 && !r.aiResult) {
			const empty = this.resultContainer.createDiv({ cls: "tld-empty" });
			empty.createEl("div", { text: "No results found." });
			empty.createEl("div", { cls: "tld-empty-hint", text: "Try a different word or shorter phrase." });
		}
	}

	// ── Render AI enhanced result ───────────────────────────────

	private renderAIResult(ai: AIEnhancedResult): void {
		const aiSection = this.resultContainer.createDiv({ cls: "tld-ai-section" });

		// Section header with badge
		const aiHeader = aiSection.createDiv({ cls: "tld-ai-header" });
		aiHeader.createSpan({ cls: "tld-ai-badge", text: "AI" });
		aiHeader.createSpan({ cls: "tld-section-title tld-ai-title", text: "Trilingual Definitions" });

		if (ai.phonetic) {
			aiHeader.createSpan({ cls: "tld-phonetic", text: ai.phonetic });
		}

		// Group meanings by language
		const langOrder: string[] = ["en", "zh", "ja"];
		for (const lang of langOrder) {
			const meanings = ai.meanings.filter((m) => m.lang === lang);
			if (meanings.length === 0) continue;

			const langBlock = aiSection.createDiv({ cls: "tld-ai-lang-block" });
			const langHeader = langBlock.createDiv({ cls: "tld-ai-lang-header" });
			langHeader.createSpan({ cls: "tld-lang-badge tld-lang-badge-sm", text: LANG_FLAGS[lang] ?? lang });
			langHeader.createSpan({ cls: "tld-ai-lang-name", text: LANG_LABELS[lang] ?? lang });

			for (const m of meanings) {
				const card = langBlock.createDiv({ cls: "tld-def-card" });
				if (m.partOfSpeech) card.createSpan({ cls: "tld-pos", text: m.partOfSpeech });
				const ol = card.createEl("ol", { cls: "tld-def-list" });
				for (const d of m.definitions) ol.createEl("li", { text: d });
				if (m.synonyms && m.synonyms.length > 0) {
					const synRow = card.createDiv({ cls: "tld-syn-row" });
					synRow.createSpan({ cls: "tld-syn-label", text: lang === "zh" ? "近义词: " : lang === "ja" ? "類義語: " : "Syn: " });
					synRow.createSpan({ text: m.synonyms.join(", ") });
				}
			}
		}

		// AI example sentences
		if (ai.examples && ai.examples.length > 0) {
			const exSection = aiSection.createDiv({ cls: "tld-section" });
			exSection.createEl("div", { cls: "tld-section-title", text: "AI Example Sentences" });

			for (const lang of langOrder) {
				const langExamples = ai.examples.filter((e) => e.lang === lang);
				if (langExamples.length === 0) continue;

				for (const ex of langExamples) {
					const card = exSection.createDiv({ cls: "tld-example-card tld-ai-example" });
					const flagSpan = card.createSpan({ cls: "tld-lang-badge tld-lang-badge-xs" });
					flagSpan.setText(LANG_FLAGS[ex.lang] ?? ex.lang);
					card.createDiv({ cls: "tld-ex-original", text: ex.sentence });
					card.createDiv({ cls: "tld-ex-trans", text: ex.translation });
				}
			}
		}
	}
}
