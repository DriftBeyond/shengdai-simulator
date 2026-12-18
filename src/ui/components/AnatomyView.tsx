// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
import { useEffect, useRef, useState } from "react";
import { recording } from "../../song/record.ts";
import { AnatomyRenderer, type FaceView, type HandleId, type Slot } from "../render/anatomy.ts";
import { Glow } from "../render/vector.ts";
import { engine } from "../../audio/AudioEngine.ts";
import { currentRevision, inPlugin } from "../../audio/pluginBridge.ts";
import { sameBody } from "../body.ts";
import { useStore } from "../store.ts";
import { VoiceModel } from "../analysis.ts";
import { useModel } from "../useModel.ts";
import { cssScale } from "../useCanvas.ts";
import { V } from "../colors.ts";
import type { HumanArtic, HumanFrame } from "../../wasm/types.ts";
import type { TelemetryMessage } from "../../worklet/protocol.ts";

/** What the four readouts under the chin show; a mode can pass its own. */
export type SlotsFn = (m: VoiceModel, a: HumanArtic, f: HumanFrame, formants: number[], tele: TelemetryMessage | null) => Slot[];
/** The small lines under the formants; a mode can pass its own. */
export type InfoFn = (m: VoiceModel, f: HumanFrame, tele: TelemetryMessage | null) => string[];

/** drawn over the face each frame, before the glow (Sing and Speak write the words at the mouth) */
export type OverlayFn = (ctx: CanvasRenderingContext2D, r: FaceView, m: VoiceModel, f: HumanFrame, a: HumanArtic, size: { w: number; h: number; dt: number }) => void;

/** the tract's length and mouth opening, then the live pitch and lungs */
export const tractInfo: InfoFn = (_m, f, tele) => {
  const info = [`声道 ${f.length.toFixed(1)} cm`, `嘴巴 ${f.lipArea.toFixed(1)} cm²`];
  if (tele) info.push(`基频 ${tele.t.f0.toFixed(1)} Hz`, `肺压 ${tele.t.pLung.toFixed(1)} cmH₂O`);
  return info;
};

/**
 * 元音垫只标六个拼音地标：a o e i u ü。右边是引擎里校准好的对应元音
 * （拼音 e 是 [ɤ]、ü 是 [y]），位置按这具身体实际发出的共振峰摆。
 * 界面上不出现外国音标；拖动插值内部仍用全部校准元音，声音不变。
 */
export const PINYIN_VOWELS: readonly (readonly [string, string])[] = [
  ["a", "a"],
  ["o", "o"],
  ["e", "ɤ"],
  ["i", "i"],
  ["u", "u"],
  ["ü", "y"],
];

/** 离 (F1, F2) 最近的拼音地标，和元音垫同一把尺子 */
export function nearestVowel(m: VoiceModel, F1: number, F2: number): string {
  let best = "", bd = Infinity;
  for (const [pinyin, ipa] of PINYIN_VOWELS) {
    const v = m.vowels.find((x) => x.ipa === ipa);
    if (!v) continue;
    const d = Math.hypot(Math.log(F1 / v.F1) * 2.2, Math.log(F2 / v.F2));
    if (d < bd) {
      bd = d;
      best = pinyin;
    }
  }
  return best;
}

/** Play mode: the tongue as its nearest vowel, then jaw, lips and soft palate */
export const articulatorSlots: SlotsFn = (m, a, f, formants) => [
  formants.length >= 2 ? { label: "舌头", value: nearestVowel(m, formants[0], formants[1]), color: V.green, ipa: true } : { label: "舌头", value: "-", color: V.green },
  { label: "下巴", value: a.jaw.toFixed(1), unit: "cm", color: V.red },
  { label: "嘴唇", value: a.lipAp.toFixed(1), unit: "cm", color: V.pink },
  f.velumPort > 0.02 ? { label: "软腭", value: f.velumPort.toFixed(2), unit: "cm²", color: V.white } : { label: "软腭", value: "闭合", color: V.white },
];

export function AnatomyView(props: { slots?: SlotsFn; info?: InfoFn; showFormants?: boolean; overlay?: OverlayFn; minimal?: boolean; paused?: boolean }) {
  // 跟 3D 共用常驻挂载（App.tsx FaceStage）：藏起来时只暂停绘制，不销毁
  const pausedRef = useRef(props.paused ?? false);
  pausedRef.current = props.paused ?? false;
  const overlayRef = useRef<OverlayFn | undefined>(props.overlay);
  overlayRef.current = props.overlay;
  const minimalRef = useRef(props.minimal ?? false);
  minimalRef.current = props.minimal ?? false;
  const formantsRef = useRef(props.showFormants ?? true);
  formantsRef.current = props.showFormants ?? true;
  const slotsRef = useRef<SlotsFn>(props.slots ?? articulatorSlots);
  slotsRef.current = props.slots ?? articulatorSlots;
  const infoRef = useRef<InfoFn>(props.info ?? tractInfo);
  infoRef.current = props.info ?? tractInfo;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const model = useModel();
  const mode = useStore((s) => s.mode);
  /** 只有玩声带能拖剖面图：其他页签误拖会悄悄改掉姿势，还没处复位。插件里同理。 */
  const interactive = mode === "play";
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const [hover, setHover] = useState<HandleId | null>(null);
  const dragRef = useRef<{ id: HandleId; start: { x: number; y: number }; artic: HumanArtic; rev: number } | null>(null);
  const hoverRef = useRef<HandleId | null>(null);
  hoverRef.current = hover;
  const rendererRef = useRef<AnatomyRenderer | null>(null);

  useEffect(() => {
    if (!interactive) {
      dragRef.current = null;
      setHover(null);
    }
  }, [interactive]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const wrap = wrapRef.current!;
    const r = new AnatomyRenderer();
    const glow = new Glow();
    rendererRef.current = r;
    let w = 0, h = 0, dpr = 1;
    let sized = false;
    let bitmapTimer = 0;
    const fit = () => {
      const b = wrap.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = b.width;
      h = b.height;
      r.resize(w, h, minimalRef.current);
      // 抽屉换档时人头高度在过渡：每帧重设画布位图会清屏闪黑。
      // 过渡中先用旧位图拉伸着画（cssScale 按比例适配），停稳 160ms 后再设成精确尺寸。
      const applyBitmap = () => {
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        sized = true;
      };
      if (!sized) applyBitmap();
      else {
        clearTimeout(bitmapTimer);
        bitmapTimer = window.setTimeout(applyBitmap, 160);
      }
    };
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    let raf = 0;
    let last = performance.now();
    let fTick = 0;
    let formants: number[] = [];
    const loop = (now: number) => {
      if (pausedRef.current || document.hidden) {
        last = now;
        raf = requestAnimationFrame(loop);
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      // the face's expression keeps real time (a held note lasts as long at a low frame rate)
      const elapsed = Math.min(0.5, (now - last) / 1000);
      last = now;
      if (Math.min(2, window.devicePixelRatio || 1) !== dpr) fit();
      const st = useStore.getState();
      const tele = engine.latest && sameBody(engine.latest.body, st.body) ? engine.latest : null;
      const a = tele ? VoiceModel.articFromArray(tele.t.artic) : st.artic;
      r.face.update(tele, elapsed);
      const m = model.current;
      if (m && w > 0 && h > 0) {
        const f = m.frame(a);
        if (++fTick % 4 === 0 || formants.length === 0) formants = m.transfer(a).formants;
        const info = infoRef.current(m, f, tele);
        // recording a clip: the head without the measurements
        const clean = recording.on;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        cssScale(ctx, w, h);
        const minimal = minimalRef.current;
        const view = clean || minimal ? { ...st.view, calipers: false, grid: false } : st.view;
        const canEdit = interactiveRef.current;
        r.draw(ctx, m, f, a, tele, view, { hover: canEdit ? hoverRef.current : null, drag: canEdit ? (dragRef.current?.id ?? null) : null, showHandles: canEdit, dt, formants: formantsRef.current && !clean && !minimal ? formants : [], slots: clean || minimal ? [] : slotsRef.current(m, a, f, formants, tele), info: clean ? [] : info.map((s) => s.toUpperCase()) });
        overlayRef.current?.(ctx, r, m, f, a, { w, h, dt });
        glow.apply(canvas, ctx, dpr);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(bitmapTimer);
      ro.disconnect();
    };
  }, [model]);

  const pick = (e: React.PointerEvent): HandleId | null => {
    const r = rendererRef.current;
    const m = model.current;
    if (!r || !m) return null;
    const rect = canvasRef.current!.getBoundingClientRect();
    const p = r.toBody(e.clientX - rect.left, e.clientY - rect.top);
    const st = useStore.getState();
    const tele = engine.latest && sameBody(engine.latest.body, st.body) ? engine.latest : null;
    const a = tele ? VoiceModel.articFromArray(tele.t.artic) : st.artic;
    const f = m.frame(a);
    let best: HandleId | null = null;
    let bd = 22 / r.pxPerCm; // 22 px hit radius
    for (const h of r.handles(m, f, a)) {
      const d = Math.hypot(h.pos.x - p.x, h.pos.y - p.y);
      if (d < bd) {
        bd = d;
        best = h.id;
      }
    }
    return best;
  };

  const onDown = (e: React.PointerEvent) => {
    if (!interactiveRef.current) return;
    const id = pick(e);
    if (!id) return;
    const r = rendererRef.current!;
    const rect = canvasRef.current!.getBoundingClientRect();
    const p = r.toBody(e.clientX - rect.left, e.clientY - rect.top);
    (e.target as Element).setPointerCapture(e.pointerId);
    const st = useStore.getState();
    dragRef.current = { id, start: p, artic: { ...st.artic }, rev: currentRevision() };
    e.preventDefault();
    // A grab starts the audio, as the start overlay over the face did (until 704ed2c). The engine
    // is what keeps the tongue out of the palate and makes the sound: without it a drag moved only
    // the drawing, through the skull, in silence. In Play it breathes, as that overlay's button did.
    if (!st.started) void (st.mode === "play" && !st.hold ? st.toggleBreath() : st.start());
  };

  const onMove = (e: React.PointerEvent) => {
    if (!interactiveRef.current) return;
    const d = dragRef.current;
    const r = rendererRef.current;
    const m = model.current;
    if (!d) {
      const id = pick(e);
      if (id !== hover) setHover(id);
      return;
    }
    if (d.rev !== currentRevision()) {
      dragRef.current = null;
      return;
    }
    // until the audio runs nothing keeps the tongue in the mouth: the drag waits (or a failed start)
    if (!r || !m || !useStore.getState().started) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const p = r.toBody(e.clientX - rect.left, e.clientY - rect.top);
    const t = m.tract;
    const k = t.scale;
    const dx = (p.x - d.start.x) / k;
    const dy = (p.y - d.start.y) / k;
    const set = useStore.getState().setArtic;
    const a0 = d.artic;
    switch (d.id) {
      case "tongue": {
        const q = t.unP(p.x, p.y);
        set({ tbX: q.x, tbY: q.y });
        break;
      }
      case "tip": {
        const q = t.unP(p.x, p.y);
        set({ ttX: q.x, ttY: q.y }, false);
        break;
      }
      case "jaw":
        set({ jaw: clamp(a0.jaw - dy, -0.1, 2.6) });
        break;
      case "lips":
        if (e.shiftKey) set({ lipWidth: clamp(a0.lipWidth + dx * 0.6, 0, 1) });
        else set({ lipAp: clamp(a0.lipAp - dy * 1.2, -0.4, 2.4), lipProt: clamp(a0.lipProt + dx, -0.2, 1.5) });
        break;
      case "velum":
        set({ velum: clamp(a0.velum - dy * 0.9, 0, 1.4) });
        break;
      case "larynx":
        set({ larynx: clamp(a0.larynx + dy, -1.6, 1.6) });
        break;
    }
  };

  const onUp = (e: React.PointerEvent) => {
    if (dragRef.current) (e.target as Element).releasePointerCapture?.(e.pointerId);
    dragRef.current = null;
  };

  const onDouble = (e: React.MouseEvent) => {
    if (!interactiveRef.current) return;
    const id = pick(e as unknown as React.PointerEvent);
    if (id === "tip") useStore.getState().setArtic({}, true);
  };

  return (
    <div ref={wrapRef} className="anatomy" data-hover={interactive ? (hover ?? undefined) : undefined}>
      <canvas
        style={{ touchAction: interactive ? "none" : "pan-y" }}
        ref={canvasRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={onDouble}
        aria-label={interactive ? "声道剖面图。可以拖动舌体、舌尖、下巴、嘴唇、软腭和喉头的手柄。" : "声道剖面图。"}
        role="img"
      />
    </div>
  );
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
