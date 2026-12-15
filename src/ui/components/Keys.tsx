// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
import { useEffect, useRef, useState } from "react";
import { useStore } from "../store.ts";
import { undoCursor } from "../singing.ts";
import { midiSupported } from "../midi.ts";
import { nearestBody, type BodyMix } from "../body.ts";
import { Chip } from "./Screen.tsx";
import { hostOwnsLetters } from "../hostKeys.ts";

/** Computer-keyboard layout: two rows like a piano (A W S E D F T G Y H U J K O L P ;). */
const KEYMAP: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ";": 16 };
const BASES: Record<string, number> = { male: 48, female: 60, child: 60 };
/** the lowest key, from the nearest preset body (so the keys stay on whole octaves of C/A) */
const BASE = (b: BodyMix) => BASES[nearestBody(b)];
/** letters play no notes here, but Z and X still move the on-screen keys (the page never held those back) */
const hostOwnsKeys = () => hostOwnsLetters(document.documentElement.classList, navigator.platform);

/** 八度记在模块里（切页签 Keys 会重挂，以前一切换就重置）并存到设备上，重开还在。 */
let savedOctave = (() => {
  try {
    const v = Number(localStorage.getItem("shengdai-octave"));
    return Number.isFinite(v) ? Math.max(-2, Math.min(2, Math.round(v))) : 0;
  } catch {
    return 0;
  }
})();
const keepOctave = (v: number) => {
  savedOctave = v;
  try {
    localStorage.setItem("shengdai-octave", String(v));
  } catch {
    // 存不了就只记在内存里
  }
};

export function Keys(props: { size?: "full" | "compact" | "mini" } = {}) {
  const body = useStore((s) => s.body);
  const held = useStore((s) => s.heldNotes);
  const noteOn = useStore((s) => s.noteOn);
  const noteOff = useStore((s) => s.noteOff);
  const start = useStore((s) => s.start);
  // the key handler reads the ref (it is set up once); the state redraws the keys on Z and X
  const octave = useRef(savedOctave);
  const [shownOctave, setShownOctave] = useState(savedOctave);
  /** 按下位置：上下滑页面时浏览器会取消触摸，靠它判断是不是在滑页面（带响的字要退回去） */
  const pressPos = useRef(new Map<number, { x: number; y: number; movedY: number }>());
  const base = BASE(body) + shownOctave * 12;
  /**
   * on-screen key held by a pointer → the note it played, released when that pointer lifts
   * anywhere: Z, X or a body change can redraw the keys under a held finger and drop its button
   */
  const byPointer = useRef(new Map<number, number>());

  useEffect(() => {
    /** pressed key → the note it played (released as that note, whatever the body or octave now) */
    const down = new Map<string, number>();
    const hostKeys = hostOwnsKeys();
    const onDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target && target.tagName === "SELECT") return;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        if ((target as HTMLInputElement).type !== "range" && (target as HTMLInputElement).type !== "checkbox") return;
      }
      const k = e.key.toLowerCase();
      if (k === "z" || k === "x") {
        octave.current = Math.max(-2, Math.min(2, octave.current + (k === "z" ? -1 : 1)));
        keepOctave(octave.current);
        setShownOctave(octave.current);
      }
      if (hostKeys || !(k in KEYMAP) || down.has(k)) return;
      const midi = BASE(useStore.getState().body) + octave.current * 12 + KEYMAP[k];
      down.set(k, midi);
      void start();
      noteOn(midi);
      e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const midi = down.get(k);
      if (midi === undefined) return;
      down.delete(k);
      noteOff(midi);
    };
    const onBlur = () => {
      for (const midi of down.values()) noteOff(midi);
      down.clear();
    };
    const onPointerUp = (e: PointerEvent) => {
      const midi = byPointer.current.get(e.pointerId);
      if (midi === undefined) return;
      byPointer.current.delete(e.pointerId);
      noteOff(midi);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [noteOn, noteOff, start]);

  // 大钢琴块：一屏只放一个八度（7 个白块），黑块单独一排在上面，不跟白块抢手指；
  // 每块都够一根手指头稳稳点上，换音区用上面的大按钮。
  const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
  const whites: number[] = [];
  for (let m = base; whites.length < 7; m++) if (!isBlack(m)) whites.push(m);
  const SOLFEGE: Record<number, string> = { 0: "哆", 2: "来", 4: "咪", 5: "发", 7: "嗦", 9: "啦", 11: "西", 1: "升哆", 3: "升来", 6: "升发", 8: "升嗦", 10: "升啦" };
  const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const noteLabel = (m: number) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
  const press = (m: number) => (e: React.PointerEvent) => {
    // 不 preventDefault 触摸滚动：琴键区 touch-action: pan-y，上下滑是滑页面、左右滑是连弹。
    // 以前这里 touchAction none 全锁死，面板滑到钢琴那儿就再也滑不回去了。
    try {
      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
    } catch {
      // 鼠标没有隐式捕获，忽略
    }
    pressPos.current.set(e.pointerId, { x: e.clientX, y: e.clientY, movedY: 0 });
    byPointer.current.set(e.pointerId, m);
    void start();
    noteOn(m);
  };
  // 按住滑动到新键：先上新音（连唱下一个字），再松旧音
  const slide = (m: number) => (e: React.PointerEvent) => {
    if (!e.buttons) return;
    const prev = byPointer.current.get(e.pointerId);
    if (prev === undefined || prev === m) return;
    byPointer.current.set(e.pointerId, m);
    void start();
    noteOn(m);
    noteOff(prev);
  };
  const track = (e: React.PointerEvent) => {
    const p = pressPos.current.get(e.pointerId);
    if (p) p.movedY = Math.max(p.movedY, Math.abs(e.clientY - p.y));
  };
  // 上下滑页面时浏览器取消触摸：音由 window 的 pointercancel 松开；
  // 唱歌模式带响的那个字退回去，不算唱过
  const cancel = (e: React.PointerEvent) => {
    const p = pressPos.current.get(e.pointerId);
    pressPos.current.delete(e.pointerId);
    if (p && p.movedY > 6 && useStore.getState().mode === "sing") undoCursor();
  };
  const lift = (e: React.PointerEvent) => pressPos.current.delete(e.pointerId);
  const shiftOctave = (d: number) => {
    octave.current = Math.max(-2, Math.min(2, octave.current + d));
    keepOctave(octave.current);
    setShownOctave(octave.current);
  };
  return (
    <div className={`keys-wrap${props.size && props.size !== "full" ? ` keys-${props.size}` : ""}`}>
      <div className="keys-octave-row">
        <button type="button" className="octave-btn" aria-label="低八度" onClick={() => shiftOctave(-1)} disabled={shownOctave <= -2}>
          ◀ 低八度
        </button>
        <span className="keys-range" aria-label={`当前音区 ${noteLabel(whites[0])} 到 ${noteLabel(whites[whites.length - 1])}`}>
          {noteLabel(whites[0])} – {noteLabel(whites[whites.length - 1])}
        </span>
        <button type="button" className="octave-btn" aria-label="高八度" onClick={() => shiftOctave(1)} disabled={shownOctave >= 2}>
          高八度 ▶
        </button>
      </div>
      <div
        className="keys"
        style={{ touchAction: "pan-y" }}
        aria-label="大钢琴块。按住一个块，它就唱一个字；左右滑连弹，上下滑页面。"
        onPointerMove={track}
        onPointerCancel={cancel}
        onPointerUp={lift}
      >
        <div className="black-row">
          {whites.map((m, i) => {
            const b = m + 1;
            const hasBlack = isBlack(b) && i < whites.length - 1;
            return hasBlack ? (
              <button
                key={b}
                type="button"
                className={`key black${held.includes(b) ? " down" : ""}`}
                style={{ left: `${((i + 1) / whites.length) * 100}%` }}
                onPointerDown={press(b)}
                onPointerEnter={slide(b)}
                aria-label={`琴键 ${SOLFEGE[((b % 12) + 12) % 12]} ${noteLabel(b)}`}
              >
                <span className="key-sol">{SOLFEGE[((b % 12) + 12) % 12]}</span>
                <span className="key-name">{noteLabel(b)}</span>
              </button>
            ) : null;
          })}
        </div>
        <div className="white-row">
          {whites.map((m) => (
            <button
              key={m}
              type="button"
              className={`key white${held.includes(m) ? " down" : ""}`}
              onPointerDown={press(m)}
              onPointerEnter={slide(m)}
              aria-label={`琴键 ${SOLFEGE[((m % 12) + 12) % 12] ?? ""} ${noteLabel(m)}`}
            >
              <span className="key-sol">{SOLFEGE[((m % 12) + 12) % 12]}</span>
              <span className="key-name">{noteLabel(m)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Connect a MIDI keyboard (a chip in the keys screen's header); says what is connected. */
export function MidiButton() {
  const midi = useStore((s) => s.midi);
  const setMidi = useStore((s) => s.setMidi);
  if (!midiSupported()) return null;
  const on = midi.status === "on";
  const status =
    midi.status === "connecting"
      ? "连接中…"
      : midi.status === "denied"
        ? "被浏览器拦了"
        : on
          ? midi.inputs.length
            ? midi.inputs.join(", ")
            : "插上键盘"
          : "关";
  return (
    <Chip on={on} onClick={() => setMidi(!on)} className="midi-chip" title={`MIDI 键盘：${status}`}>
      MIDI{midi.status === "off" ? "" : `: ${status}`}
    </Chip>
  );
}
