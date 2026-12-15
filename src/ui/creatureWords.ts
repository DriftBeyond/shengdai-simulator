/**
 * 动物园的嘴边飘字：跟唱歌、说话、嘴打鼓一个规矩——字跟着声音走，声音不跟着字走。
 * 点动物/叫法的那一下，拟声字立刻从嘴边（大象是象鼻尖）出生；叫声持续时，
 * 按叫法的快慢一个一个往外冒（颤音冒得密、隆隆声冒得疏），霓虹随机色，
 * 往上飘走、变小、淡掉，字与字之间死守空位不贴脸。停叫就不再冒新字。
 */
import { useStore } from "./store";
import { liveTelemetry } from "./creatureLive";
import { cancelFlutePhrase, flutePhraseActive, fluteWordNow } from "./flutePhrase";
import { callOno, creatureOno } from "./zh";
import { advanceTrail, type MouthWord, type Trail } from "./mouthWords";
import { label } from "./render/vector";

/** 每种叫法冒字的间隔（毫秒）：颤音密、长鸣疏，跟声音本身的节奏走 */
const CADENCE: Record<string, number> = {
  "songbird:flute": 520,
  "songbird:trill": 190,
  "songbird:chirps": 240,
  "songbird:buzz": 320,
  "seal:trill": 460,
  "seal:zap": 900,
  "seal:whistle": 520,
  "seal:chug": 380,
  "alligator:bellow": 560,
  "alligator:growl": 480,
  "alligator:hiss": 420,
  "alligator:dance": 620,
  "elephant:rumble": 760,
  "elephant:trumpet": 560,
  "elephant:squeak": 420,
};

let counter = 0;
let current: MouthWord | null = null;
let manual: (MouthWord & { until: number }) | null = null;
let nextAt = 0;
let lastKey = "";

/** 点动物/叫法（或长按连叫的每一下）时报一声：拟声字立刻从嘴边飘出来 */
export function noteCreatureCall(creature: string, call: string): void {
  // 长笛乐句的飘字归乐句自己管（逐音飘字，声音真起来才出字），这里不冒拟声字
  if (creature === "songbird" && call === "flute") return;
  cancelFlutePhrase();
  const now = performance.now();
  manual = { key: ++counter, text: callOno(creature, call), until: now + (CADENCE[`${creature}:${call}`] ?? 480) };
  nextAt = manual.until;
  lastKey = `${creature}:${call}`;
}

/** 停叫：不再冒新字，已经飘出去的自己淡掉；长笛乐句的飘字也一起停 */
export function noteCreatureStop(): void {
  cancelFlutePhrase();
  manual = null;
  current = null;
  lastKey = "";
}

/** 此刻嘴边该飘的字：长笛乐句逐音的字优先，其次手点的，再其次引擎正响的叫声/持续送气 */
function creatureWordNow(): MouthWord | null {
  const flute = fluteWordNow();
  if (flute) return flute;
  // 乐句进行中字与字之间的空档：不许通用拟声字插进来
  if (flutePhraseActive()) return null;
  const now = performance.now();
  if (manual && now < manual.until) return manual;
  manual = null;
  const creature = useStore.getState().creature;
  const live = liveTelemetry(creature);
  if (!live || (live.call === null && live.gate <= 0.05)) {
    current = null;
    lastKey = "";
    return null;
  }
  const key = live.call ? `${creature}:${live.call}` : `${creature}:hold`;
  if (key !== lastKey) {
    // 换了一种叫法（比如钢琴块触发的）：立刻冒一个，不等间隔
    lastKey = key;
    nextAt = 0;
  }
  if (now >= nextAt) {
    const cadence = live.call ? (CADENCE[key] ?? 480) : 620;
    current = { key: ++counter, text: live.call ? callOno(creature, live.call) : creatureOno(creature) };
    nextAt = now + cadence;
  }
  return current;
}

/**
 * 飘字绘制器：CreatureView 每帧把嘴巴的屏幕坐标递进来，
 * 字从嘴边出生，往左上方飘（动物嘴都在右边，左边是空地），不叠字。
 */
export function createCreatureWords() {
  const trail: Trail = { entries: [] };
  let clock = 0;
  let lastDraw = 0;
  let lastCreature = "";
  return (ctx: CanvasRenderingContext2D, w: number, h: number, dt: number, creature: string, mouth: { x: number; y: number }) => {
    const real = performance.now();
    // 切去别的页签再回来、或换了动物：旧字别还飘着，从干净的开始
    if ((lastDraw && real - lastDraw > 1500) || creature !== lastCreature) trail.entries.length = 0;
    lastDraw = real;
    lastCreature = creature;
    clock += dt;
    advanceTrail(trail, creatureWordNow(), clock);
    if (trail.entries.length === 0) return;

    const base = Math.max(32, Math.min(52, h * 0.17));
    const slot = base * 1.18;
    const speed = base * 4.6;
    // 飘向左上方；大象鼻尖在右下，字顺着象鼻往上飘，稍微偏左不贴边
    const dir = creature === "elephant" ? { x: -0.32, y: -1 } : { x: -0.58, y: -1 };
    const len = Math.hypot(dir.x, dir.y);
    const ux = dir.x / len;
    const uy = dir.y / len;

    for (const e of trail.entries) {
      if (e.left === null) {
        const cap = slot * 0.92;
        e.dist += speed * dt * Math.max(0, 1 - e.dist / cap);
      } else {
        e.dist += speed * 1.18 * dt;
      }
    }
    // 死守空位：前一个字没飘够一个空位就被顶出去，绝不贴脸
    for (let i = trail.entries.length - 2; i >= 0; i--) {
      const newer = trail.entries[i + 1];
      const older = trail.entries[i];
      if (newer && older && older.dist < newer.dist + slot) older.dist = newer.dist + slot;
    }

    for (const e of trail.entries) {
      const pop = 0.82 + 0.18 * Math.min(1, (clock - e.born) / 0.12);
      const shrink = Math.max(0.5, 1 - e.dist / (base * 6));
      const size = base * pop * shrink;
      let alpha = e.left === null ? 1 : 1 - Math.min(1, Math.max(0, (clock - e.left - 0.28) / 0.57));
      const x = mouth.x + ux * e.dist;
      const y = mouth.y + uy * e.dist;
      // 飘到画面边上提前淡，免得半个字卡在边上
      alpha *= Math.min(1, Math.max(0, Math.min(x, w - x, y) / (base * 0.9)));
      if (alpha <= 0.01) continue;
      label(ctx, e.word.text, x, y, { size, color: e.color, weight: "m", ls: 0.05, alpha, align: "center", moving: true });
    }
  };
}
