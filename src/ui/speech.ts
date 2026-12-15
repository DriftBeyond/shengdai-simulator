// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
/**
 * Main-thread speech planning: text/IPA → phrases → gestural plan → worklet. In the plugin Rust plans
 * and plays, and this follows what it says (docs/plugin.md, "Speak").
 */
import { create } from "zustand";
import { inPlugin } from "../audio/pluginBridge.ts";
import type { BodyMix } from "../wasm/types.ts";
import { EnglishG2P, MandarinLexicon, finnishPhrases, hasHan, lyricsToSyllables, plannedCounts, turkishPhrases, type Lang, type Phrase } from "../wasm/engine.ts";
import { tokenizeIpa } from "../wasm/engine.ts";
import { planPhrases, type Plan, type Segment } from "../wasm/engine.ts";
import { engine } from "../audio/AudioEngine.ts";
import type { Gesture } from "../wasm/types.ts";
import { ipaPhraseTexts } from "./skipped.ts";
import { wordSpans, type WordSpan } from "./words.ts";
import { bodyWeights } from "./body.ts";
import { loadKeptSettings, saveKeptSettings, SPEECH_TEXT_MAX } from "./kept.ts";

export const g2p = new EnglishG2P();
/** the Mandarin front end's lexicon, loaded when lyrics first have Han characters */
export const zh = new MandarinLexicon();

interface SpeechState {
  text: string;
  /** the text is IPA */
  ipa: boolean;
  rate: number;
  /** in the plugin: the lines a note says, and the next one */
  lines: string[];
  cursor: number;
  edit: (e: { text?: string; ipa?: boolean; rate?: number }) => void;
  setCursor: (i: number) => void;
}

/** 说话语速的校准默认值：第一次打开是这个，语速旁点「重置」也回这个 */
export const SPEECH_RATE_DEFAULT = 0.85;

/** 上次打的说话文本和语速（统一存档，刷新不丢）；插件里不存 */
const KEPT_SPEECH = inPlugin ? {} : loadKeptSettings();

export const useSpeech = create<SpeechState>((set, get) => ({
  text: KEPT_SPEECH.speechText ?? "你好，这具声带会说中文。你拖一拖我的舌头试试。",
  ipa: false,
  rate: KEPT_SPEECH.speechRate ?? SPEECH_RATE_DEFAULT,
  lines: [],
  cursor: 0,
  edit: (e) => {
    set(e);
    if (inPlugin) {
      engine.pluginSpeech(e);
      return;
    }
    // 文本和语速一改就存；文本太长就不存新文本，免得把本地存储塞爆
    if (e.text !== undefined || e.rate !== undefined) {
      const s = get();
      saveKeptSettings({
        ...(s.text.length <= SPEECH_TEXT_MAX ? { speechText: s.text } : {}),
        speechRate: s.rate,
      });
    }
  },
  setCursor: (i) => {
    set({ cursor: i });
    engine.pluginSpeechCursor(i);
  },
}));

export interface SpokenPlan {
  plan: Plan;
  /** worklet-clock offset of the plan's time 0 (set when the worklet confirms) */
  offset: number | null;
  id: number;
  transcription: string;
  /** each word's span in the plan */
  words: WordSpan[];
}

let current: SpokenPlan | null = null;
/** the plan a stop cut short: its words are no longer being said */
let cutId = -1;
const listeners = new Set<(p: SpokenPlan | null) => void>();
engine.onPlanned((m) => {
  if (current && m.id === current.id) {
    current = { ...current, offset: m.t0 };
    for (const l of listeners) l(current);
  }
});

export function onPlan(l: (p: SpokenPlan | null) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function currentPlan(): SpokenPlan | null {
  return current;
}

export function ipaToPhrases(text: string): Phrase[] {
  return ipaPhraseTexts(text).map((p) => ({ segments: tokenizeIpa(p), intonation: "statement" as const, pause: 0.3, words: [] }));
}

export function transcribe(phrases: { segments: Segment[]; intonation?: string }[]): string {
  return phrases.map((p) => p.segments.map((s) => (s.stress === 1 ? "ˈ" : s.stress === 2 ? "ˌ" : "") + s.ipa + (s.wordEnd ? " " : "")).join("").trim() + (p.intonation === "question" ? "?" : "")).join(" | ");
}

export function speakPhrases(
  phrases: { segments: Segment[]; intonation?: "statement" | "question" | "flat"; pause?: number; words?: string[] }[],
  o: {
    body: BodyMix;
    rate: number;
    f0: number;
    englishSpeech?: boolean;
    retune?: (plan: Plan) => Gesture[];
    /** 嘴边喷字用的时间表（不给就按词算；中文按字算，一个一个出） */
    displayWords?: (plan: Plan) => WordSpan[];
  },
): SpokenPlan {
  const plan = planPhrases(phrases, { ...o, t0: 0 });
  const gestures = o.retune ? o.retune(plan) : plan.gestures;
  const id = engine.schedule({ gestures: gestures.map((g: Gesture) => ({ ...g, targets: { ...g.targets } })), segments: plan.segments, end: plan.end });
  current = { plan, offset: null, id, transcription: transcribe(phrases), words: o.displayWords ? o.displayWords(plan) : wordSpans(phrases, plan) };
  // 主线程兜底渲染时 planned 回话是同步的，current 还没赋值就到了：补上 offset
  if (engine.lastPlan && engine.lastPlan.id === id) current = { ...current, offset: engine.lastPlan.t0 };
  for (const l of listeners) l(current);
  return current;
}

/**
 * 中文（或中英混排）→ 短语：原版说话模式没接普通话，只有唱歌歌词接了汉字。
 * 这里借歌词前端把汉字读成音节，再拼回说话规划要的音段，并把四声画回去：
 * 引擎唱歌时不画声调（旋律说了算），但说话没声调就听不清，所以每个字的音高
 * 按声调走（一声高平、二声上扬、三声低沉、四声下坠、轻声短而轻），
 * 元音也拉够长，免得一个字只剩几十毫秒的韵母、糊成一团。
 */
interface ToneSpan {
  /** 韵母在全部音段里的下标（跨短语累计） */
  seg: number;
  /** 声调 1–5；非汉字音节为 null，走平调 */
  tone: number | null;
  /** 在整句里的位置 0–1，句调慢慢下沉用 */
  prog: number;
  /** 是不是问句的最后一个字 */
  questionEnd: boolean;
}

/** 声调曲线：[位置, 相对基频的半音] */
const TONE_CURVES: Record<number, [number, number][]> = {
  1: [[0, 3.2], [1, 3.2]],
  2: [[0, -0.6], [0.55, 1.6], [1, 3.8]],
  3: [[0, -0.2], [0.6, -2.6], [1, -1.6]],
  4: [[0, 4.2], [0.45, 1.2], [1, -1.8]],
  5: [[0, 0.4], [1, -0.4]],
};

export interface ZhSyllableSpan {
  text: string;
  /** 这个音节的音段在全部音段里的范围 [segStart, segEnd) */
  segStart: number;
  segEnd: number;
}

export function zhPhrases(text: string): { phrases: Phrase[]; spans: ToneSpan[]; syllables: ZhSyllableSpan[] } {
  const syls = lyricsToSyllables(text, "en");
  // 声调按汉字连排取（标点处断开，变调不跨句）；儿化音节一个音节吃两个字
  const toneQueue: number[] = [];
  for (const run of text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/gu) ?? []) toneQueue.push(...zh.tones(run));
  let toneAt = 0;
  const phrases: Phrase[] = [];
  const spans: ToneSpan[] = [];
  const syllables: ZhSyllableSpan[] = [];
  let segments: Segment[] = [];
  let words: string[] = [];
  let word = "";
  let segCount = 0;
  const flush = (intonation: "statement" | "question") => {
    if (word) words.push(word);
    word = "";
    if (segments.length) phrases.push({ segments, intonation, pause: 0.3, words });
    segments = [];
    words = [];
  };
  syls.forEach((s, si) => {
    const segStart = segCount;
    const hanCount = [...s.text].filter((c) => hasHan(c)).length;
    const tone = hanCount ? (toneQueue[toneAt] ?? 5) : null;
    toneAt += hanCount;
    for (const o of s.onset) {
      segments.push({ ...o });
      segCount++;
    }
    spans.push({ seg: segCount, tone, prog: syls.length > 1 ? si / (syls.length - 1) : 0, questionEnd: false });
    // 元音拉够长才听得清；轻声短一半
    segments.push({ ...s.nucleus, stress: 1, dur: tone === 5 ? 0.14 : 0.27 });
    segCount++;
    for (const c of s.coda) {
      segments.push({ ...c, dur: Math.max(c.dur ?? 0.07, 0.085) });
      segCount++;
    }
    syllables.push({ text: s.text, segStart, segEnd: segCount });
    word += s.text;
    if (s.wordEnd) {
      const last = segments[segments.length - 1];
      if (last) last.wordEnd = true;
      words.push(word);
      word = "";
    }
    if (s.phraseEnd) flush("statement");
  });
  const question = /[？?]\s*$/.test(text.trim());
  flush(question ? "question" : "statement");
  if (question && spans.length) spans[spans.length - 1].questionEnd = true;
  return { phrases, spans, syllables };
}

/** 中文嘴边喷字的时间表：一个音节（一个字）一个时间段，逐字出，不整句崩。
 *  只算显示时间，不动音段的 wordEnd（那个管发音，改了咬字会变）。 */
function zhDisplayWords(phrases: Phrase[], syllables: ZhSyllableSpan[]): (plan: Plan) => WordSpan[] {
  return (plan) => {
    const counts = plannedCounts(phrases.flatMap((p) => p.segments.map((s) => s.ipa)));
    const starts: number[] = [];
    let j = 0;
    for (const n of counts) {
      starts.push(j);
      j += n;
    }
    const out: WordSpan[] = [];
    for (const syl of syllables) {
      const first = plan.segments[starts[syl.segStart]];
      const lastSeg = syl.segEnd - 1;
      const last = plan.segments[starts[lastSeg] + counts[lastSeg] - 1];
      if (first && last) out.push({ text: syl.text, t0: first.t0, t1: last.t1 });
    }
    return out;
  };
}

/** 把规划好的音高手势换成四声曲线（其余手势原样）。 */
function toneGestures(phrases: Phrase[], spans: ToneSpan[], baseF0: number): (plan: Plan) => Gesture[] {
  return (plan) => {
    const counts = plannedCounts(phrases.flatMap((p) => p.segments.map((s) => s.ipa)));
    const starts: number[] = [];
    let j = 0;
    for (const n of counts) {
      starts.push(j);
      j += n;
    }
    const out: Gesture[] = plan.gestures.filter((g) => g.label !== "pitch");
    for (const span of spans) {
      const first = plan.segments[starts[span.seg]];
      const last = plan.segments[starts[span.seg] + counts[span.seg] - 1];
      if (!first || !last) continue;
      const t0 = Math.max(0, first.t0 - 0.02);
      const t1 = last.t1 + 0.03;
      const curve = span.tone === null ? [[0, 1.4], [1, 1.0]] as [number, number][] : TONE_CURVES[span.tone];
      const decl = -1.4 * span.prog;
      for (let k = 0; k < curve.length - 1; k++) {
        const [xa, va] = curve[k];
        const [xb, vb] = curve[k + 1];
        const lift = span.questionEnd && k === curve.length - 2 ? 2.2 : 0;
        out.push({
          t0: t0 + xa * (t1 - t0),
          t1: t0 + xb * (t1 - t0),
          rampIn: 0.045,
          rampOut: 0.045,
          strength: 2.2,
          targets: { f0: baseF0 * Math.pow(2, ((va + vb) / 2 + decl + lift) / 12) },
          label: "pitch",
        });
      }
    }
    return out;
  };
}

/** Say text: IPA, or words read as `lang` (English unless said). */
export async function speakText(text: string, o: { ipa: boolean; lang?: Lang; body: BodyMix; rate: number; f0: number }): Promise<SpokenPlan | null> {
  if (!text.trim()) return null;
  let phrases: Phrase[];
  if (!o.ipa && hasHan(text)) {
    await zh.load().catch(() => {});
    const zhPlan = zhPhrases(text);
    if (!zhPlan.phrases.length) return null;
    // 中文不走英文的弱读/送气规则，音高换成四声曲线
    return speakPhrases(zhPlan.phrases, { ...o, englishSpeech: false, retune: toneGestures(zhPlan.phrases, zhPlan.spans, o.f0), displayWords: zhDisplayWords(zhPlan.phrases, zhPlan.syllables) });
  } else if (o.ipa) phrases = ipaToPhrases(text);
  else if (o.lang === "tr") phrases = turkishPhrases(text);
  else if (o.lang === "fi") phrases = finnishPhrases(text);
  else {
    try {
      await g2p.load();
    } catch {
      // dictionary unavailable: the letter-to-sound rules still work
    }
    phrases = g2p.toPhrases(text);
  }
  if (!phrases.length) return null;
  return speakPhrases(phrases, { ...o, englishSpeech: o.ipa || (o.lang ?? "en") === "en" });
}

/**
 * 读音行显示什么：汉字给带声调的拼音（nǐ hǎo），英文等其他文字原样，
 * 中英混排各走各的。只管显示，念法核心不动；不用选语言，写什么认什么。
 */
export async function readingLine(text: string): Promise<string> {
  const t = text.trim();
  if (!t) return "";
  if (!hasHan(t)) return t.replace(/\s+/g, " ");
  await zh.load().catch(() => {});
  return t
    .replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/gu, (run) => ` ${zh.pinyin(run).join(" ")} `)
    .replace(/\s+/g, " ")
    .replace(/ ([，。！？、；：,.!?;:%）】」』])/g, "$1")
    .replace(/([，。！？、；：]) /g, "$1")
    .replace(/([（【「『]) /g, "$1")
    .trim();
}

/**
 * 拼音格子专用朗读：不借汉字念（借字念毛病一堆：ei 的「欸」词典读 ai、啊/呢是轻声
 * 一闪就没、声调各念各的、时长 0.27–0.54 秒差一倍）。每个格子按拼音本身的音段
 * 显式拼，一声高平调念满，时长统一到约 0.75 秒；音量按离线渲染实测的 RMS 给每格、
 * 每种嗓音（男/女/童）配一个肺压（breath）拉平，弱的（zh/ch/sh/z/c/s、ü）加压、
 * 响的（b/p/m）收压。语速滑杆不管格子，格子是参照音，永远一个速度。
 * 音段记号：o 普通声母 / a 送气 / f 擦音塞擦音 / n 鼻音边音 / v 元音 / c 鼻韵尾。
 */
type CellSegKind = "o" | "a" | "f" | "n" | "v" | "c";
const PINYIN_CELLS: Record<string, { segs: [string, CellSegKind][]; breath: [number, number, number] }> = {
  a: { segs: [["ʔ", "o"], ["a", "v"]], breath: [0.87,0.76,0.85] },
  o: { segs: [["ʔ", "o"], ["o", "v"]], breath: [0.78,0.92,1.13] },
  e: { segs: [["ʔ", "o"], ["ɤ", "v"]], breath: [0.97,0.96,1.38] },
  i: { segs: [["i", "v"]], breath: [1.13,0.97,1.72] },
  u: { segs: [["u̠", "v"]], breath: [1.01,1.24,1.72] },
  "ü": { segs: [["y", "v"]], breath: [1.38,1.37,1.9] },
  ai: { segs: [["ʔ", "o"], ["aɪ", "v"]], breath: [0.89,0.74,1] },
  ei: { segs: [["ʔ", "o"], ["eɪ", "v"]], breath: [0.98,0.89,1.33] },
  ui: { segs: [["u̠eɪ", "v"]], breath: [0.93,0.9,1.34] },
  ao: { segs: [["ʔ", "o"], ["aʊ̠", "v"]], breath: [0.91,0.79,0.95] },
  ou: { segs: [["ʔ", "o"], ["əʊ̠", "v"]], breath: [0.84,0.94,1.14] },
  iu: { segs: [["iəʊ̠", "v"]], breath: [0.86,0.9,1.14] },
  ie: { segs: [["iɛ", "v"]], breath: [0.85,0.65,1.28] },
  "üe": { segs: [["yɛ", "v"]], breath: [0.88,0.68,1.33] },
  an: { segs: [["ʔ", "o"], ["a", "v"], ["n", "c"]], breath: [0.97,0.87,1.01] },
  en: { segs: [["ʔ", "o"], ["ə", "v"], ["n", "c"]], breath: [0.86,1.04,1.22] },
  in: { segs: [["i", "v"], ["n", "c"]], breath: [1.2,1.07,1.81] },
  un: { segs: [["u̠ə", "v"], ["n", "c"]], breath: [0.9,1.03,1.27] },
  "ün": { segs: [["y", "v"], ["n", "c"]], breath: [1.39,1.4,1.93] },
  ang: { segs: [["ʔ", "o"], ["ɑ", "v"], ["ŋ", "c"]], breath: [0.94,0.87,0.97] },
  eng: { segs: [["ʔ", "o"], ["ɤ", "v"], ["ŋ", "c"]], breath: [1.07,1.07,1.54] },
  ing: { segs: [["i", "v"], ["ŋ", "c"]], breath: [1.19,1.07,1.79] },
  ong: { segs: [["ʔ", "o"], ["ʊ̠", "v"], ["ŋ", "c"]], breath: [1.16,1.07,1.46] },
  er: { segs: [["ʔ", "o"], ["əɝ", "v"]], breath: [0.88,0.92,1.26] },
  yi: { segs: [["i", "v"]], breath: [1.13,0.97,1.72] },
  wu: { segs: [["u̠", "v"]], breath: [1.01,1.24,1.72] },
  yu: { segs: [["y", "v"]], breath: [1.38,1.37,1.9] },
  ye: { segs: [["iɛ", "v"]], breath: [0.85,0.65,1.28] },
  yue: { segs: [["yɛ", "v"]], breath: [0.88,0.68,1.33] },
  yuan: { segs: [["yɛ", "v"], ["n", "c"]], breath: [0.99,0.81,1.45] },
  yin: { segs: [["i", "v"], ["n", "c"]], breath: [1.2,1.07,1.81] },
  yun: { segs: [["y", "v"], ["n", "c"]], breath: [1.39,1.4,1.93] },
  ying: { segs: [["i", "v"], ["ŋ", "c"]], breath: [1.19,1.07,1.79] },
  b: { segs: [["p", "o"], ["u̠ɔ", "v"]], breath: [0.79,0.61,1.21] },
  p: { segs: [["p", "a"], ["u̠ɔ", "v"]], breath: [0.8,0.61,1.23] },
  m: { segs: [["m", "n"], ["u̠ɔ", "v"]], breath: [0.79,0.61,1.21] },
  f: { segs: [["f", "f"], ["u̠", "v"]], breath: [1.12,1.35,1.93] },
  d: { segs: [["t", "o"], ["ɤ", "v"]], breath: [1.04,1,1.43] },
  t: { segs: [["t", "a"], ["ɤ", "v"]], breath: [1.09,1.06,1.52] },
  n: { segs: [["n", "n"], ["ɤ", "v"]], breath: [1.02,0.98,1.4] },
  l: { segs: [["l", "n"], ["ɤ", "v"]], breath: [0.99,0.97,1.4] },
  g: { segs: [["k", "o"], ["ɤ", "v"]], breath: [1.04,1.01,1.46] },
  k: { segs: [["k", "a"], ["ɤ", "v"]], breath: [1.1,1.07,1.53] },
  h: { segs: [["x", "f"], ["ɤ", "v"]], breath: [1.09,1.04,1.52] },
  j: { segs: [["tɕ", "f"], ["i", "v"]], breath: [1.26,1.1,1.96] },
  q: { segs: [["tɕ", "a"], ["i", "v"]], breath: [1.32,1.16,2.06] },
  x: { segs: [["ɕ", "f"], ["i", "v"]], breath: [1.25,1.1,1.96] },
  zh: { segs: [["tʂ", "f"], ["ʅ", "v"]], breath: [1.4,1.35,1.4] },
  ch: { segs: [["tʂ", "a"], ["ʅ", "v"]], breath: [1.46,1.42,1.48] },
  sh: { segs: [["ʂ", "f"], ["ʅ", "v"]], breath: [1.42,1.35,1.41] },
  r: { segs: [["ɻ", "n"], ["ʅ", "v"]], breath: [1.19,1.14,1.24] },
  z: { segs: [["ts", "f"], ["ɿ", "v"]], breath: [1.42,1.33,2.1] },
  c: { segs: [["ts", "a"], ["ɿ", "v"]], breath: [1.46,1.39,2.1] },
  s: { segs: [["s", "f"], ["ɿ", "v"]], breath: [1.43,1.33,2.1] },
  y: { segs: [["i", "v"]], breath: [1.13,0.97,1.72] },
  w: { segs: [["u̠", "v"]], breath: [1.01,1.24,1.72] },
};

function cellSegments(spec: [string, CellSegKind][]): Segment[] {
  const hasCoda = spec.some(([, k]) => k === "c");
  const hasOnset = spec.some(([ipa, k]) => k !== "v" && k !== "c" && ipa !== "ʔ");
  return spec.map(([ipa, k]): Segment => {
    if (k === "v") return { ipa, stress: 1, dur: hasCoda ? 0.46 : hasOnset ? 0.58 : 0.64 };
    if (k === "c") return { ipa, dur: 0.22 };
    if (k === "a") return { ipa, aspirated: true, vot: 0.09 };
    if (k === "f") return { ipa, dur: 0.14, aspirated: false };
    if (k === "n") return { ipa, dur: 0.13 };
    return { ipa, aspirated: false };
  });
}

/** 念一个拼音格子（韵母/声母）：一声念满、时长音量拉齐，男声女声童声各有校准。 */
export function speakPinyinCell(py: string, han: string, o: { body: BodyMix; f0: number }): SpokenPlan | null {
  const cell = PINYIN_CELLS[py];
  if (!cell) return null;
  const weights = bodyWeights(o.body);
  const breath = Math.exp(
    weights.reduce((sum, [name, w], i) => sum + w * Math.log(cell.breath[i]), 0),
  );
  const phrases = [{ segments: cellSegments(cell.segs), intonation: "flat" as const, pause: 0.2, words: [han] }];
  return speakPhrases(phrases, {
    body: o.body,
    rate: 1,
    f0: o.f0,
    englishSpeech: false,
    retune: (plan) => [
      ...plan.gestures.filter((g) => g.label !== "pitch"),
      {
        t0: 0, t1: plan.end, rampIn: 0.06, rampOut: 0.06, strength: 3,
        targets: { breath }, label: "level",
      },
      {
        t0: 0, t1: plan.end, rampIn: 0.04, rampOut: 0.04, strength: 2.2,
        targets: { f0: o.f0 * Math.pow(2, 3.2 / 12) }, label: "pitch",
      },
    ],
    displayWords: (plan) => [{ text: han, t0: 0.02, t1: plan.end }],
  });
}

export function stopSpeaking(): void {
  engine.stopSpeech();
  if (current) cutId = current.id;
}

/** Whether an utterance is sounding: scheduled (or waiting for the worklet) and not over or stopped. */
export function speakingNow(): boolean {
  const p = current;
  if (!p || p.id === cutId) return false;
  const t = engine.voiceClock();
  if (p.offset === null || t === null) return true;
  return t - p.offset < p.plan.end;
}

/** The word being spoken now (null between words and once the speech is over or stopped). */
export function spokenWordNow(): { key: string; text: string } | null {
  const p = current;
  const t = engine.voiceClock();
  if (!p || p.offset === null || t === null || p.id === cutId) return null;
  const pt = t - p.offset;
  const i = p.words.findIndex((w) => pt >= w.t0 && pt < w.t1);
  return i < 0 ? null : { key: `${p.id}:${i}`, text: p.words[i].text };
}

// ---- in the plugin: what Rust is saying

/** `spokenLine` values: bridge's NOT_SPEAKING and SAYING_PAD. */
const NOT_SPEAKING = -1, SAYING_PAD = -2;
let spokenSerial = -1;

/** Rust's spoken serial changed: fetch that plan, unless it has been replaced since it started. */
export async function followSpoken(serial: number, line: number, generation: number, t0: number): Promise<void> {
  if (serial === spokenSerial) return;
  spokenSerial = serial;
  // what was sounding has stopped, whether or not the reply below is usable
  if (current) cutId = current.id;
  if (line === NOT_SPEAKING) return;
  const r = await fetch(line === SAYING_PAD ? "/speech/pad" : `/speech/${line}`, { cache: "no-store" });
  if (!r.ok) return;
  const got = (await r.json()) as { generation: number; phrases: Phrase[]; plan: Plan };
  // a plan from another generation isn't what's sounding, and another line may have started by now
  if (got.generation !== generation || serial !== spokenSerial) return;
  current = { plan: got.plan, offset: t0, id: serial, transcription: transcribe(got.phrases), words: wordSpans(got.phrases, got.plan) };
  for (const l of listeners) l(current);
}
