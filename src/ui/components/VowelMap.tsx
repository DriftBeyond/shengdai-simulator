// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
import { useRef } from "react";
import { usePhosphor } from "../usePhosphor.ts";
import { engine } from "../../audio/AudioEngine.ts";
import { currentRevision } from "../../audio/pluginBridge.ts";
import { useStore } from "../store.ts";
import { blendLog, sameBody, type BodyMix } from "../body.ts";
import { useModel } from "../useModel.ts";
import { VoiceModel } from "../analysis.ts";
import { TEXT, V } from "../colors.ts";
import { beamPts, handle, label, type Pt, seg } from "../render/vector.ts";
import { nearestVowel, PINYIN_VOWELS } from "./AnatomyView.tsx";

/**
 * 拼音元音垫：一张舌头地图，只标 a o e i u ü 六个地标，位置按这具身体
 * 实际发出的共振峰摆（左舌头靠前、右靠后、上嘴巴小、下嘴巴大）。
 * 拖动在地标之间变形口型；绿圈是当前声道测到的位置，带一条 fading 轨迹。
 * 最近的地标变绿。外国音标一个不留。
 */
export function VowelMap() {
  const model = useModel();
  const dragging = useRef<number | null>(null);
  const range = () => {
    const b = useStore.getState().body;
    const at = (male: number, female: number, child: number) => blendLog(b, { male, female, child });
    return { f1: [at(230, 280, 300), at(950, 1150, 1250)], f2: [at(700, 800, 900), at(2700, 3200, 3500)] };
  };
  const toXY = (F1: number, F2: number, w: number, h: number) => {
    const r = range();
    const pad = 18;
    const x = pad + ((Math.log(r.f2[1]) - Math.log(F2)) / (Math.log(r.f2[1]) - Math.log(r.f2[0]))) * (w - 2 * pad);
    const y = pad + ((Math.log(F1) - Math.log(r.f1[0])) / (Math.log(r.f1[1]) - Math.log(r.f1[0]))) * (h - 2 * pad);
    return { x, y };
  };
  const fromXY = (x: number, y: number, w: number, h: number) => {
    const r = range();
    const pad = 18;
    const u = Math.min(1, Math.max(0, (x - pad) / (w - 2 * pad)));
    const v = Math.min(1, Math.max(0, (y - pad) / (h - 2 * pad)));
    const F2 = Math.exp(Math.log(r.f2[1]) - u * (Math.log(r.f2[1]) - Math.log(r.f2[0])));
    const F1 = Math.exp(Math.log(r.f1[0]) + v * (Math.log(r.f1[1]) - Math.log(r.f1[0])));
    return { F1, F2 };
  };
  /** recent (F1, F2) of the live tract, so the trail survives resizes and fades out */
  const trail = useRef<{ F1: number; F2: number; t: number; body: BodyMix }[]>([]);
  const ref = usePhosphor(({ ctx, w, h }) => {
    const m = model.current;
    if (!m) return;
    const st = useStore.getState();
    // 元音梯形框：按垫子比例画，不按赫兹写死。旧框四个角是写死的赫兹数，
    // 不随嗓音缩放，女声童声的量程一放大框就缩到字母里边，a o u e 全跑到框外。
    // 六个字母三副嗓子量过（归一化位置 u 横 v 纵）：i 最左 u≈0.09、ü 最高
    // v≈0.16、o 最右 u≈0.83、a 最低 v≈0.83；下面四角连字形一起包住，
    // 男声女声童声都一样，字母不压边、不出框。
    const corners = [
      { x: 12, y: 10 },
      { x: w - 12, y: 10 },
      { x: w * 0.88, y: h - 10 },
      { x: w * 0.2, y: h - 10 },
    ];
    beamPts(ctx, corners.map((p) => [p.x, p.y] as Pt), V.blueDim, 1, { close: true, alpha: 0.9 });
    const tele = engine.latest && sameBody(engine.latest.body, st.body) ? engine.latest : null;
    const a = tele ? VoiceModel.articFromArray(tele.t.artic) : st.artic;
    const fm = m.transfer(a).formants;
    const live = fm.length >= 2 ? toXY(fm[0], fm[1], w, h) : null;
    const near = fm.length >= 2 ? nearestVowel(m, fm[0], fm[1]) : "";
    // 六个拼音地标：字大、留白足、互不重叠；最近的那个变绿
    const size = Math.max(22, Math.min(34, w / 11, h / 5.2));
    for (const [pinyin, ipa] of PINYIN_VOWELS) {
      const v = m.vowels.find((x) => x.ipa === ipa);
      if (!v) continue;
      const p = toXY(v.F1, v.F2, w, h);
      const x = Math.min(w - 26, Math.max(26, p.x));
      const y = Math.min(h - 24, Math.max(24, p.y));
      label(ctx, pinyin, x, y, {
        size,
        color: pinyin === near ? V.green : TEXT.secondary,
        align: "center",
        baseline: "middle",
        weight: "m",
      });
    }
    if (live) {
      // where the tongue has been: a trail of the last 1.5 s, fading with age
      const now = performance.now();
      const tr = (trail.current = trail.current.filter((p) => sameBody(p.body, st.body) && now - p.t < 1500));
      const last = tr[tr.length - 1];
      if (!last || Math.abs(Math.log(last.F1 / fm[0])) + Math.abs(Math.log(last.F2 / fm[1])) > 0.004) tr.push({ F1: fm[0], F2: fm[1], t: now, body: st.body });
      for (let i = 1; i < tr.length; i++) {
        const p0 = toXY(tr[i - 1].F1, tr[i - 1].F2, w, h), p1 = toXY(tr[i].F1, tr[i].F2, w, h);
        seg(ctx, p0.x, p0.y, p1.x, p1.y, V.green, 1.2, { alpha: 0.7 * (1 - (now - tr[i].t) / 1500) });
      }
      handle(ctx, live.x, live.y, V.green, 8);
    }
  });

  const apply = (e: React.PointerEvent) => {
    const m = model.current;
    if (!m) return;
    const r = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const { F1, F2 } = fromXY(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    useStore.getState().setArtic(m.articForFormants(F1, F2), true);
  };

  return (
    <canvas
      style={{ touchAction: "none" }}
      ref={ref}
      className="vowel-map"
      onPointerDown={(e) => {
        dragging.current = currentRevision();
        (e.target as Element).setPointerCapture(e.pointerId);
        // 没启动过就直接拖：顺手把声音和呼吸打开，不用先点别的按钮
        const st = useStore.getState();
        if (!st.started && !st.hold) void st.toggleBreath();
        apply(e);
      }}
      onPointerMove={(e) => {
        if (dragging.current === null) return;
        if (dragging.current !== currentRevision()) {
          dragging.current = null;
          return;
        }
        apply(e);
      }}
      onPointerUp={() => (dragging.current = null)}
      onPointerCancel={() => (dragging.current = null)}
      aria-label="拼音元音垫。拖动圆点，在 a、o、e、i、u、ü 之间变形口型。"
      role="slider"
      aria-valuetext="元音位置"
    />
  );
}
