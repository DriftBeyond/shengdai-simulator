/**
 * 五个模式的手机面板：唱歌 / 玩声带 / 说话 / 嘴打鼓 / 动物园。
 * 逻辑全走搬过来的引擎与状态（store/singing/speech），这里只做中文大控件。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CALIBRATED_EPILARYNX, CALIBRATED_SOURCE, DEFAULT_VOLUME, useStore } from "./ui/store";
import {
  useSing,
  playTune,
  stopSinging,
  ensureDictionary,
  restoreTuneLyrics,
  SING_KEY_DEFAULT,
  SING_TEMPO_DEFAULT,
  SING_VIBRATO_DEFAULT,
  TUNES,
} from "./ui/singing";
import { lines } from "./song/fit";
import { PRESETS, defaultF0 } from "./ui/body";
import { speakText, speakPinyinCell, stopSpeaking, speakingNow, SPEECH_RATE_DEFAULT, useSpeech, readingLine } from "./ui/speech";
import { engine } from "./audio/AudioEngine";
import { BASS_NOTE, BEAT_SOUNDS, CREATURES, creatureById, DEFAULT_SOURCE, NEUTRAL, restTip } from "./wasm/engine";
import { BEAT_MIC_DEFAULT, BEAT_PATTERNS, DEFAULT_PATTERN, beatOno } from "./ui/beat";
import { noteBeatHit } from "./ui/beatWords";
import type { CreatureDef } from "./wasm/types";
import { useLiveCreature } from "./ui/creatureLive";
import { Keys } from "./ui/components/Keys";
import { VowelMap } from "./ui/components/VowelMap";
import { useModel } from "./ui/useModel";
import { nearestVowel } from "./ui/components/AnatomyView";
import { Chip } from "./ui/components/Screen";
import { BEAT_SOUND_ZH, CALL_ZH, CREATURE_ZH, TUNE_ZH, callName, callOno, creatureName, creatureOno, paramLabel } from "./ui/zh";
import { noteCreatureCall, noteCreatureStop } from "./ui/creatureWords";
import { flutePhraseActive } from "./ui/flutePhrase";

/* ---------------- 通用控件 ---------------- */

export function BigSlider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  log?: boolean;
  /** 紧凑版：标签和数值在上、短滑杆在下，两列排开不拉长 */
  compact?: boolean;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const { min, max, log } = props;
  const toPos = (v: number) => (log ? Math.log(Math.max(min, v) / min) / Math.log(max / min) : (v - min) / (max - min));
  const fromPos = (p: number) => (log ? min * Math.pow(max / min, p) : min + p * (max - min));
  const input = (
    <input
      type="range"
      aria-label={props.label}
      min={0}
      max={1}
      step={props.step ? props.step / (max - min) : 0.001}
      value={Math.min(1, Math.max(0, toPos(props.value)))}
      onChange={(e) => props.onChange(fromPos(Number(e.target.value)))}
    />
  );
  if (props.compact) {
    return (
      <label className="slider-cell">
        <span className="s-head">
          <span className="s-lab">{props.label}</span>
          <span className="s-val">{props.format(props.value)}</span>
        </span>
        {input}
      </label>
    );
  }
  return (
    <label className="slider-row">
      <span className="s-lab">{props.label}</span>
      {input}
      <span className="s-val">{props.format(props.value)}</span>
    </label>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const cm = (v: number) => `${v.toFixed(1)} cm`;
const signedCm = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)} cm`;

export function Fold(props: { title: string; children: ReactNode }) {
  return (
    <details className="fold">
      <summary>{props.title}</summary>
      <div className="fold-body">{props.children}</div>
    </details>
  );
}

/**
 * 各页调节统一的「重置」按钮：滑杆乱调之后一键回校准默认值。
 * 点完闪一下「已重置」让人知道生效了；宽度钉死，闪的时候不挤旁边的字。
 * 只回该页摆出来的滑杆/参数，歌词、选歌、节奏格子、说话文本、动物都不动。
 */
function ResetButton(props: { ariaLabel: string; onReset: () => void }) {
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className="chip reset-btn"
      aria-label={props.ariaLabel}
      onClick={() => {
        props.onReset();
        setDone(true);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setDone(false), 1400);
      }}
    >
      {done ? "已重置" : "重置"}
    </button>
  );
}

/** 调节区顶部一行：左边一句说明，右边重置按钮，五页同一个位置、同一个样子 */
function ResetRow(props: { hint: string; ariaLabel: string; onReset: () => void }) {
  return (
    <div className="reset-row">
      <p className="hint-text reset-hint">{props.hint}</p>
      <ResetButton ariaLabel={props.ariaLabel} onReset={props.onReset} />
    </div>
  );
}

const NOTE = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const noteName = (f: number) => {
  const m = Math.round(69 + 12 * Math.log2(f / 440));
  return `${NOTE[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
};

/**
 * 大编辑窗：改歌词 / 输入说话都走它。
 * 原来文本框嵌在固定分屏里，键盘一弹就被压成一条缝、字看不见；
 * 现在弹窗贴着可视区（visualViewport）走，键盘多高它就让多高，
 * 文本框永远完整露在键盘上方。改动实时生效，点「完成」关窗。
 */
function EditSheet(props: {
  title: string;
  ariaLabel: string;
  value: string;
  placeholder: string;
  hint?: string;
  extra?: ReactNode;
  onChange: (v: string) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<{ top: number; height: number } | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  // 跟着可视区走：键盘弹起/收起、页面被顶动，都重新对齐
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => setView({ top: vv.offsetTop, height: vv.height });
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  // 打开就聚焦、光标放末尾，键盘直接弹、接着就能改
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
    el.scrollTop = el.scrollHeight;
    // 只在开窗时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="edit-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={props.title}
      style={view ? { top: view.top, height: view.height } : undefined}
      onClick={props.onClose}
    >
      <div className="edit-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="edit-head">
          <h2>{props.title}</h2>
          <button type="button" className="primary-btn small edit-done" aria-label={`完成${props.title}`} onClick={props.onClose}>
            完成
          </button>
        </div>
        <textarea
          ref={areaRef}
          className="words edit-text"
          aria-label={props.ariaLabel}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          placeholder={props.placeholder}
        />
        {(props.hint || props.extra) && (
          <div className="edit-foot">
            {props.hint && <p className="hint-text">{props.hint}</p>}
            {props.extra}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- 唱歌 ---------------- */

/**
 * 唱歌页固定分屏：上面人头钉死不动，下面功能区框也不动。
 * 歌词 / 钢琴 / 调试三个小按钮原地换内容，绝不上下跳；
 * 唱停按钮常驻工具条，哪个档都够得着。
 */
const SING_TABS = [
  { label: "歌词", aria: "看歌词" },
  { label: "钢琴", aria: "弹钢琴块" },
  { label: "调试", aria: "调速度和音色" },
] as const;

type Syl = ReturnType<typeof useSing.getState>["syllables"][number];

/**
 * 选歌弹窗：不用系统下拉（手机上弹出大白框、占满屏、跟深色界面不搭），
 * 换成自己的深色底部小窗，两列紧凑排，当前选中的高亮，点一首就换上并关窗。
 * 自带歌 / 后加的歌（传上来的，tunes.ts 里标了 removable）/ 自带曲调分开三类。
 * 正常看就是原界面、没有删除标记；点右上「删除」才进删除模式，后加的歌
 * 旁边出现垃圾桶，点「取消」标记消失回原界面。删除仍走二次确认，内置歌
 * 锁定删不了，删掉当前选的歌自动切回小星星，删除结果存本机、刷新不复活，
 * 删错了在删除模式的「已删除」里恢复（逻辑在 ui/singing.ts 的 deleteTune）。
 */
function TunePicker(props: {
  current: string;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const deletedTunes = useSing((s) => s.deletedTunes);
  const deleteTune = useSing((s) => s.deleteTune);
  const restoreTune = useSing((s) => s.restoreTune);
  const [confirmDel, setConfirmDel] = useState<{ id: string; name: string } | null>(null);
  /** 删除模式：平时关着、界面干净没标记；点「删除」才开，点「取消」关掉标记消失 */
  const [deleteMode, setDeleteMode] = useState(false);
  const visible = TUNES.filter((t) => !deletedTunes.includes(t.id));
  const deleted = TUNES.filter((t) => deletedTunes.includes(t.id));
  const songs = visible.filter((t) => t.lyrics !== undefined);
  /** 有没有后加的歌可管（还在的或已删除待恢复的）：没有就不摆「删除」按钮 */
  const canManage = TUNES.some((t) => t.removable);
  const groups: { title: string; hint: string; items: typeof songs; empty?: string }[] = [
    {
      title: "自带歌",
      hint: "连歌词一起换，外国歌语言跟歌走，删不了",
      items: songs.filter((t) => !t.removable),
    },
    {
      title: "后加的歌",
      hint: "传上来的歌，连歌词一起换",
      items: songs.filter((t) => t.removable),
      empty: deleted.length > 0 ? "都删了，点右上「删除」能在「已删除」里恢复" : "还没有后加的歌",
    },
    { title: "自带曲调", hint: "只换旋律，歌词不变，删不了", items: visible.filter((t) => t.lyrics === undefined) },
  ];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (confirmDel) setConfirmDel(null);
      else if (deleteMode) setDeleteMode(false);
      else props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props, confirmDel, deleteMode]);

  return (
    <div className="examples-backdrop" role="dialog" aria-modal="true" aria-label="选歌曲或曲调" onClick={props.onClose}>
      <div className="examples-sheet picker-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="examples-head">
          <h2>{deleteMode ? "删除后加的歌" : "选歌"}</h2>
          <div className="picker-head-actions">
            {deleteMode ? (
              <button
                type="button"
                className="chip"
                aria-label="取消删除模式，删除标记消失"
                onClick={() => setDeleteMode(false)}
              >
                取消
              </button>
            ) : (
              <>
                {canManage && (
                  <button
                    type="button"
                    className="chip picker-manage"
                    aria-label="删除后加的歌，点开才出现删除标记"
                    onClick={() => setDeleteMode(true)}
                  >
                    删除
                  </button>
                )}
                <button type="button" className="chip" aria-label="关闭选歌" onClick={props.onClose}>
                  关闭
                </button>
              </>
            )}
          </div>
        </div>
        <p className="hint-text picker-del-hint">
          {deleteMode
            ? "点垃圾桶删后加的歌，自带歌和曲调删不了；点「取消」标记就消失。删错了在下面「已删除」里恢复。"
            : "自带歌和后加的歌分开排；要删后加的歌，点右上「删除」。"}
        </p>
        {deleteMode && deleted.length > 0 && (
          <div className="picker-group">
            <p className="picker-title">
              已删除
              <span>点恢复就回来</span>
            </p>
            <div className="picker-grid">
              {deleted.map((t) => {
                const name = TUNE_ZH[t.id] ?? t.name;
                return (
                  <div key={t.id} className="picker-cell">
                    <span className="picker-item picker-deleted-name">{name}</span>
                    <button
                      type="button"
                      className="picker-restore"
                      aria-label={`恢复${name}`}
                      onClick={() => restoreTune(t.id)}
                    >
                      恢复
                    </button>
                  </div>
                );
              })}
            </div>
            {deleted.length > 1 && (
              <button
                type="button"
                className="chip picker-restore-all"
                aria-label="恢复全部已删除的歌"
                onClick={() => deleted.forEach((t) => restoreTune(t.id))}
              >
                全部恢复
              </button>
            )}
          </div>
        )}
        {groups.map((g) => (
          <div key={g.title} className="picker-group">
            <p className="picker-title">
              {g.title}
              <span>{g.hint}</span>
            </p>
            {g.items.length === 0 && g.empty ? (
              <p className="hint-text picker-empty">{g.empty}</p>
            ) : (
            <div className="picker-grid">
              {g.items.map((t) => {
                const name = TUNE_ZH[t.id] ?? t.name;
                const on = t.id === props.current;
                return (
                  <div key={t.id} className="picker-cell">
                    <button
                      type="button"
                      className={`picker-item${on ? " on" : ""}`}
                      aria-pressed={on}
                      disabled={deleteMode}
                      aria-label={
                        deleteMode
                          ? t.removable
                            ? `${name}（后加的歌，点旁边垃圾桶删除）`
                            : `${name}（自带，删不了）`
                          : on
                            ? `${name}（当前）`
                            : `选${name}`
                      }
                      onClick={() => props.onPick(t.id)}
                    >
                      <span className="picker-name">{name}</span>
                      {on && <span className="picker-now">当前</span>}
                    </button>
                    {deleteMode && t.removable && (
                      <button
                        type="button"
                        className="picker-del"
                        aria-label={`删除${name}`}
                        onClick={() => setConfirmDel({ id: t.id, name })}
                      >
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M3 6h18" />
                          <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                        </svg>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            )}
          </div>
        ))}
      </div>

      {confirmDel && (
        <div
          className="confirm-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-label={`确认删除${confirmDel.name}`}
          onClick={(e) => {
            e.stopPropagation();
            setConfirmDel(null);
          }}
        >
          <div className="confirm-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>删掉《{confirmDel.name}》？</h2>
            <p>
              删了选歌里就没有这首了，刷新也不会自己回来；删错了点「删除」能在「已删除」里恢复
              {confirmDel.id === props.current ? "；它正是当前选的歌，删完自动切回小星星" : ""}。
            </p>
            <div className="confirm-row">
              <button type="button" className="chip confirm-cancel" aria-label="取消删除" onClick={() => setConfirmDel(null)}>
                取消
              </button>
              <button
                type="button"
                className="chip danger confirm-ok"
                aria-label={`确认删除${confirmDel.name}`}
                onClick={() => {
                  deleteTune(confirmDel.id);
                  setConfirmDel(null);
                }}
              >
                删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 拖长音不占字位：高亮落回它拖的那个字上 */
function parentIndex(syllables: Syl[], i: number): number {
  let k = i;
  while (k > 0 && syllables[k]?.melisma) k--;
  return k;
}

/** 一行歌词：逐字可点（从那个字唱），唱到哪亮到哪。拖长/换气标记不显示，界面干净。 */
function LyricLine(props: {
  indices: number[];
  syllables: Syl[];
  now: number;
  cursor: number;
  playing: boolean;
  variant: "now" | "next" | "next2" | "hint";
  onPick: (i: number) => void;
}) {
  return (
    <p className={`ktv-line ktv-${props.variant}`}>
      {props.indices.map((i) => {
        const s = props.syllables[i];
        if (!s || s.melisma) return null;
        const cls = [
          "ktv-syl",
          s.wordEnd ? "word-end" : "",
          props.playing && i === props.now ? "now" : "",
          props.playing && i < props.now ? "sung" : "",
          !props.playing && i === props.cursor ? "next" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <button key={i} type="button" className={cls} onClick={() => props.onPick(i)} aria-label={`从「${s.text}」开始唱`}>
            {s.text}
          </button>
        );
      })}
    </p>
  );
}

export function SingPanel() {
  const start = useStore((s) => s.start);
  const started = useStore((s) => s.started);
  const volume = useStore((s) => s.volume);
  const setVolume = useStore((s) => s.setVolume);
  const source = useStore((s) => s.source);
  const setSource = useStore((s) => s.setSource);
  const epilarynx = useStore((s) => s.artic.epilarynx);
  const setArtic = useStore((s) => s.setArtic);
  const { lyrics, syllables, cursor, playing, at, tune, tempo, key, vibrato, alignError } = useSing();
  const setLyrics = useSing((s) => s.setLyrics);
  const setCursor = useSing((s) => s.setCursor);
  const setTune = useSing((s) => s.setTune);
  const setTempo = useSing((s) => s.setTempo);
  const setKey = useSing((s) => s.setKey);
  const setVibrato = useSing((s) => s.setVibrato);
  const [tab, setTab] = useState(0);
  const [editing, setEditing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const request = useRef(0);

  useEffect(ensureDictionary, []);

  const sing = (id: string, fromIndex = 0) => {
    const n = ++request.current;
    setPending(true);
    const ready = async () => {
      await start();
      if (!useStore.getState().started) throw new Error("no audio");
    };
    playTune(id, useStore.getState().body, ready, {}, fromIndex)
      .catch(() => {})
      .finally(() => request.current === n && setPending(false));
  };
  const stopSing = () => {
    request.current++;
    setPending(false);
    stopSinging();
  };
  const isPlaying = !!playing || pending;
  const currentTune = TUNES.find((t) => t.id === tune);
  const isSong = currentTune?.lyrics !== undefined;
  const lyricsEdited = isSong && lyrics !== currentTune.lyrics;
  const currentName = currentTune ? (TUNE_ZH[currentTune.id] ?? currentTune.name) : "选歌";
  const pick = (i: number) => (playing ? sing(tune, i) : setCursor(i));
  const restart = () => (playing ? sing(tune, 0) : setCursor(0));

  // KTV 提词：一行一行走。当前行大字逐字高亮，下一行、下下行小字预告，
  // 不把整首歌怼满屏，功能区也不留一大块空白。
  const rows = useMemo(() => lines(syllables, 10), [syllables]);
  const rawNow = playing ? at : cursor;
  const now = rawNow >= 0 ? parentIndex(syllables, Math.min(rawNow, Math.max(0, syllables.length - 1))) : -1;
  const found = rows.findIndex((r) => r.includes(now));
  const lineIdx = found >= 0 ? found : 0;
  const curLine = rows[lineIdx] ?? [];
  const nextLine = rows[lineIdx + 1] ?? [];
  const next2Line = rows[lineIdx + 2] ?? [];
  const nextSyl = playing ? null : syllables[cursor];
  const nextText = nextSyl ? (nextSyl.melisma ? "拖长" : nextSyl.text) : null;
  // 整首进度：唱到第几行了，进度条一眼看清还剩多少
  const progress = rows.length > 1 ? lineIdx / (rows.length - 1) : playing ? 1 : 0;
  // 底部提示位常驻不跳：没出声先教新手，出声后换成当前状态的提醒
  const tip = !started
    ? "新手提示：点「唱」就出声，点歌名换歌。"
    : playing
      ? "点哪个字从哪个字重唱，点「停」立刻停。"
      : "点歌名换歌，点「编辑歌词」改词。";

  return (
    <section className="sing-panel" aria-label="唱歌">
      <div className="sing-bar">
        <div className="seg sing-tabs" role="group" aria-label="唱歌功能">
          {SING_TABS.map((t, i) => (
            <button key={t.label} type="button" className={tab === i ? "on" : ""} aria-pressed={tab === i} aria-label={t.aria} onClick={() => setTab(i)}>
              {t.label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <Chip toggle={false} onClick={restart} disabled={cursor === 0 && !playing}>
          {playing ? "从头唱" : "从头"}
        </Chip>
        <button type="button" className={`primary-btn small${isPlaying ? " playing" : ""}`} onClick={() => (isPlaying ? stopSing() : sing(tune))}>
          {isPlaying ? "停" : "唱"}
        </button>
      </div>

      <div key={tab} className="sing-page">
        {tab === 0 && (
          <>
            <div className="sing-row">
              {/* 选歌走自己的深色弹窗，不用系统下拉大白框 */}
              <button
                type="button"
                className="tune-btn"
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
                aria-label={`选歌曲或曲调，当前：${currentName}`}
                onClick={() => setPickerOpen(true)}
              >
                <span className="tune-btn-name">{currentName}</span>
                <span className="tune-btn-arrow" aria-hidden="true">
                  ▾
                </span>
              </button>
              {lyricsEdited && (
                <Chip toggle={false} onClick={restoreTuneLyrics}>
                  恢复原歌词
                </Chip>
              )}
              <Chip on={editing} onClick={() => setEditing(true)}>
                编辑歌词
              </Chip>
            </div>

            {alignError && (
              <p className="align-error" role="alert">
                {alignError}
              </p>
            )}
            {syllables.length ? (
              <div className="ktv" aria-label="歌词提词">
                <LyricLine indices={curLine} syllables={syllables} now={now} cursor={cursor} playing={!!playing} variant="now" onPick={pick} />
                {nextLine.length > 0 ? (
                  <LyricLine indices={nextLine} syllables={syllables} now={now} cursor={cursor} playing={!!playing} variant="next" onPick={pick} />
                ) : (
                  <p className="ktv-line ktv-next ktv-end">— 唱完这一行就到头了 —</p>
                )}
                {next2Line.length > 0 && (
                  <LyricLine indices={next2Line} syllables={syllables} now={now} cursor={cursor} playing={!!playing} variant="next2" onPick={pick} />
                )}
                <p className="ktv-meta">
                  {playing ? "正在唱，点哪个字从哪个字重唱" : nextText ? `下一个字：${nextText}，点字可以跳过去` : ""}
                  {rows.length > 1 && ` · 第 ${lineIdx + 1} / ${rows.length} 行`}
                </p>
                <div className="ktv-progress" aria-hidden="true">
                  <i style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
                <p className="ktv-tip">{tip}</p>
              </div>
            ) : (
              <div className="ktv">
                <p className="hint-text">没有词：点「编辑歌词」写两句，或者去钢琴档，琴块就唱「啊」。</p>
                <p className="ktv-tip">{tip}</p>
              </div>
            )}
          </>
        )}

        {tab === 1 && (
          <div className="sing-keys-page">
            {syllables.length ? (
              <LyricLine indices={curLine} syllables={syllables} now={now} cursor={cursor} playing={!!playing} variant="hint" onPick={pick} />
            ) : (
              <p className="ktv-line ktv-hint">没歌词，琴块唱「啊」</p>
            )}
            <Keys size="compact" />
            <p className="hint-text sing-keys-hint">按一个块唱一个字，左右滑连弹；点上面的字可以跳过去。</p>
          </div>
        )}

        {tab === 2 && (
          <div className="sing-debug">
            <ResetRow
              hint={isPlaying ? "速度调号下一遍生效，颤音立刻生效；重置回默认。" : "滑杆乱了点重置回默认，歌词选歌不动。"}
              ariaLabel="重置唱歌调试到默认"
              onReset={() => {
                setVolume(DEFAULT_VOLUME);
                setTempo(SING_TEMPO_DEFAULT);
                setKey(SING_KEY_DEFAULT);
                setVibrato(SING_VIBRATO_DEFAULT);
                setSource({
                  breathiness: CALIBRATED_SOURCE.breathiness,
                  brightness: CALIBRATED_SOURCE.brightness,
                  vibratoRate: DEFAULT_SOURCE.vibratoRate,
                });
                setArtic({ epilarynx: CALIBRATED_EPILARYNX });
              }}
            />
            <div className="slider-grid">
              <BigSlider compact label="音量" value={volume} min={0} max={1} format={pct} onChange={setVolume} />
              <BigSlider compact label="速度" value={tempo} min={0.5} max={1.5} format={pct} onChange={(v) => setTempo(Math.round(v * 20) / 20)} />
              <BigSlider
                compact
                label="调号"
                value={key}
                min={-12}
                max={12}
                format={(v) => `${v > 0 ? "+" : ""}${Math.round(v)} 半音`}
                onChange={(v) => setKey(Math.round(v))}
              />
              <BigSlider compact label="颤音" value={vibrato} min={0} max={80} format={(v) => `${Math.round(v)} 音分`} onChange={(v) => setVibrato(Math.round(v))} />
              <BigSlider compact label="气声" value={source.breathiness} min={0} max={1} format={pct} onChange={(v) => setSource({ breathiness: v })} />
              <BigSlider compact label="歌手共鸣" value={epilarynx} min={0} max={1} format={pct} onChange={(v) => setArtic({ epilarynx: v })} />
              <BigSlider compact label="明亮" value={source.brightness} min={0} max={1} format={pct} onChange={(v) => setSource({ brightness: v })} />
              <BigSlider
                compact
                label="颤音速率"
                value={source.vibratoRate}
                min={3.5}
                max={7.5}
                format={(v) => `${v.toFixed(1)} Hz`}
                onChange={(v) => setSource({ vibratoRate: v })}
              />
            </div>
          </div>
        )}
      </div>

      {pickerOpen && (
        <TunePicker
          current={tune}
          onPick={(id) => {
            setPickerOpen(false);
            const picked = TUNES.find((t) => t.id === id);
            if (id === tune && !picked?.voice) return;
            if (id !== tune) setTune(id);
            // 绑了嗓音的歌（如儿歌绑童声）：选它自动切过去，
            // 再点一次当前这首也能把嗓音拨回绑定的那副
            if (picked?.voice) useStore.getState().setBody(PRESETS[picked.voice]);
            if (isPlaying) sing(id);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {editing && (
        <EditSheet
          title="编辑歌词"
          ariaLabel="歌词全文"
          value={lyrics}
          placeholder="输入歌词，中文英文都行"
          hint={isPlaying ? "正在唱：改歌词会先停下来。改动实时生效，点「完成」关窗。" : "单独一个「-」是拖长音；逗号句号是换气，提词时不显示。改动实时生效，点「完成」关窗。"}
          extra={
            lyricsEdited ? (
              <button type="button" className="chip" onClick={restoreTuneLyrics}>
                恢复原歌词
              </button>
            ) : undefined
          }
          onChange={setLyrics}
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}

/** 唱/停 + 当前歌名：全屏大看人头时底部就留这两样，不用缩回去停歌 */
export function SingQuickControls() {
  const start = useStore((s) => s.start);
  const { playing, tune } = useSing();
  const [pending, setPending] = useState(false);
  const request = useRef(0);
  const isPlaying = !!playing || pending;
  const currentTune = TUNES.find((t) => t.id === tune);
  const currentName = currentTune ? (TUNE_ZH[currentTune.id] ?? currentTune.name) : "选歌";

  const sing = () => {
    const n = ++request.current;
    setPending(true);
    const ready = async () => {
      await start();
      if (!useStore.getState().started) throw new Error("no audio");
    };
    playTune(tune, useStore.getState().body, ready)
      .catch(() => {})
      .finally(() => request.current === n && setPending(false));
  };
  const stopSing = () => {
    request.current++;
    setPending(false);
    stopSinging();
  };

  return (
    <div className="beat-quick">
      <button
        type="button"
        className={`primary-btn small${isPlaying ? " playing" : ""}`}
        aria-label={isPlaying ? "停下唱歌" : `唱${currentName}`}
        onClick={() => (isPlaying ? stopSing() : sing())}
      >
        {isPlaying ? "停" : "唱"}
      </button>
      <span className="quick-label">{currentName}</span>
    </div>
  );
}

/* ---------------- 玩声带 ---------------- */

/** 呼吸发声 / 耳语 / 复位姿势：玩声带面板和全屏大拖共用同一套 */
export function PlayQuickControls() {
  const hold = useStore((s) => s.hold);
  const toggleBreath = useStore((s) => s.toggleBreath);
  const source = useStore((s) => s.source);
  const setSource = useStore((s) => s.setSource);
  const setArtic = useStore((s) => s.setArtic);

  const resetPose = () => {
    const tip = restTip(NEUTRAL.jaw, NEUTRAL.tbX, NEUTRAL.tbY);
    setArtic({ ...NEUTRAL, ttX: tip.x, ttY: tip.y }, true);
  };

  return (
    <div className="action-row">
      <button type="button" className={`primary-btn${hold ? " playing" : ""}`} aria-pressed={hold} onClick={() => void toggleBreath()}>
        {hold ? "停气" : "呼吸发声"}
      </button>
      <Chip on={!source.voiced} onClick={() => setSource({ voiced: !source.voiced })}>
        耳语
      </Chip>
      <Chip toggle={false} onClick={resetPose}>
        复位姿势
      </Chip>
    </div>
  );
}

/**
 * 玩声带页固定分屏：跟唱歌页一个规矩，人头钉死上半屏，下面功能区框不动。
 * 元音 / 钢琴 / 调节三档原地换内容；呼吸发声、耳语、复位常驻底部工具条，哪个档都够得着。
 * 钢琴套唱歌页那套收短的大钢琴块；F1/F2 等读数收进调节档，不摆在人头上吵人。
 */
const PLAY_TABS = [
  { label: "元音", aria: "拖元音垫变形" },
  { label: "钢琴", aria: "弹钢琴块" },
  { label: "调节", aria: "调音高和音色" },
] as const;

/** 切走页签再回来，还停在刚才那一档 */
let savedPlayTab = 0;

/** 调节档的读数：最近元音、F1/F2/F3、声道、嘴巴、基频、肺压，一格一个数 */
function PlayReadouts() {
  const model = useModel();
  const [cells, setCells] = useState<{ label: string; value: string }[]>([]);
  useEffect(() => {
    const read = () => {
      const m = model.current;
      if (!m) return;
      const st = useStore.getState();
      const a = st.artic;
      const f = m.frame(a);
      const fm = m.transfer(a).formants;
      const tele = engine.latest;
      const hz = (v: number | undefined) => (v ? `${Math.round(v)} Hz` : "—");
      setCells([
        { label: "最近元音", value: fm.length >= 2 ? nearestVowel(m, fm[0] ?? 0, fm[1] ?? 0) : "—" },
        { label: "F1", value: hz(fm[0]) },
        { label: "F2", value: hz(fm[1]) },
        { label: "F3", value: hz(fm[2]) },
        { label: "声道长", value: `${f.length.toFixed(1)} cm` },
        { label: "嘴巴开度", value: `${f.lipArea.toFixed(1)} cm²` },
        { label: "基频", value: tele && tele.t.voicing > 0.3 ? `${tele.t.f0.toFixed(0)} Hz ${noteName(tele.t.f0)}` : "—" },
        { label: "肺压", value: tele ? `${tele.t.pLung.toFixed(1)} cmH₂O` : "—" },
        { label: "软腭", value: f.velumPort > 0.02 ? `${f.velumPort.toFixed(2)} cm²` : "闭合" },
      ]);
    };
    read();
    const id = window.setInterval(read, 250);
    return () => window.clearInterval(id);
  }, [model]);
  return (
    <div className="play-readouts" aria-label="声道读数">
      {cells.map((c) => (
        <div key={c.label} className="readout">
          <span>{c.label}</span>
          <b>{c.value}</b>
        </div>
      ))}
    </div>
  );
}

export function PlayPanel() {
  const threeD = useStore((s) => s.threeDByMode.play);
  const body = useStore((s) => s.body);
  const source = useStore((s) => s.source);
  const setSource = useStore((s) => s.setSource);
  const a = useStore((s) => s.artic);
  const setArtic = useStore((s) => s.setArtic);
  const [tab, setTabState] = useState(savedPlayTab);
  const setTab = (i: number) => {
    // 离开钢琴档先松开还按着的音，免得声音挂住不停
    if (tab === 1 && i !== 1) {
      const st = useStore.getState();
      for (const n of st.heldNotes) st.noteOff(n);
    }
    savedPlayTab = i;
    setTabState(i);
  };

  return (
    <section className="sing-panel play-panel" aria-label="玩声带">
      <div className="sing-bar">
        <div className="seg sing-tabs" role="group" aria-label="玩声带功能">
          {PLAY_TABS.map((t, i) => (
            <button key={t.label} type="button" className={tab === i ? "on" : ""} aria-pressed={tab === i} aria-label={t.aria} onClick={() => setTab(i)}>
              {t.label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <span className="play-bar-hint">{threeD ? "拖动转头 · 关 3D 拖舌头" : "拖人头摆姿势"}</span>
      </div>

      <div key={tab} className="sing-page">
        {tab === 0 && (
          <>
            <p className="hint-text play-hint">左 i「衣」· 右 u「乌」· 下 a「啊」，拖圆点变口型</p>
            <div className="play-vowel">
              <VowelMap />
            </div>
          </>
        )}

        {tab === 1 && (
          <div className="play-keys">
            <p className="hint-text play-hint">摆好口型再按块，就是这个口型的音；左右滑连弹</p>
            <Keys size="compact" />
          </div>
        )}

        {tab === 2 && (
          <div className="sing-debug">
            <ResetRow
              hint="滑杆嘴型乱了点重置，声音姿势回默认。"
              ariaLabel="重置玩声带调节到默认"
              onReset={() => {
                setSource({
                  f0: defaultF0(body),
                  pressure: DEFAULT_SOURCE.pressure,
                  tension: DEFAULT_SOURCE.tension,
                  vibratoDepth: DEFAULT_SOURCE.vibratoDepth,
                  brightness: CALIBRATED_SOURCE.brightness,
                  breathiness: CALIBRATED_SOURCE.breathiness,
                  roughness: CALIBRATED_SOURCE.roughness,
                  fry: DEFAULT_SOURCE.fry,
                  glide: DEFAULT_SOURCE.glide,
                  drift: CALIBRATED_SOURCE.drift,
                  voiced: true,
                });
                const tip = restTip(NEUTRAL.jaw, NEUTRAL.tbX, NEUTRAL.tbY);
                setArtic({ ...NEUTRAL, ttX: tip.x, ttY: tip.y, epilarynx: CALIBRATED_EPILARYNX }, true);
              }}
            />
            <p className="section-title">声音</p>
            <div className="slider-grid">
              <BigSlider compact label="音高" value={source.f0} min={40} max={1100} log format={(v) => `${v.toFixed(0)} Hz ${noteName(v)}`} onChange={(v) => setSource({ f0: v })} />
              <BigSlider compact label="气息压力" value={source.pressure} min={2} max={22} format={(v) => `${v.toFixed(1)} cmH₂O`} onChange={(v) => setSource({ pressure: v })} />
              <BigSlider compact label="声带压迫" value={source.tension} min={0} max={1} format={pct} onChange={(v) => setSource({ tension: v })} />
              <BigSlider compact label="颤音" value={source.vibratoDepth} min={0} max={120} format={(v) => `${v.toFixed(0)} 音分`} onChange={(v) => setSource({ vibratoDepth: v })} />
              <BigSlider compact label="明亮" value={source.brightness} min={0} max={1} format={pct} onChange={(v) => setSource({ brightness: v })} />
              <BigSlider compact label="气声" value={source.breathiness} min={0} max={1} format={pct} onChange={(v) => setSource({ breathiness: v })} />
              <BigSlider compact label="粗糙" value={source.roughness} min={0} max={1} format={pct} onChange={(v) => setSource({ roughness: v })} />
              <BigSlider compact label="气泡音" value={source.fry} min={0} max={1} format={pct} onChange={(v) => setSource({ fry: v })} />
              <BigSlider compact label="滑音" value={source.glide} min={0.005} max={0.6} log format={(v) => `${(v * 1000).toFixed(0)} ms`} onChange={(v) => setSource({ glide: v })} />
              <BigSlider compact label="漂移" value={source.drift} min={0} max={30} format={(v) => `${v.toFixed(0)} 音分`} onChange={(v) => setSource({ drift: v })} />
            </div>
            <p className="section-title">嘴巴 · 舌头 · 喉咙</p>
            <div className="slider-grid">
              <BigSlider compact label="圆唇" value={1 - a.lipWidth} min={0} max={1} format={pct} onChange={(v) => setArtic({ lipWidth: 1 - v })} />
              <BigSlider compact label="嘴唇开度" value={a.lipAp} min={-0.4} max={2.4} format={cm} onChange={(v) => setArtic({ lipAp: v })} />
              <BigSlider compact label="嘴唇前突" value={a.lipProt} min={-0.2} max={1.5} format={cm} onChange={(v) => setArtic({ lipProt: v })} />
              <BigSlider compact label="下巴" value={a.jaw} min={-0.1} max={2.6} format={cm} onChange={(v) => setArtic({ jaw: v })} />
              <BigSlider compact label="唇齿接触" value={a.labiodental} min={0} max={1} format={pct} onChange={(v) => setArtic({ labiodental: v })} />
              <BigSlider compact label="舌根" value={a.root} min={-1} max={1} format={signedCm} onChange={(v) => setArtic({ root: v })} />
              <BigSlider compact label="舌尖上卷" value={a.ttCurl} min={0} max={1} format={pct} onChange={(v) => setArtic({ ttCurl: v })} />
              <BigSlider compact label="舌侧通道" value={a.lateral} min={0} max={1} format={pct} onChange={(v) => setArtic({ lateral: v })} />
              <BigSlider compact label="舌背隆起" value={a.dorsum} min={0} max={1} format={pct} onChange={(v) => setArtic({ dorsum: v })} />
              <BigSlider
                compact
                label="软腭（鼻音）"
                value={a.velum}
                min={-0.25}
                max={1.4}
                format={(v) => (v <= 0 ? "闭合" : `${v.toFixed(2)} cm²`)}
                onChange={(v) => setArtic({ velum: v })}
              />
              <BigSlider compact label="喉头高低" value={a.larynx} min={-1.6} max={1.6} format={signedCm} onChange={(v) => setArtic({ larynx: v })} />
              <BigSlider compact label="会厌收窄" value={a.epilarynx} min={0} max={1} format={pct} onChange={(v) => setArtic({ epilarynx: v })} />
              <BigSlider compact label="假声带" value={a.ventricular} min={0} max={1} format={pct} onChange={(v) => setArtic({ ventricular: v })} />
            </div>
            <p className="section-title">读数</p>
            <PlayReadouts />
          </div>
        )}
      </div>

      <div className="play-quick">
        <PlayQuickControls />
      </div>
    </section>
  );
}

/* ---------------- 说话 ---------------- */

const SPEAK_EXAMPLES = [
  "你好，这具声带会说中文。你拖一拖我的舌头试试。",
  "老大，我是一具会唱歌的标本，肺和喉咙都是模拟的。",
  "四是四，十是十，十四是十四，四十是四十。",
  "Hello. Can you hear me?",
  "She sells sea shells by the sea shore.",
];

/** 拼音格子：格子上是拼音，下面小字是念出来的那个字，点哪个念哪个 */
interface PinyinCell {
  py: string;
  han: string;
}

const FINALS: { title: string; cells: PinyinCell[] }[] = [
  {
    title: "单韵母",
    cells: [
      { py: "a", han: "啊" },
      { py: "o", han: "喔" },
      { py: "e", han: "鹅" },
      { py: "i", han: "衣" },
      { py: "u", han: "乌" },
      { py: "ü", han: "鱼" },
    ],
  },
  {
    title: "复韵母",
    cells: [
      { py: "ai", han: "爱" },
      { py: "ei", han: "欸" },
      { py: "ui", han: "威" },
      { py: "ao", han: "凹" },
      { py: "ou", han: "欧" },
      { py: "iu", han: "优" },
      { py: "ie", han: "耶" },
      { py: "üe", han: "约" },
    ],
  },
  {
    title: "前鼻音",
    cells: [
      { py: "an", han: "安" },
      { py: "en", han: "恩" },
      { py: "in", han: "因" },
      { py: "un", han: "温" },
      { py: "ün", han: "晕" },
    ],
  },
  {
    title: "后鼻音",
    cells: [
      { py: "ang", han: "昂" },
      { py: "eng", han: "鞥" },
      { py: "ing", han: "英" },
      { py: "ong", han: "翁" },
    ],
  },
  {
    title: "特殊 · 整体认读",
    cells: [
      { py: "er", han: "儿" },
      { py: "yi", han: "衣" },
      { py: "wu", han: "乌" },
      { py: "yu", han: "鱼" },
      { py: "ye", han: "耶" },
      { py: "yue", han: "约" },
      { py: "yuan", han: "元" },
      { py: "yin", han: "因" },
      { py: "yun", han: "云" },
      { py: "ying", han: "英" },
    ],
  },
];

/** 23 个声母，按小学拼音表的顺序排，念法就是波、坡、摸、佛那一套 */
const INITIALS: PinyinCell[] = [
  { py: "b", han: "波" },
  { py: "p", han: "坡" },
  { py: "m", han: "摸" },
  { py: "f", han: "佛" },
  { py: "d", han: "得" },
  { py: "t", han: "特" },
  { py: "n", han: "呢" },
  { py: "l", han: "勒" },
  { py: "g", han: "哥" },
  { py: "k", han: "科" },
  { py: "h", han: "喝" },
  { py: "j", han: "鸡" },
  { py: "q", han: "七" },
  { py: "x", han: "西" },
  { py: "zh", han: "知" },
  { py: "ch", han: "吃" },
  { py: "sh", han: "诗" },
  { py: "r", han: "日" },
  { py: "z", han: "资" },
  { py: "c", han: "雌" },
  { py: "s", han: "思" },
  { py: "y", han: "衣" },
  { py: "w", han: "乌" },
];

const SPEAK_TABS = [
  { label: "输入", aria: "输入要说的话" },
  { label: "韵母", aria: "念韵母" },
  { label: "声母", aria: "念声母" },
] as const;

/** 切走页签再回来，还停在刚才那一档 */
let savedSpeakTab = 0;

function useSpeaking(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setOn(speakingNow());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return on;
}

/**
 * 说话页固定分屏：跟唱歌、玩声带一个规矩，人头钉死上半屏，下面功能区框不动。
 * 输入 / 韵母 / 声母三档原地换内容；说停按钮和语速常驻底部，哪个档都够得着。
 * 输入档就一个大文本框加一行读音（汉字给拼音、英文原样）；示例句收进档位旁边
 * 单独成框的「示例」弹窗，平时不占地方。没有语言开关：写什么文字它按什么念，
 * 拉丁字母按英文，汉字/假名/韩文/俄文字母引擎自己认。
 */
export function SpeakPanel() {
  const body = useStore((s) => s.body);
  // 说话音高只跟嗓音走：玩声带/嘴打鼓拖过的音高不串过来
  const f0 = defaultF0(body);
  const start = useStore((s) => s.start);
  const { text, rate, edit } = useSpeech();
  const [tab, setTabState] = useState(savedSpeakTab);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState("");
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [activeCell, setActiveCell] = useState<string | null>(null);
  const speaking = useSpeaking();
  const request = useRef(0);
  // 读音行跟着输入走：打字就出拼音，不用等念完
  useEffect(() => {
    let live = true;
    void readingLine(text).then((r) => {
      if (live) setReading(r);
    });
    return () => {
      live = false;
    };
  }, [text]);
  // 示例弹窗按 Esc 关
  useEffect(() => {
    if (!examplesOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExamplesOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [examplesOpen]);
  // 念完格子的高亮自己熄掉
  useEffect(() => {
    if (!speaking) setActiveCell(null);
  }, [speaking]);

  const setTab = (i: number) => {
    savedSpeakTab = i;
    setTabState(i);
  };

  const speak = async () => {
    const n = ++request.current;
    setActiveCell(null);
    setBusy(true);
    try {
      await start();
      if (!useStore.getState().started || request.current !== n) return;
      await speakText(text, { ipa: false, lang: "en", body, rate, f0 });
    } finally {
      if (request.current === n) setBusy(false);
    }
  };

  const sayCell = async (key: string, c: PinyinCell) => {
    const n = ++request.current;
    setActiveCell(key);
    await start();
    if (!useStore.getState().started || request.current !== n) return;
    // 格子走专用朗读：一声念满、时长音量拉齐，不借汉字念、不跟语速滑杆
    speakPinyinCell(c.py, c.han, { body, f0 });
  };

  const stop = () => {
    request.current++;
    setBusy(false);
    setActiveCell(null);
    stopSpeaking();
  };

  const cell = (kind: string, c: PinyinCell) => {
    const key = `${kind}:${c.py}`;
    return (
      <button
        key={key}
        type="button"
        className={`pinyin-cell${activeCell === key && speaking ? " on" : ""}`}
        aria-label={`念${kind} ${c.py}（${c.han}）`}
        onClick={() => void sayCell(key, c)}
      >
        <b>{c.py}</b>
        <span>{c.han}</span>
      </button>
    );
  };

  return (
    <section className="sing-panel speak-panel" aria-label="说话">
      <div className="sing-bar">
        <div className="seg sing-tabs" role="group" aria-label="说话功能">
          {SPEAK_TABS.map((t, i) => (
            <button key={t.label} type="button" className={tab === i ? "on" : ""} aria-pressed={tab === i} aria-label={t.aria} onClick={() => setTab(i)}>
              {t.label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        {/* 示例单独一个框，跟档位组分开：点开是弹窗，不跟输入/韵母/声母混 */}
        <button
          type="button"
          className="examples-btn"
          aria-haspopup="dialog"
          aria-expanded={examplesOpen}
          aria-label="打开示例句"
          onClick={() => setExamplesOpen(true)}
        >
          示例
        </button>
      </div>

      <div key={tab} className="sing-page">
        {tab === 0 && (
          <>
            {/* 点输入框弹大编辑窗：键盘弹起也不挡字，改完点完成回来 */}
            <textarea
              className="words speak-text"
              aria-label="要说的话，点开编辑"
              value={text}
              readOnly
              onFocus={(e) => {
                e.currentTarget.blur();
                setEditing(true);
              }}
              onClick={() => setEditing(true)}
              placeholder="点这里输入一句话，中文英文都行"
            />
            <p className="speak-trans" title={reading || undefined} aria-label={reading ? `读音：${reading}` : undefined}>
              {reading ? `读音：${reading}` : " "}
            </p>
          </>
        )}

        {tab === 1 && (
          <div className="pinyin-scroll">
            <p className="hint-text play-hint">点哪个念哪个，一声念满，ui 念威、iu 念优。</p>
            {FINALS.map((g) => (
              <div key={g.title} className="pinyin-group">
                <p className="section-title">{g.title}</p>
                <div className="pinyin-grid">{g.cells.map((c) => cell("韵母", c))}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 2 && (
          <div className="pinyin-scroll">
            <p className="hint-text play-hint">23 个声母，点哪个念哪个，波、坡、摸、佛，都一声念满。</p>
            <div className="pinyin-grid">{INITIALS.map((c) => cell("声母", c))}</div>
          </div>
        )}
      </div>

      <div className="speak-quick">
        <button
          type="button"
          className={`primary-btn${speaking ? " playing" : ""}`}
          disabled={busy && !speaking}
          onClick={() => (speaking ? stop() : void speak())}
        >
          {busy && !speaking ? "准备中…" : speaking ? "停" : "说"}
        </button>
        <label className="rate">
          <span>语速</span>
          <input type="range" aria-label="语速" min={0.5} max={1.8} step={0.01} value={rate} onChange={(e) => edit({ rate: Number(e.target.value) })} />
          <b>{rate.toFixed(2)}×</b>
        </label>
        <ResetButton ariaLabel="重置语速到默认" onReset={() => edit({ rate: SPEECH_RATE_DEFAULT })} />
      </div>

      {editing && (
        <EditSheet
          title="编辑要说的话"
          ariaLabel="要说的话全文"
          value={text}
          placeholder="输入一句话，中文英文都行"
          hint={reading ? `读音：${reading}` : "写什么文字它按什么念。改动实时生效，点「完成」关窗。"}
          onChange={(v) => edit({ text: v })}
          onClose={() => setEditing(false)}
        />
      )}

      {examplesOpen && (
        <div className="examples-backdrop" role="dialog" aria-modal="true" aria-label="示例句" onClick={() => setExamplesOpen(false)}>
          <div className="examples-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="examples-head">
              <h2>示例句</h2>
              <button type="button" className="chip" aria-label="关闭示例句" onClick={() => setExamplesOpen(false)}>
                关闭
              </button>
            </div>
            <p className="hint-text">点一句填进输入框。</p>
            {SPEAK_EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                className={`speak-example${text === ex ? " on" : ""}`}
                aria-label={`填入示例：${ex}`}
                onClick={() => {
                  edit({ text: ex });
                  setTab(0);
                  setExamplesOpen(false);
                }}
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** 说/停 + 当前文本：全屏大看人头时底部就留这两样，不用缩回去停 */
export function SpeakQuickControls() {
  const body = useStore((s) => s.body);
  const f0 = defaultF0(body);
  const start = useStore((s) => s.start);
  const { text, rate } = useSpeech();
  const [busy, setBusy] = useState(false);
  const speaking = useSpeaking();
  const request = useRef(0);

  const speak = async () => {
    const n = ++request.current;
    setBusy(true);
    try {
      await start();
      if (!useStore.getState().started || request.current !== n) return;
      await speakText(text, { ipa: false, lang: "en", body, rate, f0 });
    } finally {
      if (request.current === n) setBusy(false);
    }
  };
  const stop = () => {
    request.current++;
    setBusy(false);
    stopSpeaking();
  };

  return (
    <div className="beat-quick">
      <button
        type="button"
        className={`primary-btn small${speaking ? " playing" : ""}`}
        disabled={busy && !speaking}
        aria-label={speaking ? "停下说话" : "说当前文本"}
        onClick={() => (speaking ? stop() : void speak())}
      >
        {busy && !speaking ? "准备中…" : speaking ? "停" : "说"}
      </button>
      <span className="quick-label">{text.trim() || "还没写要说的话"}</span>
    </div>
  );
}

/* ---------------- 嘴打鼓 ---------------- */

function useBeatStep(): number {
  const [step, setStep] = useState(-1);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const s = engine.latest?.beatStep ?? -1;
      setStep((prev) => (prev === s ? prev : s));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return step;
}

/** 速度滑杆：挨着格子放，边播边调立刻生效；面板和全屏大看共用 */
function BeatTempo() {
  const bpm = useStore((s) => s.beat.bpm);
  const setTempo = useStore((s) => s.setBeatTempo);
  return (
    <label className="beat-tempo">
      <span>速度</span>
      <input type="range" aria-label="速度" min={60} max={200} step={1} value={bpm} onChange={(e) => setTempo({ bpm: Number(e.target.value) })} />
      <b>{bpm} 拍/分</b>
    </label>
  );
}

/** 播放/停下 + 速度：全屏看嘴型时底部就留这两样 */
export function BeatQuickControls() {
  const playing = useStore((s) => s.beat.playing);
  const setPlaying = useStore((s) => s.setBeatPlaying);
  return (
    <div className="beat-quick">
      <button
        type="button"
        className={`primary-btn small${playing ? " playing" : ""}`}
        aria-label={playing ? "停下节拍" : "播放节拍"}
        onClick={() => setPlaying(!playing)}
      >
        {playing ? "停" : "播放"}
      </button>
      <BeatTempo />
    </div>
  );
}

interface BeatSnap {
  steps: ReturnType<typeof useStore.getState>["beat"]["steps"];
  preset: string | null;
  bpm: number;
  swing: number;
}

/** 撤销栈和选中的声音放模块里：切走页签再回来，还能接着编、接着撤销 */
let beatHistory: BeatSnap[] = [];
let savedBeatSel = "B";

/**
 * 嘴打鼓页固定分屏：跟唱歌、玩声带、说话一个规矩，人头钉死上半屏，
 * 下面功能区框不动。打鼓垫常驻大按钮（中文名+拟声字，点一下试听并选中），
 * 节拍格子八格一行两行，点亮哪格哪格响；预设是原作者自带的那七条加空白，
 * 跟唱歌页选歌一样点开小窗选；下半区全部按钮紧凑排满一屏，锁死不上下滑动。
 * 播放停下常驻右上角，速度滑杆挨着格子边播边调，摇摆/贴嘴麦/哼鸣定音收进调节弹窗。
 * 撤销一步步退，清空先变红确认防误触；节奏加速度自动存档，刷新不丢。
 * 界面纯中文：引擎的英文符号一个不上屏，格子里写拟声字。
 */
export function BeatPanel() {
  const beat = useStore((s) => s.beat);
  const setPlaying = useStore((s) => s.setBeatPlaying);
  const loadPreset = useStore((s) => s.loadBeatPreset);
  const toggleStep = useStore((s) => s.toggleBeatStep);
  const setSteps = useStore((s) => s.setBeatSteps);
  const setTempo = useStore((s) => s.setBeatTempo);
  const beatHit = useStore((s) => s.beatHit);
  const mic = useStore((s) => s.mic);
  const setMic = useStore((s) => s.setMic);
  const setBassNote = useStore((s) => s.setBassNote);
  const now = useBeatStep();
  const [lit, setLit] = useState<string | null>(null);
  const [sel, setSelState] = useState(savedBeatSel);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [histLen, setHistLen] = useState(beatHistory.length);
  const litTimer = useRef(0);
  const clearTimer = useRef(0);

  useEffect(() => {
    if (!adjustOpen && !presetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAdjustOpen(false);
        setPresetOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [adjustOpen, presetOpen]);

  const selName = BEAT_SOUND_ZH[sel]?.name ?? "底鼓";
  const nowId = beat.playing && now >= 0 ? beat.steps[now]?.id : undefined;
  const allEmpty = beat.steps.every((s) => !s);

  const pushHistory = () => {
    beatHistory = [...beatHistory.slice(-29), { steps: beat.steps, preset: beat.preset, bpm: beat.bpm, swing: beat.swing }];
    setHistLen(beatHistory.length);
  };
  const undo = () => {
    const snap = beatHistory[beatHistory.length - 1];
    if (!snap) return;
    beatHistory = beatHistory.slice(0, -1);
    setHistLen(beatHistory.length);
    setSteps(snap.steps, snap.preset);
    setTempo({ bpm: snap.bpm, swing: snap.swing });
  };

  /** 响一声：声音立刻出，拟声字同时从嘴边飘出来，垫子亮一下 */
  const hit = (id: string) => {
    beatHit(id);
    noteBeatHit(id);
    setLit(id);
    clearTimeout(litTimer.current);
    litTimer.current = window.setTimeout(() => setLit(null), 180);
  };
  const padTap = (id: string) => {
    savedBeatSel = id;
    setSelState(id);
    hit(id);
  };
  const cellTap = (i: number) => {
    pushHistory();
    const adding = beat.steps[i]?.id !== sel;
    toggleStep(i, sel);
    if (adding) hit(sel);
  };
  const clearAll = () => {
    if (!confirmClear) {
      // 防误触：先变红，再点一次才真清，三秒不点自己恢复
      setConfirmClear(true);
      clearTimeout(clearTimer.current);
      clearTimer.current = window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    clearTimeout(clearTimer.current);
    setConfirmClear(false);
    pushHistory();
    setSteps(
      beat.steps.map(() => null),
      "空白",
    );
  };

  return (
    <section className="sing-panel beat-panel" aria-label="嘴打鼓">
      <div className="sing-bar beat-bar">
        <button
          type="button"
          className="tune-btn beat-preset-btn"
          aria-haspopup="dialog"
          aria-expanded={presetOpen}
          aria-label={`预设节奏：${beat.preset ?? "自己编的"}，点开换一条`}
          onClick={() => setPresetOpen(true)}
        >
          <span className="beat-preset-lab">预设</span>
          <span className="tune-btn-name">{beat.preset ?? "自己编的"}</span>
          <span className="tune-btn-arrow" aria-hidden="true">
            ▾
          </span>
        </button>
        <button
          type="button"
          className="examples-btn"
          aria-haspopup="dialog"
          aria-expanded={adjustOpen}
          aria-label="打开调节"
          onClick={() => setAdjustOpen(true)}
        >
          调节
        </button>
        <button
          type="button"
          className={`primary-btn small${beat.playing ? " playing" : ""}`}
          aria-label={beat.playing ? "停下节拍" : "播放节拍"}
          onClick={() => setPlaying(!beat.playing)}
        >
          {beat.playing ? "停" : "播放"}
        </button>
      </div>

      <div className="beat-page">
        <div className="pads" role="group" aria-label="打鼓垫">
          {BEAT_SOUNDS.map((s) => {
            const zh = BEAT_SOUND_ZH[s.id];
            const name = zh?.name ?? "鼓声";
            const sounding = lit === s.id || nowId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                className={`pad${sounding ? " lit" : ""}${sel === s.id ? " sel" : ""}`}
                aria-pressed={sel === s.id}
                aria-label={`${name}，点一下试听并选中编排`}
                title={zh?.hint}
                onPointerDown={() => padTap(s.id)}
              >
                <span className="pad-name">{name}</span>
                <span className="pad-ono">{beatOno(s.id)}</span>
              </button>
            );
          })}
        </div>

        <p className="hint-text beat-hint">
          已选「{selName}」，点格子放进去，再点拿掉。
        </p>

        <div className="seq-steps" role="grid" aria-label="节拍格子，八格一行共两行">
          {beat.steps.map((st, i) => {
            const on = st?.id === sel;
            const stName = st ? (BEAT_SOUND_ZH[st.id]?.name ?? "鼓声") : null;
            return (
              <button
                key={i}
                type="button"
                role="gridcell"
                aria-pressed={on}
                aria-label={`第 ${i + 1} 步${stName ? `，现在是${stName}` : "，空"}，点一下${on ? "拿掉" : `放${selName}`}`}
                className={`seq-cell${on ? " on" : st ? " filled" : ""}${beat.playing && i === now ? " now" : ""}${i % 4 === 0 ? " downbeat" : ""}`}
                onClick={() => cellTap(i)}
              >
                {st ? beatOno(st.id) : "·"}
              </button>
            );
          })}
        </div>
      </div>

      <div className="beat-quick">
        <BeatTempo />
        <Chip toggle={false} disabled={histLen === 0} ariaLabel="撤销上一步" onClick={undo}>
          撤销
        </Chip>
        <Chip
          toggle={false}
          className={confirmClear ? "danger" : undefined}
          disabled={allEmpty && !confirmClear}
          ariaLabel={confirmClear ? "确认清空节拍" : "清空节拍"}
          onClick={clearAll}
        >
          {confirmClear ? "确认清空" : "清空"}
        </Chip>
      </div>

      {presetOpen && (
        <div className="examples-backdrop" role="dialog" aria-modal="true" aria-label="选预设节奏" onClick={() => setPresetOpen(false)}>
          <div className="examples-sheet picker-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="examples-head">
              <h2>预设节奏</h2>
              <button type="button" className="chip" aria-label="关闭预设节奏" onClick={() => setPresetOpen(false)}>
                关闭
              </button>
            </div>
            <div className="picker-group">
              <p className="picker-title">
                原作者自带<span>点一条就换上，速度一起换</span>
              </p>
              <div className="picker-grid">
                {BEAT_PATTERNS.map((p) => {
                  const on = beat.preset === p.label;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      className={`picker-item${on ? " on" : ""}`}
                      aria-pressed={on}
                      aria-label={p.text ? `预设节奏：${p.label}，${p.bpm} 拍每分${on ? "（当前）" : ""}` : "空白，自己编"}
                      onClick={() => {
                        pushHistory();
                        loadPreset(p.label);
                        setPresetOpen(false);
                      }}
                    >
                      <span>
                        {p.label}
                        {p.text && <span className="picker-bpm">{p.bpm} 拍/分</span>}
                      </span>
                      {on && <span className="picker-now">当前</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {adjustOpen && (
        <div className="examples-backdrop" role="dialog" aria-modal="true" aria-label="嘴打鼓调节" onClick={() => setAdjustOpen(false)}>
          <div className="examples-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="examples-head">
              <h2>调节</h2>
              <button type="button" className="chip" aria-label="关闭调节" onClick={() => setAdjustOpen(false)}>
                关闭
              </button>
            </div>
            <ResetRow
              hint="乱了点重置，速度、摇摆、贴嘴麦和哼鸣音回默认，格子不动。"
              ariaLabel="重置嘴打鼓调节到默认"
              onReset={() => {
                // 速度摇摆按当前这条预设回；自己编的/空白没有原速度，按默认预设回
                const preset = BEAT_PATTERNS.find((p) => p.label === beat.preset);
                const base = preset?.text ? preset : DEFAULT_PATTERN;
                setTempo({ bpm: base.bpm, swing: base.swing });
                setMic(BEAT_MIC_DEFAULT);
                setBassNote(BASS_NOTE);
              }}
            />
            <BigSlider label="摇摆" value={beat.swing} min={0} max={0.6} format={pct} onChange={(v) => setTempo({ swing: v })} />
            <div className="chip-row">
              <Chip on={mic} onClick={() => setMic(!mic)} title="贴嘴麦克风效果：低音、临场感和压缩">
                贴嘴麦效果
              </Chip>
            </div>
            <p className="section-title">哼鸣低音定音</p>
            <p className="hint-text">按琴块定哼鸣低音的音高，再把「哼鸣低音」编进格子，就是这个音。</p>
            <Keys size="compact" />
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------------- 动物园 ---------------- */

/** 长按连叫的重复间隔（毫秒）：按每种叫法本身的长短来，长鸣不被掐断、短哔连得上 */
const CALL_REPEAT: Record<string, number> = {
  "songbird:flute": 1450,
  "songbird:trill": 1800,
  "songbird:chirps": 1600,
  "songbird:buzz": 1600,
  "seal:trill": 4200,
  "seal:zap": 420,
  "seal:whistle": 1400,
  "seal:chug": 1400,
  "alligator:bellow": 2400,
  "alligator:growl": 900,
  "alligator:hiss": 1600,
  "alligator:dance": 2400,
  "elephant:rumble": 3400,
  "elephant:trumpet": 2200,
  "elephant:squeak": 900,
};

/** 每只动物上次选的叫法放模块里：切走页签再回来、换动物再换回，都还记得 */
const savedZooCall: Record<string, string> = {};

/**
 * 点一下叫一声、长按连叫的大按钮。按下立刻叫（不等抬手），
 * 按住超过一小会儿算长按：按叫法长短一遍遍连叫，松手停。
 * 键盘回车/空格走 click，照样叫一声。
 */
function ZooButton(props: {
  className: string;
  ariaLabel: string;
  ariaPressed?: boolean;
  title?: string;
  repeatMs: number;
  onTap: () => void;
  onRepeat: () => void;
  onLongEnd: () => void;
  children: ReactNode;
}) {
  const timers = useRef<number[]>([]);
  const longRef = useRef(false);
  const suppressClick = useRef(false);

  const clearTimers = () => {
    for (const t of timers.current) {
      clearTimeout(t);
      clearInterval(t);
    }
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  const endPress = () => {
    clearTimers();
    if (longRef.current) {
      longRef.current = false;
      props.onLongEnd();
    }
  };

  return (
    <button
      type="button"
      className={props.className}
      aria-label={props.ariaLabel}
      aria-pressed={props.ariaPressed}
      title={props.title}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        suppressClick.current = true;
        longRef.current = false;
        props.onTap();
        timers.current.push(window.setTimeout(() => (longRef.current = true), 450));
        timers.current.push(
          window.setTimeout(() => {
            props.onRepeat();
            timers.current.push(window.setInterval(props.onRepeat, props.repeatMs));
          }, Math.max(450, props.repeatMs)),
        );
      }}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onPointerLeave={endPress}
      onClick={() => {
        if (suppressClick.current) {
          suppressClick.current = false;
          return;
        }
        props.onTap();
      }}
    >
      {props.children}
    </button>
  );
}

/**
 * 动物园页固定分屏：跟唱歌页一个规矩，动物剖面钉死上半屏，
 * 下面功能区框不动、紧凑一屏装下、整页锁死不上下滑动。
 * 功能区分叫法 / 钢琴 / 调节三档原地换内容，不塞弹窗；
 * 换动物是右上角一个小按钮，点开纯文字小窗选，点哪只剖面就换成哪只，
 * 并立刻自动播它的第一个叫声，不用再点叫法。
 * 叫法格子点一下叫一声、长按连叫，正在叫的再点一下停；
 * 持续送气 / 停叫常驻底部。拟声字从嘴边飘，霓虹色，字跟着声音走。
 */
const ZOO_TABS = [
  { label: "叫法", aria: "选叫法叫一声" },
  { label: "钢琴", aria: "弹钢琴块" },
  { label: "调节", aria: "调音高和音色" },
] as const;

/** 切走页签再回来，还停在刚才那一档 */
let savedZooTab = 0;

export function BestiaryPanel() {
  const creature = useStore((s) => s.creature);
  const setCreature = useStore((s) => s.setCreature);
  const playCall = useStore((s) => s.playCall);
  const hold = useStore((s) => s.hold);
  const toggleBreath = useStore((s) => s.toggleBreath);
  const setHold = useStore((s) => s.setHold);
  const volume = useStore((s) => s.volume);
  const setVolume = useStore((s) => s.setVolume);
  const cparams = useStore((s) => s.cparams);
  const setCParam = useStore((s) => s.setCParam);
  const keyCall = useStore((s) => s.keyCall);
  const setKeyCall = useStore((s) => s.setKeyCall);
  const def = creatureById(creature);
  const live = useLiveCreature(creature);
  // 长笛乐句三音唱完字还飘一小会儿：乐句没完仍算在唱，按钮保持「停」、再点停得掉
  const sounding = live?.call ?? (creature === "songbird" && flutePhraseActive() ? "flute" : null);
  const [tab, setTabState] = useState(savedZooTab);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [, setSelTick] = useState(0);

  const setTab = (i: number) => {
    // 离开钢琴档先松开还按着的音，免得声音挂住不停
    if (tab === 1 && i !== 1) {
      const st = useStore.getState();
      for (const n of st.heldNotes) st.noteOff(n);
    }
    savedZooTab = i;
    setTabState(i);
  };

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPickerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen]);

  if (!def) return <section className="sing-panel zoo-panel" aria-label="动物园" />;
  const zh = CREATURE_ZH[def.id];
  const name = creatureName(def.id, def.name);
  const selCall = def.calls.find((c) => c.id === savedZooCall[def.id]) ?? def.calls[0];
  const selName = selCall ? callName(def.id, selCall.id, selCall.name) : "";

  /** 叫一声：声音立刻出，拟声字同时从嘴边飘出来 */
  const call = (creatureId: string, callId: string) => {
    savedZooCall[creatureId] = callId;
    setSelTick((n) => n + 1);
    noteCreatureCall(creatureId, callId);
    playCall(callId);
  };
  const stopCall = () => {
    engine.stopCall();
    noteCreatureStop();
  };
  /** 点选动物：剖面切过去，立刻自动播它的第一个叫声，不用再点叫法 */
  const pickAnimal = (c: CreatureDef) => {
    setPickerOpen(false);
    if (c.id !== creature) setCreature(c.id);
    const first = c.calls[0];
    if (first) call(c.id, first.id);
  };
  /** 点叫法：换上并叫一声；正在叫的这一条再点一下停 */
  const tapCall = (callId: string) => {
    if (sounding === callId) {
      savedZooCall[def.id] = callId;
      setSelTick((n) => n + 1);
      stopCall();
      return;
    }
    call(def.id, callId);
  };

  return (
    <section className="sing-panel zoo-panel" aria-label="动物园">
      <div className="sing-bar zoo-bar">
        <div className="seg sing-tabs" role="group" aria-label="动物园功能">
          {ZOO_TABS.map((t, i) => (
            <button key={t.label} type="button" className={tab === i ? "on" : ""} aria-pressed={tab === i} aria-label={t.aria} onClick={() => setTab(i)}>
              {t.label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button
          type="button"
          className="examples-btn zoo-animal-btn"
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          aria-label={`选动物，当前${name}，点开换动物并自动播第一个叫声`}
          onClick={() => setPickerOpen(true)}
        >
          {name}
          <span className="zoo-animal-arrow" aria-hidden="true">
            ▾
          </span>
        </button>
      </div>

      <div key={tab} className="sing-page zoo-page">
        {tab === 0 && (
          <>
            <p className="hint-text zoo-hint">点叫法叫一声，长按连叫；正在叫的再点一下停。换动物点右上角动物名。</p>
            <div className="zoo-calls" role="group" aria-label={`${name}的叫法`}>
              {def.calls.map((c) => {
                const cz = CALL_ZH[`${def.id}:${c.id}`];
                const cName = cz?.name ?? c.name;
                const isSounding = sounding === c.id;
                const isSel = selCall?.id === c.id;
                return (
                  <ZooButton
                    key={c.id}
                    className={`zoo-call${isSel ? " sel" : ""}${isSounding ? " sounding" : ""}`}
                    ariaLabel={isSounding ? `停下${cName}` : `${cName}，点一下叫一声，长按连叫`}
                    ariaPressed={isSel}
                    title={cz?.hint}
                    repeatMs={CALL_REPEAT[`${def.id}:${c.id}`] ?? 1600}
                    onTap={() => tapCall(c.id)}
                    onRepeat={() => call(def.id, c.id)}
                    onLongEnd={stopCall}
                  >
                    <span className="zoo-call-name">{isSounding ? "停" : cName}</span>
                    <span className="zoo-call-sub">
                      {callOno(def.id, c.id)}
                      {cz?.hint ? ` · ${cz.hint}` : ""}
                    </span>
                  </ZooButton>
                );
              })}
              {def.calls.length % 2 === 1 && (
                <div className="zoo-call zoo-call-note" aria-hidden="true">
                  <span className="zoo-call-sub">{zh?.role ? `拿手好戏：${zh.role}` : ""}</span>
                </div>
              )}
            </div>
            {zh?.blurb && <p className="zoo-blurb">{zh.blurb}</p>}
          </>
        )}

        {tab === 1 && (
          <div className="zoo-keys">
            <p className="hint-text zoo-hint">选叫法，琴块按音高叫；不选就按住定音高。左右滑连弹。</p>
            <div className="chip-row" role="group" aria-label="钢琴块弹什么">
              <Chip on={keyCall === null} onClick={() => setKeyCall(null)} ariaLabel="按住发声定音高" title="按住琴块发声，定音高">
                按住定音高
              </Chip>
              {def.calls.map((c) => (
                <Chip key={c.id} on={keyCall === c.id} onClick={() => setKeyCall(c.id)}>
                  {callName(def.id, c.id, c.name)}
                </Chip>
              ))}
            </div>
            <Keys size="compact" />
          </div>
        )}

        {tab === 2 && (
          <div className="sing-debug zoo-debug">
            {zh?.role && <p className="hint-text zoo-hint">拿手好戏：{zh.role}</p>}
            <ResetRow
              hint="滑杆乱了点重置回默认，动物叫法不动。"
              ariaLabel={`重置${name}调节到默认`}
              onReset={() => {
                setVolume(DEFAULT_VOLUME);
                for (const p of def.params) setCParam(p.key, p.default);
              }}
            />
            <div className="slider-grid">
              <BigSlider compact label="音量" value={volume} min={0} max={1} format={pct} onChange={setVolume} />
              {def.params.map((p) => {
                const mine = cparams[def.id]?.[p.key] ?? p.default;
                const value = sounding ? (live?.params[p.key] ?? mine) : mine;
                const digits = p.digits ?? (p.max - p.min <= 2 ? 2 : value < 100 && p.log ? 1 : 0);
                return (
                  <BigSlider
                    key={p.key}
                    compact
                    label={paramLabel(def.id, p.key, p.label)}
                    value={value}
                    min={p.min}
                    max={p.max}
                    log={p.log}
                    format={(v) => `${v.toFixed(digits)}${p.unit ? ` ${p.unit}` : ""}`}
                    onChange={(v) => setCParam(p.key, v)}
                  />
                );
              })}
            </div>
            <div className="chip-row">
              <Chip on={hold} onClick={() => void toggleBreath()} title="一直送气，用上面的滑杆捏声音">
                持续送气
              </Chip>
            </div>
          </div>
        )}
      </div>

      <div className="zoo-quick">
        <button
          type="button"
          className={`primary-btn small${hold ? " playing" : ""}`}
          aria-pressed={hold}
          aria-label={hold ? "停下持续送气" : "持续送气，去调节档用滑杆捏声音"}
          onClick={() => void toggleBreath()}
        >
          {hold ? "停气" : "持续送气"}
        </button>
        <Chip
          toggle={false}
          disabled={!sounding && !hold}
          ariaLabel="停下叫声"
          onClick={() => {
            stopCall();
            if (hold) setHold(false);
          }}
        >
          停叫
        </Chip>
        <span className="hint-text zoo-quick-hint">
          {name}
          {selName && ` · ${selName}`}
        </span>
      </div>

      {pickerOpen && (
        <div className="examples-backdrop" role="dialog" aria-modal="true" aria-label="选动物" onClick={() => setPickerOpen(false)}>
          <div className="examples-sheet picker-sheet zoo-picker" onClick={(e) => e.stopPropagation()}>
            <div className="examples-head">
              <h2>选动物</h2>
              <button type="button" className="chip" aria-label="关闭选动物" onClick={() => setPickerOpen(false)}>
                关闭
              </button>
            </div>
            <p className="hint-text zoo-hint">点哪只，上面剖面就换成哪只，并自动播它的第一个叫声。</p>
            <div className="picker-grid">
              {CREATURES.map((c) => {
                const cName = creatureName(c.id, c.name);
                const on = c.id === creature;
                const first = c.calls[0];
                const firstName = first ? callName(c.id, first.id, first.name) : "";
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`picker-item zoo-picker-item${on ? " on" : ""}`}
                    aria-pressed={on}
                    aria-label={on ? `${cName}（当前），点一下再播第一个叫声${firstName}` : `选${cName}，自动播第一个叫声${firstName}`}
                    onClick={() => pickAnimal(c)}
                  >
                    <span className="zoo-picker-name">
                      <b>{cName}</b>
                      <span className="zoo-picker-ono">{creatureOno(c.id)}</span>
                    </span>
                    {on ? <span className="picker-now">当前</span> : <span className="zoo-picker-first">{firstName}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
