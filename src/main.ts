import { Plugin } from "obsidian";
import { DictionaryView, VIEW_TYPE_DICTIONARY } from "./view";
import { TLDSettings, DEFAULT_SETTINGS, TLDSettingTab } from "./settings";

export default class TrilingualDictionaryPlugin extends Plugin {
	settings!: TLDSettings;

	async onload(): Promise<void> {
		await this.loadSettings();

		// Register the sidebar view – pass settings getter
		this.registerView(VIEW_TYPE_DICTIONARY, (leaf) => {
			return new DictionaryView(leaf, () => this.settings);
		});

		// Settings tab
		this.addSettingTab(new TLDSettingTab(this.app, this));

		// Ribbon icon
		this.addRibbonIcon("book-open", "Open Dictionary", () => {
			this.activateView();
		});

		// Commands
		this.addCommand({
			id: "open-trilingual-dictionary",
			name: "Open Trilingual Dictionary",
			callback: () => {
				this.activateView();
			},
		});

		this.addCommand({
			id: "lookup-selection",
			name: "Look up selected text",
			editorCallback: (editor) => {
				const selection = editor.getSelection();
				if (selection) {
					this.activateView().then(() => {
						const evt = new CustomEvent("tld-lookup", { detail: { text: selection } });
						window.dispatchEvent(evt);
					});
				}
			},
		});
	}

	async onunload(): Promise<void> {
		this.app.workspace.detachLeavesOfType(VIEW_TYPE_DICTIONARY);
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		// Ensure providers array is preserved
		if (!this.settings.providers || this.settings.providers.length === 0) {
			this.settings.providers = DEFAULT_SETTINGS.providers;
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	private async activateView(): Promise<void> {
		const { workspace } = this.app;

		let leaf = workspace.getLeavesOfType(VIEW_TYPE_DICTIONARY)[0];

		if (!leaf) {
			const rightLeaf = workspace.getRightLeaf(false);
			if (rightLeaf) {
				await rightLeaf.setViewState({
					type: VIEW_TYPE_DICTIONARY,
					active: true,
				});
				leaf = rightLeaf;
			}
		}

		if (leaf) {
			workspace.revealLeaf(leaf);
		}
	}
}
