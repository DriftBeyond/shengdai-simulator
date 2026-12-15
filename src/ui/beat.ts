/**
 * 嘴打鼓的数据层：预设节奏、拟声字、存档。
 * 声音本身全是引擎的（底鼓/军鼓/踩镲…共十种），这里只管界面这一层：
 * 预设就是原作者 CHIMERA 自带的那七条（引擎目录里原样取，速度、摇摆、
 * 记谱一字不改），只把名字翻成中文，再加一条空白自己编；格子里和嘴边
 * 飘的都是拟声字，界面上不出现引擎的英文符号。编好的节奏加速度存浏览器
 * 本地，刷新不丢。
 */
import { BEAT_PRESETS, BEAT_SOUNDS, parseBeat, type BeatStep } from "../wasm/engine";

/** 节拍格子固定十六步：八格一行、两行，手指点得准 */
export const BEAT_STEPS = 16;

/** 每种声音的拟声字：格子里写它，打鼓时从嘴边飘出来的也是它 */
export const BEAT_ONO: Record<string, string> = {
  B: "咚",
  Pf: "哒",
  t: "呲",
  tss: "嘶",
  K: "咔",
  "^K": "咻",
  "!": "啧",
  "P!": "啵",
  kch: "嚓",
  m: "嗡",
};

export const beatOno = (id: string) => BEAT_ONO[id] ?? "咚";

export interface BeatPattern {
  /** 界面上的名字，也是存档里记的预置名 */
  label: string;
  bpm: number;
  swing: number;
  /** 引擎的节拍记谱（内部格式，不上界面）；空白为 null */
  text: string | null;
}

/** 原作者预设名的中文叫法（数据原样，名字翻中文） */
const PRESET_ZH: Record<string, string> = {
  "Boots and cats": "经典咚哒",
  "Four on the floor": "四踩底鼓",
  Breakbeat: "碎拍律动",
  "Rimshot shuffle": "边鼓摇摆",
  "Inward snare": "吸气军鼓",
  "Clicks and pops": "啧啵弹舌",
  "Hum bass": "哼鸣低音",
};

/** 原作者自带的七条预设节奏加空白，跟唱歌页预设歌一样点选切换 */
export const BEAT_PATTERNS: BeatPattern[] = [
  ...BEAT_PRESETS.map((p) => ({
    label: PRESET_ZH[p.name] ?? p.name,
    bpm: Math.round(p.bpm),
    swing: p.swing,
    text: p.text,
  })),
  { label: "空白", bpm: 108, swing: 0, text: null },
];

/** 打开嘴打鼓页的默认节奏：原作者的第一条，跟原版一样 */
export const DEFAULT_PATTERN = BEAT_PATTERNS[0] as BeatPattern;

/** 贴嘴麦效果默认开着：第一次打开和点「重置」都回这个 */
export const BEAT_MIC_DEFAULT = true;

/** 旧版三档存档名对到原作者预设上（记谱本来就是这三条），高亮不丢 */
const OLD_LABELS: Record<string, string> = { 慢速: "经典咚哒", 正常: "四踩底鼓", 快速: "碎拍律动" };

export function patternSteps(p: BeatPattern): (BeatStep | null)[] {
  if (!p.text) return Array.from({ length: BEAT_STEPS }, () => null);
  const steps = parseBeat(p.text).slice(0, BEAT_STEPS);
  while (steps.length < BEAT_STEPS) steps.push(null);
  return steps;
}

/* ---------------- 存档：节奏、速度、摇摆、贴嘴麦，刷新不丢 ---------------- */

const KEPT = "shengdai-beat";

export interface KeptBeat {
  steps: (BeatStep | null)[];
  bpm: number;
  swing: number;
  preset: string | null;
  mic: boolean;
}

const KNOWN_IDS = new Set(BEAT_SOUNDS.map((s) => s.id));

function cleanStep(v: unknown): BeatStep | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  if (typeof s.id !== "string" || !KNOWN_IDS.has(s.id)) return null;
  const step: BeatStep = { id: s.id };
  if (typeof s.note === "number" && Number.isFinite(s.note)) step.note = s.note;
  if (typeof s.accent === "number" && Number.isFinite(s.accent)) step.accent = s.accent;
  return step;
}

export function loadKeptBeat(): KeptBeat | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Record<string, unknown> | null;
    if (!k || !Array.isArray(k.steps)) return null;
    // 旧版长度有 8/16/32 三种：统一收成十六步，多了截、少了补空
    const steps = k.steps.slice(0, BEAT_STEPS).map(cleanStep);
    while (steps.length < BEAT_STEPS) steps.push(null);
    return {
      steps,
      bpm: typeof k.bpm === "number" && k.bpm >= 40 && k.bpm <= 240 ? Math.round(k.bpm) : DEFAULT_PATTERN.bpm,
      swing: typeof k.swing === "number" && k.swing >= 0 && k.swing <= 0.6 ? k.swing : 0,
      preset:
        typeof k.preset === "string"
          ? BEAT_PATTERNS.some((p) => p.label === k.preset)
            ? k.preset
            : (OLD_LABELS[k.preset] ?? null)
          : null,
      mic: typeof k.mic === "boolean" ? k.mic : BEAT_MIC_DEFAULT,
    };
  } catch {
    return null; // 没存档或存坏了：用默认节奏
  }
}

export function saveKeptBeat(k: KeptBeat): void {
  try {
    localStorage.setItem(KEPT, JSON.stringify(k));
  } catch {
    // 存不下也不耽误打鼓
  }
}
