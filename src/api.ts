// API service for trilingual dictionary
// Uses: Free Dictionary API (English), Jisho (Japanese), multiple translation APIs
// + Optional AI enhancement via OpenAI-compatible API
// Optimized for speed with parallel requests and timeout handling

import { requestUrl } from "obsidian";
import type { AIProviderConfig } from "./settings";

// ─── Types ───────────────────────────────────────────────────────

export interface DictionaryResult {
	query: string;
	detectedLang: string;
	phonetic?: string;
	entries: DictEntry[];
	translations: Translation[];
	examples: ExampleSentence[];
	aiResult?: AIEnhancedResult;
}

export interface DictEntry {
	partOfSpeech: string;
	definitions: string[];
	synonyms?: string[];
	antonyms?: string[];
}

export interface Translation {
	targetLang: string;
	targetLangLabel: string;
	text: string;
	source?: string;
}

export interface ExampleSentence {
	original: string;
	translation?: string;
	source?: string;
}

export interface AIEnhancedResult {
	word: string;
	phonetic?: string;
	meanings: AIMeaning[];
	examples: AIExample[];
}

export interface AIMeaning {
	lang: string;
	langLabel: string;
	partOfSpeech: string;
	definitions: string[];
	synonyms?: string[];
}

export interface AIExample {
	sentence: string;
	translation: string;
	lang: string;
}

// ─── Configuration ─────────────────────────────────────────────

const API_TIMEOUT = 3500; // shorter timeout for snappier responses
const MAX_RESULTS = 5;
const MAX_WORDS = 1500;

function countWords(text: string): number {
	const tokens = text.trim().split(/\s+/).filter(Boolean);
	return tokens.length;
}

function truncateToMaxWords(text: string, maxWords: number): string {
	const tokens = text.trim().split(/\s+/).filter(Boolean);
	if (tokens.length <= maxWords) return text.trim();
	return tokens.slice(0, maxWords).join(" ");
}

function isLongSentence(text: string): boolean {
	const trimmed = text.trim();
	const wordCount = countWords(trimmed);
	if (wordCount > 12) return true;
	// sentence-ending punctuation in CJK / Latin
	if (/[。！？!?]/.test(trimmed)) return true;
	return false;
}

function stripMarkup(text: string): string {
	let t = text;
	// Remove HTML mark tags (common from highlight plugins)
	t = t.replace(/<mark\b[^>]*>/gi, "").replace(/<\/mark>/gi, "");
	// Remove common markdown emphasis markers
	t = t.replace(/\*\*(.*?)\*\*/g, "$1");
	t = t.replace(/__(.*?)__/g, "$1");
	t = t.replace(/\*(.*?)\*/g, "$1");
	t = t.replace(/_(.*?)_/g, "$1");
	return t;
}

function sanitizeQuery(text: string): string {
	const noMarkup = stripMarkup(text);
	const lines = noMarkup.split(/\r?\n/);

	// Drop lines that look like metadata/filenames (e.g. "...,en_zh_2023q1.md")
	const kept = lines.filter((line) => {
		const l = line.trim();
		if (!l) return false;
		if (/\.md["']?\s*$/i.test(l) && /,/.test(l)) return false;
		if (/^,+\d+,+/.test(l)) return false;
		return true;
	});

	return kept.join("\n").replace(/,{2,}/g, ",").trim();
}

// ─── Language detection ──────────────────────────────────────

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const JP_RE = /[\u3040-\u309f\u30a0-\u30ff\u31f0-\u31ff]/;

export function detectLang(text: string): "en" | "zh" | "ja" {
	const t = text.trim();
	if (JP_RE.test(t)) return "ja";
	if (CJK_RE.test(t)) return "zh";
	return "en";
}

function langLabel(code: string): string {
	const map: Record<string, string> = { en: "English", zh: "中文", ja: "日本語" };
	return map[code] ?? code;
}

// ─── Free Dictionary API (English definitions) ──────────────────

async function fetchEnglishDict(word: string): Promise<{ entries: DictEntry[]; phonetic?: string; examples: ExampleSentence[] }> {
	const entries: DictEntry[] = [];
	const examples: ExampleSentence[] = [];
	let phonetic: string | undefined;

	try {
		const res = await requestUrl({
			url: `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`,
			method: "GET",
		});
		const data = res.json;
		if (!Array.isArray(data)) return { entries, examples };

		for (const item of data) {
			if (!phonetic && item.phonetic) phonetic = item.phonetic;
			if (!phonetic && item.phonetics) {
				for (const p of item.phonetics) {
					if (p.text) { phonetic = p.text; break; }
				}
			}
			if (item.meanings) {
				for (const m of item.meanings) {
					const defs: string[] = [];
					for (const d of m.definitions ?? []) {
						defs.push(d.definition);
						if (d.example) {
							examples.push({ original: d.example, source: "Dictionary API" });
						}
					}
					entries.push({
						partOfSpeech: m.partOfSpeech ?? "",
						definitions: defs,
						synonyms: m.synonyms?.slice(0, 5),
						antonyms: m.antonyms?.slice(0, 5),
					});
				}
			}
		}
	} catch (e) {
		// word not found or network error – continue gracefully
	}
	return { entries, phonetic, examples };
}

// ─── Jisho API (Japanese definitions) ────────────────────────────

async function fetchJishoDict(keyword: string): Promise<{ entries: DictEntry[]; examples: ExampleSentence[] }> {
	const entries: DictEntry[] = [];
	const examples: ExampleSentence[] = [];

	try {
		const res = await requestUrl({
			url: `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(keyword)}`,
			method: "GET",
		});
		const data = res.json;
		if (!data?.data) return { entries, examples };

		const items = data.data.slice(0, MAX_RESULTS);
		for (const item of items) {
			const reading = item.japanese?.[0];
			const word = reading?.word || reading?.reading || "";
			const readingText = reading?.reading || "";

			for (const sense of item.senses ?? []) {
				const pos = sense.parts_of_speech?.join(", ") || "";
				const defs = sense.english_definitions ?? [];
				if (defs.length > 0) {
					entries.push({ partOfSpeech: pos, definitions: defs });
				}
				if (sense.info?.length) {
					for (const info of sense.info) {
						examples.push({ original: `${word} (${readingText})`, translation: info, source: "Jisho" });
					}
				}
			}
		}
	} catch (e) {
		// network error – continue
	}
	return { entries, examples };
}

// ─── Translation APIs ───────────────────────────────────────────

const MAX_TRANSLATE_CHARS = 1800;

function splitIntoChunksByLength(text: string, maxChars: number): string[] {
	const trimmed = text.trim();
	if (trimmed.length <= maxChars) return [trimmed];

	const chunks: string[] = [];
	let start = 0;

	while (start < trimmed.length) {
		let end = Math.min(start + maxChars, trimmed.length);

		// Try to break on sentence boundary first
		const period = trimmed.lastIndexOf(".", end);
		const qmark = trimmed.lastIndexOf("?", end);
		const emark = trimmed.lastIndexOf("!", end);
		const cjkPeriod = trimmed.lastIndexOf("。", end);
		const cjkQ = trimmed.lastIndexOf("？", end);
		const cjkE = trimmed.lastIndexOf("！", end);

		const bestBoundary = Math.max(period, qmark, emark, cjkPeriod, cjkQ, cjkE);

		if (bestBoundary > start + 50) {
			end = bestBoundary + 1;
		} else {
			// fallback: break at space to avoid cutting words
			const space = trimmed.lastIndexOf(" ", end);
			if (space > start + 50) {
				end = space;
			}
		}

		chunks.push(trimmed.slice(start, end));
		start = end;
	}

	return chunks;
}

async function translateWithTimeout(url: string): Promise<any> {
	const controller = new AbortController();
	const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

	try {
		const res = await requestUrl({ url, method: "GET" });
		clearTimeout(timeoutId);
		return res.json;
	} catch (e) {
		clearTimeout(timeoutId);
		throw e;
	}
}

// MyMemory Translation API
async function translateMyMemory(text: string, from: string, to: string): Promise<Translation | null> {
	const langMap: Record<string, string> = { zh: "zh-CN", en: "en", ja: "ja" };
	const src = langMap[from] ?? from;
	const tgt = langMap[to] ?? to;

	try {
		// MyMemory has a strict limit of ~500 characters for q.
		if (text.length > 480) {
			return null;
		}

		const data = await translateWithTimeout(
			`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${src}|${tgt}`
		);
		const translatedText = data?.responseData?.translatedText as string | undefined;
		if (translatedText) {
			// Guard against error messages being returned as "translations"
			const upper = translatedText.toUpperCase();
			if (upper.includes("QUERY LENGTH LIMIT EXCEEDED")) {
				return null;
			}
			return { targetLang: to, targetLangLabel: langLabel(to), text: translatedText, source: "MyMemory" };
		}
	} catch {
		// fail silently
	}
	return null;
}

// Google Translate (fallback)
async function translateGoogle(text: string, from: string, to: string): Promise<Translation | null> {
	const langMap: Record<string, string> = { zh: "zh-CN", en: "en", ja: "ja" };
	const src = langMap[from] ?? from;
	const tgt = langMap[to] ?? to;

	try {
		const res = await translateWithTimeout(
			`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${src}&tl=${tgt}&dt=t&q=${encodeURIComponent(text)}`
		);
		// Google returns an array of segments; join them for full text.
		const segments = Array.isArray(res?.[0]) ? res[0] : [];
		const translatedText = segments.map((s: any) => s?.[0]).filter(Boolean).join("");
		if (translatedText) {
			return { targetLang: to, targetLangLabel: langLabel(to), text: translatedText, source: "Google" };
		}
	} catch {
		// fail silently
	}
	return null;
}

// Combined translation - tries multiple sources
async function translateMultiChunk(text: string, from: string, to: string): Promise<Translation> {
	const results = await Promise.allSettled([
		translateMyMemory(text, from, to),
		translateGoogle(text, from, to),
	]);

	for (const result of results) {
		if (result.status === "fulfilled" && result.value) {
			return result.value;
		}
	}

	return { targetLang: to, targetLangLabel: langLabel(to), text: "", source: "None" };
}

async function translateMulti(text: string, from: string, to: string): Promise<Translation> {
	const normalized = text.trim();
	if (!normalized) {
		return { targetLang: to, targetLangLabel: langLabel(to), text: "", source: "None" };
	}

	// For long texts, split into safe-size chunks and translate sequentially.
	if (normalized.length <= MAX_TRANSLATE_CHARS) {
		return translateMultiChunk(normalized, from, to);
	}

	const pieces = splitIntoChunksByLength(normalized, MAX_TRANSLATE_CHARS);
	const translatedParts: string[] = [];
	let sourceLabel = "None";

	for (const piece of pieces) {
		const t = await translateMultiChunk(piece, from, to);
		if (t.text) {
			translatedParts.push(t.text);
		}
		if (t.source && t.source !== "None") {
			sourceLabel = t.source;
		}
	}

	return {
		targetLang: to,
		targetLangLabel: langLabel(to),
		text: translatedParts.join(" "),
		source: sourceLabel,
	};
}

// ─── DeepL API (optional) ─────────────────────────────────────

async function translateDeepL(text: string, from: string, to: string, apiKey?: string): Promise<Translation | null> {
	if (!apiKey) return null;

	const langMap: Record<string, string> = { zh: "ZH", en: "EN", ja: "JA" };
	const src = langMap[from] ?? from.toUpperCase();
	const tgt = langMap[to] ?? to.toUpperCase();

	try {
		const res = await requestUrl({
			url: "https://api-free.deepl.com/v2/translate",
			method: "POST",
			headers: {
				"Authorization": `DeepL-Auth-Key ${apiKey}`,
				"Content-Type": "application/x-www-form-urlencoded",
			},
			body: `text=${encodeURIComponent(text)}&source_lang=${src}&target_lang=${tgt}`,
		});
		const translatedText = res.json?.translations?.[0]?.text ?? "";
		if (translatedText) {
			return { targetLang: to, targetLangLabel: langLabel(to), text: translatedText, source: "DeepL" };
		}
	} catch {
		// fail silently
	}
	return null;
}

// ─── Tatoeba examples ─────────────────────────────────────────

async function fetchTatoebaExamples(text: string, lang: string): Promise<ExampleSentence[]> {
	const examples: ExampleSentence[] = [];
	const langMap: Record<string, string> = { en: "eng", zh: "cmn", ja: "jpn" };
	const from = langMap[lang] ?? "eng";
	const targetLangs: Record<string, string> = { en: "cmn", zh: "eng", ja: "eng" };
	const trans = targetLangs[lang] ?? "eng";

	try {
		const res = await requestUrl({
			url: `https://tatoeba.org/en/api_v0/search?from=${from}&to=${trans}&query=${encodeURIComponent(text)}&limit=6`,
			method: "GET",
		});
		const data = res.json;
		if (data?.results) {
			for (const r of data.results.slice(0, 6)) {
				const ex: ExampleSentence = { original: r.text, source: "Tatoeba" };
				if (r.translations?.[0]?.[0]?.text) {
					ex.translation = r.translations[0][0].text;
				}
				examples.push(ex);
			}
		}
	} catch {
		// Tatoeba may fail – non-critical
	}
	return examples;
}

// ─── AI Enhanced Lookup ────────────────────────────────────────

const AI_SYSTEM_PROMPT = `You are a professional trilingual dictionary (Chinese, English, Japanese), modeled on Oxford and Collins dictionaries.

When given a word or phrase, return a JSON object with this EXACT structure:
{
  "word": "<the input word>",
  "phonetic": "<IPA or pinyin or kana reading if applicable>",
  "meanings": [
    {
      "lang": "en",
      "langLabel": "English",
      "partOfSpeech": "noun",
      "definitions": ["def1", "def2", "def3", ...],
      "synonyms": ["syn1", "syn2"]
    },
    {
      "lang": "zh",
      "langLabel": "中文",
      "partOfSpeech": "名词",
      "definitions": ["释义1", "释义2", "释义3", ...],
      "synonyms": ["近义词1"]
    },
    {
      "lang": "ja",
      "langLabel": "日本語",
      "partOfSpeech": "名詞",
      "definitions": ["意味1", "意味2", "意味3", ...],
      "synonyms": ["類義語1"]
    }
  ],
  "examples": [
    { "sentence": "English example sentence.", "translation": "中文翻译。", "lang": "en" },
    { "sentence": "中文例句。", "translation": "English translation.", "lang": "zh" },
    { "sentence": "日本語の例文。", "translation": "English translation.", "lang": "ja" }
  ]
}

RULES:
- For EACH of the three languages (en, zh, ja), provide as many meanings/definitions as possible (aim for 3-8 definitions per language, covering different parts of speech and nuances).
- Group meanings by language, then by part of speech within each language.
- For English definitions, reference Oxford/Collins style: precise, with usage context in parentheses when helpful.
- For Chinese definitions (释义), provide nuanced Chinese explanations, not just translations.
- For Japanese definitions (意味), provide Japanese explanations in Japanese.
- Provide at least 6 example sentences total (2+ per language), each with a translation in a different language.
- Examples should cover different usages and difficulty levels.
- Return ONLY valid JSON. No markdown, no explanation, no extra text.`;

export async function fetchAILookup(query: string, provider: AIProviderConfig): Promise<AIEnhancedResult | null> {
	if (!provider.apiKey || !provider.baseUrl) return null;

	const baseUrl = provider.baseUrl.replace(/\/+$/, "");
	const url = `${baseUrl}/chat/completions`;

	try {
		const res = await requestUrl({
			url,
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${provider.apiKey}`,
			},
			body: JSON.stringify({
				model: provider.model,
				messages: [
					{ role: "system", content: AI_SYSTEM_PROMPT },
					{ role: "user", content: `Look up: "${query}"` },
				],
				temperature: 0.3,
				max_tokens: 3000,
			}),
		});

		const data = res.json;
		const content = data?.choices?.[0]?.message?.content ?? "";

		let jsonStr = content.trim();
		if (jsonStr.startsWith("```")) {
			jsonStr = jsonStr.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
		}

		const parsed = JSON.parse(jsonStr) as AIEnhancedResult;

		if (!parsed.meanings || !Array.isArray(parsed.meanings)) return null;
		return parsed;
	} catch (e) {
		console.error("AI dictionary lookup failed:", e);
		return null;
	}
}

// ─── Main lookup function ───────────────────────────────────────

export interface LookupOptions {
	enableAI?: boolean;
	aiProvider?: AIProviderConfig;
	deeplApiKey?: string;
}

export async function lookup(query: string, options?: LookupOptions): Promise<DictionaryResult> {
	const trimmed = query.trim();
	const cleaned = sanitizeQuery(trimmed);
	// Enforce a soft limit of ~1500 words for sentence/paragraph translation.
	const q = truncateToMaxWords(cleaned, MAX_WORDS);
	const lang = detectLang(q);
	const otherLangs = (["en", "zh", "ja"] as const).filter((l) => l !== lang);

	const result: DictionaryResult = {
		query: q,
		detectedLang: lang,
		entries: [],
		translations: [],
		examples: [],
	};

	const promises: Promise<void>[] = [];
	const longSentence = isLongSentence(q);

	// 1. Dictionary definitions – skip for obvious long sentences to speed up pure translation use‑cases
	if (!longSentence) {
		if (lang === "en") {
			promises.push(
				fetchEnglishDict(q).then((r) => {
					result.entries = r.entries;
					result.phonetic = r.phonetic;
					result.examples.push(...r.examples);
				})
			);
		} else if (lang === "ja") {
			promises.push(
				fetchJishoDict(q).then((r) => {
					result.entries = r.entries;
					result.examples.push(...r.examples);
				})
			);
		}
	}

	// 2. Translations
	for (const tl of otherLangs) {
		promises.push(
			(async () => {
				if (options?.deeplApiKey) {
					const deeplResult = await translateDeepL(q, lang, tl, options.deeplApiKey);
					if (deeplResult && deeplResult.text) {
						result.translations.push(deeplResult);
						return;
					}
				}
				const translation = await translateMulti(q, lang, tl);
				if (translation.text) {
					result.translations.push(translation);
				}
			})()
		);
	}

	// 3. Example sentences – skip for long sentences; corpus search is slower and less useful here
	if (!longSentence) {
		promises.push(
			fetchTatoebaExamples(q, lang).then((exs) => {
				result.examples.push(...exs);
			})
		);
	}

	// 4. AI enhanced lookup – only for word/short phrase; avoid treating long sentences as single words
	if (!longSentence && options?.enableAI && options.aiProvider) {
		promises.push(
			fetchAILookup(q, options.aiProvider).then((ai) => {
				if (ai) {
					result.aiResult = ai;
				}
			})
		);
	}

	await Promise.all(promises);

	// Sort translations
	result.translations.sort((a, b) => {
		const order = ["en", "zh", "ja"];
		return order.indexOf(a.targetLang) - order.indexOf(b.targetLang);
	});

	return result;
}
