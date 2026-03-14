// ─── Plugin settings types and defaults ──────────────────────────
import { App, PluginSettingTab, Setting } from "obsidian";
import type TrilingualDictionaryPlugin from "./main";

export interface AIProviderConfig {
	id: string;
	name: string;
	baseUrl: string;
	apiKey: string;
	model: string;
}

export interface TLDSettings {
	enableAI: boolean;
	activeProviderId: string;
	providers: AIProviderConfig[];
}

export const DEFAULT_SETTINGS: TLDSettings = {
	enableAI: false,
	activeProviderId: "default",
	providers: [
		{
			id: "default",
			name: "OpenAI",
			baseUrl: "https://api.openai.com/v1",
			apiKey: "",
			model: "gpt-4o-mini",
		},
	],
};

// ─── Settings tab ────────────────────────────────────────────────

export class TLDSettingTab extends PluginSettingTab {
	plugin: TrilingualDictionaryPlugin;

	constructor(app: App, plugin: TrilingualDictionaryPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		// ── AI toggle ──
		containerEl.createEl("h2", { text: "AI Enhancement" });

		new Setting(containerEl)
			.setName("Enable AI dictionary")
			.setDesc("Use an AI model to provide richer definitions, multiple meanings and example sentences in all three languages.")
			.addToggle((t) =>
				t.setValue(this.plugin.settings.enableAI).onChange(async (v) => {
					this.plugin.settings.enableAI = v;
					await this.plugin.saveSettings();
					this.display(); // re-render to show/hide provider fields
				})
			);

		if (!this.plugin.settings.enableAI) return;

		// ── Active provider selector ──
		containerEl.createEl("h2", { text: "AI Providers" });

		const providerMap: Record<string, string> = {};
		for (const p of this.plugin.settings.providers) {
			providerMap[p.id] = p.name;
		}

		new Setting(containerEl)
			.setName("Active provider")
			.setDesc("Select which provider to use for AI lookups.")
			.addDropdown((d) => {
				d.addOptions(providerMap);
				d.setValue(this.plugin.settings.activeProviderId);
				d.onChange(async (v) => {
					this.plugin.settings.activeProviderId = v;
					await this.plugin.saveSettings();
				});
			});

		// ── Render each provider ──
		for (let i = 0; i < this.plugin.settings.providers.length; i++) {
			const p = this.plugin.settings.providers[i];
			this.renderProviderBlock(containerEl, p, i);
		}

		// ── Add provider button ──
		new Setting(containerEl).addButton((b) =>
			b
				.setButtonText("+ Add provider")
				.setCta()
				.onClick(async () => {
					const id = "provider-" + Date.now();
					this.plugin.settings.providers.push({
						id,
						name: "New Provider",
						baseUrl: "https://api.openai.com/v1",
						apiKey: "",
						model: "gpt-4o-mini",
					});
					await this.plugin.saveSettings();
					this.display();
				})
		);
	}

	private renderProviderBlock(containerEl: HTMLElement, p: AIProviderConfig, idx: number): void {
		const wrapper = containerEl.createDiv({ cls: "tld-provider-block" });
		wrapper.createEl("h3", { text: p.name, cls: "tld-provider-heading" });

		new Setting(wrapper)
			.setName("Provider name")
			.setDesc("Display name (e.g. OpenAI, DeepSeek, Ollama, Moonshot …)")
			.addText((t) =>
				t.setValue(p.name).onChange(async (v) => {
					p.name = v;
					await this.plugin.saveSettings();
				})
			);

		new Setting(wrapper)
			.setName("Base URL")
			.setDesc("OpenAI-compatible endpoint (e.g. https://api.openai.com/v1)")
			.addText((t) =>
				t
					.setPlaceholder("https://api.openai.com/v1")
					.setValue(p.baseUrl)
					.onChange(async (v) => {
						p.baseUrl = v;
						await this.plugin.saveSettings();
					})
			);

		new Setting(wrapper)
			.setName("API key")
			.setDesc("Your API key. Stored locally in Obsidian plugin data.")
			.addText((t) =>
				t
					.setPlaceholder("sk-…")
					.setValue(p.apiKey)
					.onChange(async (v) => {
						p.apiKey = v;
						await this.plugin.saveSettings();
					})
			);

		new Setting(wrapper)
			.setName("Model")
			.setDesc("Model identifier (e.g. gpt-4o-mini, deepseek-chat, qwen-turbo)")
			.addText((t) =>
				t.setValue(p.model).onChange(async (v) => {
					p.model = v;
					await this.plugin.saveSettings();
				})
			);

		// Delete button (don't allow deleting last provider)
		if (this.plugin.settings.providers.length > 1) {
			new Setting(wrapper).addButton((b) =>
				b
					.setButtonText("Delete this provider")
					.setWarning()
					.onClick(async () => {
						this.plugin.settings.providers.splice(idx, 1);
						if (this.plugin.settings.activeProviderId === p.id) {
							this.plugin.settings.activeProviderId = this.plugin.settings.providers[0].id;
						}
						await this.plugin.saveSettings();
						this.display();
					})
			);
		}
	}
}
