/**
 * 统一存档：音量、嗓音、说话文本与语速、动物与动物参数，刷新不丢。
 * 跟歌词（shengdai-sing）、节拍（shengdai-beat）一个规矩：存浏览器本地，
 * 读的时候逐项验，存坏了就当没存、用默认值，绝不因为存档把页面弄挂。
 * 插件里不存（跟歌词、节拍一样，工程自己管状态，多个实例共用一份存储会串）。
 */

const KEPT = "shengdai-settings";

/** 说话文本存档上限：超了就不存新文本（旧存档保留），免得把本地存储塞爆 */
export const SPEECH_TEXT_MAX = 4000;

/** 有人头的四页（动物园没有 3D 开关）：每页的 3D 各记各的，互不串页 */
export type ThreeDMode = "sing" | "play" | "speak" | "beatbox";

export interface KeptSettings {
  /** 主音量 0–1 */
  volume?: number;
  /** 嗓音混合权重（男/女/童的连续身体） */
  body?: { female: number; child: number };
  /** 当前动物 id */
  creature?: string;
  /** 每只动物调过的参数：动物 id → 参数 key → 值 */
  cparams?: Record<string, Record<string, number>>;
  /** 说话页文本 */
  speechText?: string;
  /** 说话语速 */
  speechRate?: number;
  /** 旧版全局 3D 开关：只当迁移底子，读到 threeDByMode 后不再用它 */
  threeD?: boolean;
  /** 每页人头用原作者 3D（true）还是剖面图（false），四页各记各的 */
  threeDByMode?: Partial<Record<ThreeDMode, boolean>>;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function cleanCparams(v: unknown): Record<string, Record<string, number>> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, Record<string, number>> = {};
  for (const [creature, params] of Object.entries(v as Record<string, unknown>)) {
    if (!params || typeof params !== "object" || Array.isArray(params)) continue;
    const clean: Record<string, number> = {};
    for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
      if (finite(value)) clean[key] = value;
    }
    if (Object.keys(clean).length) out[creature] = clean;
  }
  return Object.keys(out).length ? out : undefined;
}

/** 读存档：逐项验，坏的丢掉、好的留下；没有存档返回空对象 */
export function loadKeptSettings(): KeptSettings {
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Record<string, unknown> | null;
    if (!k || typeof k !== "object") return {};
    const out: KeptSettings = {};
    if (finite(k.volume)) out.volume = clamp(k.volume, 0, 1);
    const b = k.body as Record<string, unknown> | null;
    if (b && typeof b === "object" && finite(b.female) && finite(b.child)) {
      out.body = { female: clamp(b.female, 0, 1), child: clamp(b.child, 0, 1) };
    }
    if (typeof k.creature === "string" && k.creature) out.creature = k.creature;
    const cparams = cleanCparams(k.cparams);
    if (cparams) out.cparams = cparams;
    if (typeof k.speechText === "string" && k.speechText.length <= SPEECH_TEXT_MAX) {
      out.speechText = k.speechText;
    }
    if (finite(k.speechRate)) out.speechRate = clamp(k.speechRate, 0.5, 1.8);
    if (typeof k.threeD === "boolean") out.threeD = k.threeD;
    const byMode = k.threeDByMode as Record<string, unknown> | null;
    if (byMode && typeof byMode === "object" && !Array.isArray(byMode)) {
      const clean: Partial<Record<ThreeDMode, boolean>> = {};
      for (const m of ["sing", "play", "speak", "beatbox"] as const) {
        if (typeof byMode[m] === "boolean") clean[m] = byMode[m];
      }
      if (Object.keys(clean).length) out.threeDByMode = clean;
    }
    return out;
  } catch {
    return {}; // 没存档或存坏了：用默认值
  }
}

/** 存一小片：跟已有存档合并，各页只写自己那份，不互相覆盖 */
export function saveKeptSettings(patch: KeptSettings): void {
  try {
    const next = { ...loadKeptSettings(), ...patch };
    localStorage.setItem(KEPT, JSON.stringify(next));
  } catch {
    // 存不下也不耽误玩
  }
}
