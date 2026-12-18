// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
/**
 * The face screen in 3D: the head, turned with the pointer (drag to turn, wheel or pinch to zoom,
 * right-drag to pan, double-click to go back). The articulators can't be dragged here; the 2D
 * view keeps the handles. three.js draws into its own canvas, which is copied into the screen's
 * 2D canvas each frame so the readouts, the words at the mouth and the glow pass are the 2D
 * view's own.
 */
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Anatomy3D } from "../render/anatomy3d.ts";
import { Petting } from "../render/petting.ts";
import { drawReadouts } from "../render/readouts.ts";
import { recording } from "../../song/record.ts";
import { Glow, label } from "../render/vector.ts";
import { engine } from "../../audio/AudioEngine.ts";
import { sameBody } from "../body.ts";
import { useStore } from "../store.ts";
import { VoiceModel } from "../analysis.ts";
import { useModel } from "../useModel.ts";
import { cssScale } from "../useCanvas.ts";
import { V } from "../colors.ts";
import { articulatorSlots, tractInfo, type InfoFn, type OverlayFn, type SlotsFn } from "./AnatomyView.tsx";
import type { ViewFlags } from "../render/anatomy.ts";
import type { HumanArtic } from "../../wasm/engine.ts";
import type { TelemetryMessage } from "../../worklet/protocol.ts";

/**
 * A head driven by something other than the live engine (the duet page's recordings): its own
 * body's model and view flags, and each frame's telemetry. `tele` null holds the head in `artic`
 * with the voice at rest; a new `epoch` (a seek) drops the face's and the airflow's history.
 */
export interface HeadFeed {
  model: VoiceModel;
  view: ViewFlags;
  frame(): { tele: TelemetryMessage | null; artic: HumanArtic; epoch: number };
  /** cap on the device pixel ratio (two heads on a phone draw half the pixels at 1.5) */
  maxDpr?: number;
  /** which way the head turns to show its face (see Anatomy3D.facing) */
  facing?: 1 | -1;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function AnatomyView3D(props: { slots?: SlotsFn; info?: InfoFn; showFormants?: boolean; overlay?: OverlayFn; feed?: HeadFeed; readouts?: boolean; view?: ViewFlags; minimal?: boolean; paused?: boolean }) {
  // 共用实例：切页/放大/进动物园不销毁，只暂停绘制（App.tsx 的 FaceStage 常驻挂载）
  const pausedRef = useRef(props.paused ?? false);
  pausedRef.current = props.paused ?? false;
  const feedRef = useRef<HeadFeed | undefined>(props.feed);
  feedRef.current = props.feed;
  // the live head's view flags, when not the face screen's toggles (the Song page's fixed look)
  const viewRef = useRef<ViewFlags | undefined>(props.view);
  viewRef.current = props.view;
  const readoutsRef = useRef(props.readouts ?? true);
  readoutsRef.current = props.readouts ?? true;
  // 手机版 minimal（跟 2D 同规矩）：不堆 F1/F2/F3 和四格读数，只留 info 一行，头居中占满
  const minimalRef = useRef(props.minimal ?? false);
  minimalRef.current = props.minimal ?? false;
  const overlayRef = useRef<OverlayFn | undefined>(props.overlay);
  overlayRef.current = props.overlay;
  const formantsRef = useRef(props.showFormants ?? true);
  formantsRef.current = props.showFormants ?? true;
  const slotsRef = useRef<SlotsFn>(props.slots ?? articulatorSlots);
  slotsRef.current = props.slots ?? articulatorSlots;
  const infoRef = useRef<InfoFn>(props.info ?? tractInfo);
  infoRef.current = props.info ?? tractInfo;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const model = useModel();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const wrap = wrapRef.current!;
    const glCanvas = document.createElement("canvas");
    let gl: THREE.WebGLRenderer;
    try {
      gl = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch {
      setFailed(true);
      return;
    }
    // the palette's sRGB values go straight through, as on the 2D screens
    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    gl.setClearColor(0x000000, 1);
    const r = new Anatomy3D();
    r.centred = minimalRef.current || !readoutsRef.current;
    r.facing = feedRef.current?.facing ?? 1;
    const glow = new Glow();
    const camera = r.camera;
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.8;
    controls.screenSpacePanning = true;
    controls.minDistance = 20;
    controls.maxDistance = 220;

    // camera moves (the opening turn from the side view, double-click home): orbit round the target
    const tween = { on: false, t: 0, dur: 1, p0: new THREE.Vector3(), q0: new THREE.Vector3(), p1: new THREE.Vector3(), q1: new THREE.Vector3() };
    const s0 = new THREE.Spherical(), s1 = new THREE.Spherical(), off = new THREE.Vector3();
    const moveTo = (pos: THREE.Vector3, target: THREE.Vector3, dur: number) => {
      tween.p0.copy(camera.position);
      tween.q0.copy(controls.target);
      tween.p1.copy(pos);
      tween.q1.copy(target);
      tween.t = 0;
      tween.dur = dur;
      tween.on = true;
    };
    const stepTween = (dt: number) => {
      if (!tween.on) return;
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const e = ease(tween.t);
      s0.setFromVector3(off.copy(tween.p0).sub(tween.q0));
      s1.setFromVector3(off.copy(tween.p1).sub(tween.q1));
      let dth = s1.theta - s0.theta;
      dth -= Math.round(dth / (2 * Math.PI)) * 2 * Math.PI;
      s0.set(s0.radius + (s1.radius - s0.radius) * e, s0.phi + (s1.phi - s0.phi) * e, s0.theta + dth * e);
      controls.target.lerpVectors(tween.q0, tween.q1, e);
      camera.position.copy(controls.target).add(off.setFromSpherical(s0));
      if (tween.t >= 1) tween.on = false;
    };
    controls.addEventListener("start", () => (tween.on = false));
    let posed: VoiceModel | null = null;
    /** the head centre the camera was placed for (a new body moves the view with it) */
    const posedTarget = new THREE.Vector3();
    const home = () => {
      const m = feedRef.current?.model ?? model.current;
      if (m) {
        const p = r.poses(m);
        moveTo(p.home, p.target, 0.9);
      }
    };
    canvas.addEventListener("dblclick", home);

    // petting: a mouse wiggled over the top of the head (no button down: that turns the head)
    const pet = new Petting();
    let crown: { x: number; y: number; cmPx: number } | null = null;
    let lastPt: [number, number] | null = null;
    const onHover = (e: PointerEvent) => {
      if (e.buttons !== 0 || e.pointerType === "touch" || !crown) {
        lastPt = null;
        return;
      }
      const p: [number, number] = [e.offsetX, e.offsetY];
      // over the crown: within 6 cm of its top, and not below the brow
      const near = Math.hypot(p[0] - crown.x, p[1] - crown.y) < 6 * crown.cmPx && p[1] < crown.y + 4.5 * crown.cmPx;
      if (near && lastPt) pet.stroke(Math.hypot(p[0] - lastPt[0], p[1] - lastPt[1]) / crown.cmPx);
      lastPt = near ? p : null;
    };
    const offHead = () => (lastPt = null);
    canvas.addEventListener("pointermove", onHover);
    canvas.addEventListener("pointerleave", offHead);

    let w = 0, h = 0, dpr = 1;
    // 手机治卡烫：像素比封顶 1.5（原 2 倍像素量近乎翻倍），画得慢再自适应往下走
    // 1.5 → 1.25 → 1，画得快且不掉帧再慢慢升回来，最高不超 1.5。
    let dprCap = 1.5;
    const maxDpr = () => Math.min(feedRef.current?.maxDpr ?? 1.5, dprCap, window.devicePixelRatio || 1);
    /** a fed head (no settings of its own to keep) goes back to its framing when its pane changes shape */
    let refit = false;
    const fit = () => {
      const b = wrap.getBoundingClientRect();
      dpr = maxDpr();
      refit = !!feedRef.current && (b.width !== w || b.height !== h);
      w = b.width;
      h = b.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      gl.setPixelRatio(dpr);
      gl.setSize(Math.max(1, w), Math.max(1, h), false);
      r.resize(Math.max(1, w), Math.max(1, h));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    let raf = 0;
    let last = performance.now();
    let fTick = 0;
    let formants: number[] = [];
    let epoch = -1;
    // 降帧不空转：出声/姿势在变时 30 帧，拖动转头和开场转头 60 帧，
    // 静止无声 10 帧（眨眼和眼神还在，只是慢一点采样），隐藏/暂停不画。
    let lastDraw = 0;
    let lastActive = performance.now();
    let pointerDown = false;
    const onPointerDown = () => (pointerDown = true);
    const onPointerUp = () => (pointerDown = false);
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    let lastArtic: unknown = null, lastBody: unknown = null, lastView: unknown = null;
    const prevCam = new THREE.Vector3();
    // 自适应像素比的账：画一帧的耗时均值 + 掉帧次数，每 90 帧活动帧结算一次
    let drawEma = 0, adaptFrames = 0, slowFrames = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (pausedRef.current || document.hidden) {
        last = now;
        return;
      }
      if (w <= 0 || h <= 0) {
        fit();
        if (w <= 0 || h <= 0) return;
      }
      const st = useStore.getState();
      const feed = feedRef.current;
      let tele: TelemetryMessage | null, a: HumanArtic;
      if (feed) {
        const fr = feed.frame();
        if (fr.epoch !== epoch) {
          epoch = fr.epoch;
          r.resetMotion();
        }
        tele = fr.tele;
        a = tele ? VoiceModel.articFromArray(tele.t.artic) : fr.artic;
      } else {
        tele = engine.latest && sameBody(engine.latest.body, st.body) ? engine.latest : null;
        a = tele ? VoiceModel.articFromArray(tele.t.artic) : st.artic;
      }
      const sounding = !!tele && (tele.t.voicing > 0.03 || tele.t.outRms > 0.004 || tele.t.gate > 0.05 || tele.t.active.length > 0);
      const changed = st.artic !== lastArtic || st.body !== lastBody || st.view !== lastView;
      if (sounding || changed || tween.on || pointerDown || pet.content > 0.02 || (st.mode === "beatbox" && st.beat.playing)) lastActive = now;
      const interacting = pointerDown || tween.on;
      const active = now - lastActive < 1200;
      const interval = interacting ? 1000 / 60 : active ? 1000 / 30 : 1000 / 10;
      if (lastDraw && now - lastDraw < interval - 1) return;
      const frameInterval = lastDraw ? now - lastDraw : interval;
      lastDraw = now;
      const drawStart = performance.now();
      // 低帧率时 dt 按真实间隔走（封顶 0.12 防切回来跳一大步），动画速度不变
      const dt = Math.min(0.12, (now - last) / 1000);
      // the face's expression keeps real time (a held note lasts as long at a low frame rate)
      const elapsed = Math.min(0.5, (now - last) / 1000);
      last = now;
      lastArtic = st.artic;
      lastBody = st.body;
      lastView = st.view;
      if (maxDpr() !== dpr) fit();
      // recording a clip: the head without the measurements
      const clean = !feed && recording.on;
      const view = feed ? feed.view : clean || minimalRef.current ? { ...(viewRef.current ?? st.view), calipers: false, grid: false } : (viewRef.current ?? st.view);
      r.face.content = pet.content;
      r.face.update(tele, elapsed);
      const m = feed ? feed.model : model.current;
      if (m && w > 0 && h > 0) {
        if (posed !== m) {
          const p = r.poses(m);
          if (!posed) {
            // open on the 2D view's side view, then turn to show the face
            camera.position.copy(p.side);
            controls.target.copy(p.target);
            moveTo(p.home, p.target, 1.6);
          } else {
            // another body: keep the view, centred on the new head
            off.copy(p.target).sub(posedTarget);
            camera.position.add(off);
            controls.target.add(off);
          }
          posedTarget.copy(p.target);
          posed = m;
        } else if (refit) {
          const p = r.poses(m);
          moveTo(p.home, p.target, 0.4);
        }
        refit = false;
        stepTween(dt);
        controls.update(dt);
        const f = m.frame(a);
        const readouts = readoutsRef.current && !clean && !minimalRef.current;
        if (readouts && (++fTick % 4 === 0 || formants.length === 0)) formants = m.transfer(a).formants;
        r.update(m, f, a, tele, view, dt);
        gl.render(r.scene, camera);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(glCanvas, 0, 0, canvas.width, canvas.height);
        cssScale(ctx, w, h);
        if (r.caliper) {
          const [cx, cy] = r.project(r.caliper.x, r.caliper.y, r.caliper.z);
          label(ctx, r.caliper.area <= 0.0005 ? "闭合" : `${r.caliper.area.toFixed(2)} cm²`, cx + 10, cy - 6, { size: 11, color: V.white, ls: 0.12 });
        }
        if (readouts) {
          const info = infoRef.current(m, f, tele).map((s) => s.toUpperCase());
          const slots = slotsRef.current(m, a, f, formants, tele);
          drawReadouts(ctx, { w, h, compact: r.compact, slotX: w - Math.min(340, w * 0.42), slotY: h - Math.min(236, h * 0.3) }, formantsRef.current ? formants : [], info, slots);
        } else if (minimalRef.current && !clean) {
          // 手机版只留一行小字（当前音），位置跟 2D minimal 的读数行对齐，不挡头
          const info = infoRef.current(m, f, tele);
          info.forEach((s, i) => label(ctx, s, 12, 20 + i * 16, { size: 11, color: V.white, ls: 0.08 }));
        }
        overlayRef.current?.(ctx, r.faceView(m, f, a), m, f, a, { w, h, dt });
        // the hearts start beside the crown on the side the face looks to, and drift that way
        crown = r.crown(m);
        pet.update(elapsed, [crown.x + r.facing * 7 * crown.cmPx, crown.y + 0.5 * crown.cmPx], crown.cmPx);
        pet.draw(ctx, r.facing, crown.cmPx);
        glow.apply(canvas, ctx, dpr);
      }
      // 转头惯性还在滑：继续按活动帧画，别滑到一半降帧顿住
      if (camera.position.distanceToSquared(prevCam) > 0.0004) lastActive = now;
      prevCam.copy(camera.position);
      // 自适应像素比结算：只看活动帧，静止降帧的间隔不算掉帧
      if (active && !interacting && w > 0 && h > 0) {
        const drawMs = performance.now() - drawStart;
        drawEma = drawEma ? drawEma * 0.9 + drawMs * 0.1 : drawMs;
        if (frameInterval > 48) slowFrames++;
        if (++adaptFrames >= 90) {
          if ((drawEma > 15 || slowFrames > 20) && dprCap > 1) {
            dprCap = Math.max(1, dprCap - 0.25);
            fit();
          } else if (drawEma < 6 && slowFrames === 0 && dprCap < 1.5) {
            dprCap = Math.min(1.5, dprCap + 0.25);
            fit();
          }
          adaptFrames = 0;
          slowFrames = 0;
        }
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("dblclick", home);
      canvas.removeEventListener("pointermove", onHover);
      canvas.removeEventListener("pointerleave", offHead);
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      controls.dispose();
      r.dispose();
      gl.dispose();
      // browsers allow few live WebGL contexts: give this one back now, not at garbage collection
      gl.forceContextLoss();
    };
  }, [model]);

  if (failed)
    return (
      <div className="anatomy three">
        <p className="no-webgl">3D 人头需要 WebGL，这个浏览器把它关了。点下面嗓音旁边的「3D」按钮，切回剖面图照样能玩。</p>
      </div>
    );
  return (
    <div ref={wrapRef} className="anatomy three">
      <canvas ref={canvasRef} aria-label="3D 声道人头。拖动转头，双指捏合缩放，双击回到起始视角。" role="img" />
    </div>
  );
}
