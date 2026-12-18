// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
/**
 * 嘴边飘字：字跟着声音走——唱到哪个字、念到哪个字，哪个字才在发声那一瞬间从嘴边出生，
 * 然后往外飘走、慢慢变小、淡掉消失，像原作者那样，不钉在嘴边一个替换一个。
 * 声音是主时钟，动画永远迁就声音：字出得越密，前面的字被推得越快，
 * 相邻两个字之间死守一个空位，绝不贴脸糊成一坨。每个字随机抽一个霓虹色
 * （不跟上一个重色），带光晕——这是声带模拟器自己的招牌。
 */
import { hfont, label, seg } from "./render/vector.ts";
import type { OverlayFn } from "./components/AnatomyView.tsx";
import type { FaceView } from "./render/anatomy.ts";

/** What is being said now. `key` changes with each new syllable or word (equal text may repeat). */
export interface MouthWord {
  key: unknown;
  text: string;
}

/** 霓虹色板：都够亮，黑底上带光晕也看得清字 */
const NEON = ["#ff3b6b", "#ff8a00", "#ffe600", "#39ff6a", "#00e5ff", "#4d7cff", "#b26bff", "#ff4dff"] as const;

interface Entry {
  word: MouthWord;
  color: string;
  /** 喷出来的时刻（叠加层时钟），就是这个字发声的时刻 */
  born: number;
  /** 不再是当前字了的时刻；null = 还在唱/念这个字 */
  left: number | null;
  /** 已经飘离嘴边的距离（px），逐帧积分，免得换字时位置跳 */
  dist: number;
}

export interface Trail {
  entries: Entry[];
}

/** 一个字离开当前位之后，还飘多久彻底消失 */
const FADE_AFTER_LEFT = 0.85;

/**
 * The trail at `clock` given the word sounding now: a new key starts a new entry (with a fresh
 * random neon colour, never the previous entry's) and sends the last one off; the same key coming
 * back while its entry is still around brings it back in its own colour (a brief gap in what is
 * being said is not a new word). Entries that have floated off and faded are dropped.
 */
export function advanceTrail(t: Trail, word: MouthWord | null, clock: number): void {
  const e = t.entries;
  const top = e[e.length - 1];
  if (top && word && top.word.key === word.key) top.left = null;
  else {
    if (top && top.left === null) top.left = clock;
    if (word) {
      let color = NEON[Math.floor(Math.random() * NEON.length)];
      if (top && color === top.color) color = NEON[(NEON.indexOf(color) + 1) % NEON.length];
      e.push({ word, color, born: clock, left: null, dist: 0 });
    }
  }
  while (e.length > 0 && e[0].left !== null && clock - e[0].left > FADE_AFTER_LEFT) e.shift();
  while (e.length > 6) e.shift();
}

/**
 * An overlay writing `now()`'s words at the mouth as a floating trail: each word is born at the
 * lips the moment it sounds, drifts out (and slightly up), shrinks and fades away, with a kept
 * gap between neighbours however fast they come. `facing` is where the face looks on screen,
 * fixed or sampled each frame: 1 writes to the right of the lips, −1 to the left (a head turned
 * to face left), so the words always float into the open space in front of the mouth.
 */
export function mouthWords(
  now: () => MouthWord | null,
  facing: 1 | -1 | ((view: FaceView, lips: { x: number; y: number }) => 1 | -1) = 1,
  opts?: { /** 飘速倍率，逐帧取：嘴打鼓时跟节拍走，快打快飘不叠字 */ speed?: () => number },
): OverlayFn {
  const t: Trail = { entries: [] };
  let clock = 0;
  let lastDraw = 0;
  return (ctx, r, m, f, a, { w, h, dt }) => {
    // 切去别的页签再回来：旧字别还飘在嘴边，从干净的开始
    const real = performance.now();
    if (lastDraw && real - lastDraw > 1500) t.entries.length = 0;
    lastDraw = real;
    clock += dt;
    advanceTrail(t, now(), clock);
    if (t.entries.length === 0) return;
    const lips = r.handles(m, f, a).find((h) => h.id === "lips");
    if (!lips) return;
    const side = typeof facing === "function" ? facing(r, lips.pos) : facing;
    const lx = r.X(lips.pos), ly = r.Y(lips.pos);
    const x0 = lx + side * r.pxPerCm * 1.2;
    const ahead = side > 0 ? w - x0 - 14 : x0 - 14;
    const base = Math.max(30, Math.min(72, r.pxPerCm * 1.9));
    // 嘴前面塞不下一个字（放大时头占满屏、嘴贴着右边缘就是这样）：
    // 字照样从嘴边出生，贴着嘴往上飘，绝不打发到下巴底下去——
    // 飘到画面下边看着就像不是从嘴里出的（用户实机截图报的 bug）。
    const tight = ahead < base * 1.05;
    ctx.font = hfont(base, "m");

    // 每个字占的空位：至少一个字宽加间距，英文长词按它自己的宽度算
    const slotOf = (e: Entry) => Math.max(base * 1.22, ctx.measureText(e.word.text.toUpperCase()).width * 1.08 + base * 0.42);
    // 飘速：快一点。正常语速下正好飘出一个空位，下一个字才出生
    const speed = base * 5.6 * (opts?.speed?.() ?? 1);

    // 逐帧往外飘：当前字先飘出大半个空位就缓下来（长音时不跑没影），
    // 一旦让位就加速飘走。声音多快字就多密，动画自己加速，声音不等字。
    for (const e of t.entries) {
      if (e.left === null) {
        // 贴嘴上飘时当前字少飘一点，停在嘴边附近，别升到鼻子眼睛那儿去
        const cap = slotOf(e) * (tight ? 0.55 : 0.92);
        e.dist += speed * dt * Math.max(0, 1 - e.dist / cap);
      } else {
        e.dist += speed * 1.18 * dt;
      }
    }
    // 死守空位：从最新往最旧推，前一个字没飘够一个空位就被顶出去，绝不贴脸
    for (let i = t.entries.length - 2; i >= 0; i--) {
      const newer = t.entries[i + 1];
      const older = t.entries[i];
      const need = newer.dist + slotOf(newer);
      if (older.dist < need) older.dist = need;
    }

    // 最旧的先画，最新的压在最上面
    for (const e of t.entries) {
      const text = e.word.text.toUpperCase();
      const wide = ctx.measureText(text).width * 1.08;
      // 长词在嘴前放不下也走贴嘴上飘那条路，字号按整屏宽缩，位置始终在嘴边
      const snug = tight || wide > ahead;
      const room = snug ? w - 16 : ahead;
      const fit = wide > room ? (base * room) / wide : base;
      // 刚喷出来时轻轻放大一下，像从嘴里蹦出来；飘远了慢慢变小
      const pop = 0.82 + 0.18 * Math.min(1, (clock - e.born) / 0.12);
      const shrink = Math.max(0.5, 1 - e.dist / (base * 6.5));
      const size = fit * pop * shrink;
      const drawnWide = (wide * size) / base;
      // 当前字不淡；让位后飘一小段再淡掉，飘到画面边上也提前淡，免得半个字卡在边上
      let alpha = e.left === null ? 1 : 1 - Math.min(1, Math.max(0, (clock - e.left - 0.28) / (FADE_AFTER_LEFT - 0.28)));
      let x: number, y: number;
      if (snug) {
        // 出生点就是嘴唇：字贴在嘴边（放不下就往回挪到屏内、压一点脸颊），
        // 然后主要往上飘、只稍稍往外，旧字在上、新字在嘴边，像气泡一样排开
        const startX = Math.max(8, Math.min(lx + side * 6 - (side < 0 ? drawnWide : 0), w - 8 - drawnWide));
        x = Math.max(8, Math.min(startX + side * e.dist * 0.3, w - 8 - drawnWide));
        y = Math.max(size * 0.9, Math.min(h - 10, ly + size * 0.36 - e.dist * 0.5));
      } else {
        x = x0 + side * e.dist;
        const edgeRoom = side > 0 ? w - 6 - x : x - 6;
        alpha *= Math.min(1, Math.max(0, edgeRoom / (base * 1.1)));
        y = Math.max(size * 0.9, ly + size * 0.36 - e.dist * 0.17);
      }
      if (alpha <= 0.01) continue;
      const o = { size, color: e.color, weight: "m" as const, ls: 0.05, alpha, moving: true };
      label(ctx, text, x, y, { ...o, align: !snug && side < 0 ? "right" : "left" });
      // 嘴边那根虚线只连当前字：横飘连水平线，贴嘴上飘斜连回嘴唇，一眼看出字从嘴里出
      if (e.left === null) {
        if (snug) seg(ctx, lx + side * 8, ly, x + (side > 0 ? 2 : drawnWide - 2), y - size * 0.36, e.color, 1, { dash: [2, 5], alpha: 0.7 });
        else seg(ctx, lx + side * 10, ly, x - side * 10, ly, e.color, 1, { dash: [2, 5], alpha: 0.7 });
      }
    }
  };
}
