// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
import { create } from "zustand";
import { engine } from "../audio/AudioEngine.ts";
import { inPlugin } from "../audio/pluginBridge.ts";
import { DEFAULT_SOURCE, type VoiceSource } from "../wasm/engine.ts";
import { NEUTRAL, restTip, type HumanArtic } from "../wasm/engine.ts";
import { defaultF0, PRESETS, sameBody, type BodyMix } from "./body.ts";
import { creatureById } from "../wasm/engine.ts";
import type { ParamDef } from "../wasm/types.ts";
import { BASS_NOTE, beatReady, type BeatStep } from "../wasm/engine.ts";
import { BEAT_MIC_DEFAULT, BEAT_PATTERNS, DEFAULT_PATTERN, loadKeptBeat, patternSteps, saveKeptBeat } from "./beat.ts";
import { singNoteOn, singNoteOff, stopSinging } from "./singing.ts";
import { stopSpeaking } from "./speech.ts";
import { cancelFlutePhrase, startFlutePhrase } from "./flutePhrase.ts";
import { loadKeptSettings, saveKeptSettings, type ThreeDMode } from "./kept.ts";
import { connectMidi, disconnectMidi, type MidiStatus } from "./midi.ts";

export type Mode = "play" | "speak" | "sing" | "bestiary" | "beatbox";
/** 有人头的四页：3D 开关按页独立，唱歌页开 3D 不串到其他页 */
export type HumanMode = ThreeDMode;

/**
 * 校准默认值：第一次打开就是这套，各页「重置」也回这套，两处共用同一份数，
 * 免得以后改了初始值、重置还回旧数。音量别太冲，音色往清楚里调
 * （少气声、少粗糙、音高不漂、明亮一点，手机外放也听得清字），
 * 歌手共鸣（会厌收窄）给到 0.45。
 */
export const DEFAULT_VOLUME = 0.6;
export const CALIBRATED_SOURCE = { brightness: 0.35, breathiness: 0.08, roughness: 0.05, drift: 2 };
export const CALIBRATED_EPILARYNX = 0.45;

/** 校准姿势：中立口型 + 舌尖自然落位 + 歌手共鸣。第一次打开、唱歌说话发声都用这套 */
export function calibratedArtic(): HumanArtic {
  const tip = restTip(NEUTRAL.jaw, NEUTRAL.tbX, NEUTRAL.tbY);
  return { ...NEUTRAL, ttX: tip.x, ttY: tip.y, epilarynx: CALIBRATED_EPILARYNX };
}

/** 校准声音：引擎默认 + 校准音色，基频跟嗓音走 */
export function calibratedSource(body: BodyMix): VoiceSource {
  return { ...DEFAULT_SOURCE, f0: defaultF0(body), ...CALIBRATED_SOURCE };
}

export interface BeatState {
  steps: (BeatStep | null)[];
  bpm: number;
  swing: number;
  playing: boolean;
  /** preset the pattern came from (null once edited) */
  preset: string | null;
  /** in the plugin: the sequencer follows the host's transport (the setting), it is doing so now, and the host's tempo */
  follow: boolean;
  following: boolean;
  hostBpm: number;
}

export interface ViewOptions {
  pressure: boolean;
  particles: boolean;
  grid: boolean;
  calipers: boolean;
}

interface State {
  started: boolean;
  starting: boolean;
  startError: string | null;
  /** the device couldn't keep up at 48 kHz: the voice runs at 32 kHz (see AudioEngine) */
  lightAudio: boolean;
  /** the device can't keep up even so: the voice breaks up or goes silent */
  overloaded: boolean;
  /** the body shown; while the body pad is dragged it runs ahead of the voice (see previewBody) */
  body: BodyMix;
  source: VoiceSource;
  artic: HumanArtic;
  tipFree: boolean;
  volume: number;
  /** sustained breath (drone) independent of keys */
  hold: boolean;
  heldNotes: number[];
  view: ViewOptions;
  /** 每页人头用 3D 还是剖面图，四页各记各的、各自存档 */
  threeDByMode: Record<HumanMode, boolean>;
  setThreeD: (mode: HumanMode, on: boolean) => void;
  mode: Mode;
  setMode: (m: Mode) => void;
  /** active non-human creature in the bestiary */
  creature: string;
  cparams: Record<string, Record<string, number>>;
  setCreature: (id: string) => void;
  setCParam: (key: string, v: number) => void;
  playCall: (id: string, pitch?: number) => void;
  /** what the keys do in the bestiary: hold the voice at a pitch (null) or trigger this call */
  keyCall: string | null;
  setKeyCall: (id: string | null) => void;
  beat: BeatState;
  /** close-mic sound (proximity bass + compression) in beatbox mode */
  mic: boolean;
  /** hum note for new hum steps: follows the last key played */
  bassNote: number;
  setBassNote: (midi: number) => void;
  setBeatSteps: (steps: (BeatStep | null)[], preset?: string | null) => void;
  /** one sound per step: set it, or clear the step if that sound is already there */
  toggleBeatStep: (i: number, id: string) => void;
  setBeatTempo: (v: { bpm?: number; swing?: number }) => void;
  setBeatPlaying: (on: boolean) => void;
  setBeatFollow: (on: boolean) => void;
  loadBeatPreset: (name: string) => void;
  beatHit: (id: string) => void;
  setMic: (on: boolean) => void;
  start: () => Promise<void>;
  /** switch the voice to this body (rebuilds its airway) */
  setBody: (b: BodyMix) => void;
  /** show this body without rebuilding the voice yet (a drag in progress; setBody commits it) */
  previewBody: (b: BodyMix) => void;
  setSource: (v: Partial<VoiceSource>) => void;
  setArtic: (v: Partial<HumanArtic>, tipFree?: boolean) => void;
  setVolume: (v: number) => void;
  setHold: (h: boolean) => void;
  /** Breathe: on (starting the audio first, if need be) or off */
  toggleBreath: () => Promise<void>;
  /** a key went down (velocity 1..127; the on-screen keys send 96) */
  noteOn: (midi: number, velocity?: number) => void;
  noteOff: (midi: number) => void;
  midi: { status: MidiStatus; inputs: string[] };
  setMidi: (on: boolean) => void;
  setView: (v: Partial<ViewOptions>) => void;
}

const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/**
 * Map a key to a creature's pitch range: shift the whole keyboard by whole octaves so middle C
 * lands near the middle of the range (adjacent octaves stay distinct), then fold stragglers in.
 */
export function creatureKeyHz(midi: number, p: Pick<ParamDef, "min" | "max">): number {
  const shift = Math.round(Math.log2(Math.sqrt(p.min * p.max) / midiToHz(60)));
  let f = midiToHz(midi) * Math.pow(2, shift);
  while (f > p.max) f /= 2;
  while (f < p.min) f *= 2;
  return Math.min(p.max, f);
}

function updateGate(s: { hold: boolean; heldNotes: number[]; mode: Mode; keyCall: string | null }) {
  if (inPlugin) {
    // the keys' breath is Rust's, from whichever keys are down
    engine.pluginHold(s.hold);
    return;
  }
  // keys that trigger calls leave the breath to the call; sung notes breathe by themselves
  const keysBreathe = !(s.mode === "bestiary" && s.keyCall) && s.mode !== "sing";
  engine.gate(s.hold || (keysBreathe && s.heldNotes.length > 0) ? 1 : 0);
}

/** Everything the voice plays from, sent to an engine that knows none of it (a new one). */
function sendState(s: State) {
  engine.setVolume(s.volume);
  if (!sameBody(s.body, PRESETS.male)) engine.setBody(s.body);
  engine.setSource(s.source);
  engine.setArtic(s.artic, s.tipFree);
  if (s.mode === "bestiary") engine.setCreature(s.creature, s.cparams[s.creature]);
  if (s.mode === "beatbox") {
    engine.setMic(s.mic);
    engine.setBeat({ steps: s.beat.steps, bpm: s.beat.bpm, swing: s.beat.swing, playing: s.beat.playing });
  }
  updateGate(s);
}

let startPromise: Promise<void> | null = null;

/**
 * A key pressed before the audio exists is sent once it does: only if that same press is still
 * down (not a later press of the same key) and the mode and body have not changed since.
 */
let pressSerial = 0;
const pressOf = new Map<number, number>();
/** 每个键最近一次松开的是哪一下按下：启动没好就松开的第一下，要补一声 */
const releasedPress = new Map<number, number>();
let session = 0;

/**
 * 玩声带和其余页各存一套姿势+声音，切页时换上各自那套。
 * 玩声带把舌头喉咙拖得再乱、滑杆调得再怪（耳语、气泡音、假声带都算），只留本页：
 * 切去唱歌/说话/嘴打鼓/动物园，立刻换回校准那套再发声，歌唱得准、话讲得清；
 * 唱歌调试里调的气声、歌手共鸣等也存在校准那套里，不会被玩声带冲掉。
 * 切回玩声带，刚才的乱姿势原样还在，接着玩。
 * 嘴打鼓另有它自己的待命姿势（poseBeforeBeat），进出时在校准那套之上叠加、还原。
 */
interface VoiceSetup {
  artic: HumanArtic;
  tipFree: boolean;
  source: VoiceSource;
  body: BodyMix;
}
let playSetup: VoiceSetup | null = null;
let stageSetup: VoiceSetup | null = null;
let poseBeforeBeat: VoiceSetup | null = null;
const snapSetup = (s: State): VoiceSetup => ({ artic: { ...s.artic }, tipFree: s.tipFree, source: { ...s.source }, body: s.body });

/** 上次编的节奏（节奏+速度一起存档，刷新不丢）；没存档就用原作者第一条预设 */
const KEPT_BEAT = loadKeptBeat();

/**
 * 上次的音量、嗓音、动物和动物参数（统一存档，刷新不丢）；插件里不存。
 * 动物参数逐项对着动物定义验：不认识的动物/参数丢掉，值夹回滑杆范围，
 * 免得旧存档把新版引擎的参数顶到范围外。
 */
const KEPT_SETTINGS = inPlugin ? {} : loadKeptSettings();
const KEPT_BODY = KEPT_SETTINGS.body ?? PRESETS.male;
/**
 * 每页 3D 各记各的。旧存档只有一个全局开关：拿它当四页的底子迁移过来，
 * 样子不变，之后哪页开关只动哪页。没存过默认开（原作者 3D 人头）。
 */
const KEPT_THREE_D_LEGACY = KEPT_SETTINGS.threeD ?? true;
const KEPT_THREE_D_BY_MODE: Record<HumanMode, boolean> = {
  sing: KEPT_SETTINGS.threeDByMode?.sing ?? KEPT_THREE_D_LEGACY,
  play: KEPT_SETTINGS.threeDByMode?.play ?? KEPT_THREE_D_LEGACY,
  speak: KEPT_SETTINGS.threeDByMode?.speak ?? KEPT_THREE_D_LEGACY,
  beatbox: KEPT_SETTINGS.threeDByMode?.beatbox ?? KEPT_THREE_D_LEGACY,
};
const KEPT_CREATURE =
  KEPT_SETTINGS.creature && creatureById(KEPT_SETTINGS.creature) ? KEPT_SETTINGS.creature : "songbird";
const KEPT_CPARAMS: Record<string, Record<string, number>> = {};
for (const [creatureId, params] of Object.entries(KEPT_SETTINGS.cparams ?? {})) {
  const def = creatureById(creatureId);
  if (!def) continue;
  const clean: Record<string, number> = {};
  for (const p of def.params) {
    const v = params[p.key];
    if (typeof v === "number" && Number.isFinite(v)) clean[p.key] = Math.min(p.max, Math.max(p.min, v));
  }
  if (Object.keys(clean).length) KEPT_CPARAMS[creatureId] = clean;
}

export const useStore = create<State>((set, get) => ({
  started: false,
  starting: false,
  startError: null,
  lightAudio: false,
  overloaded: false,
  body: KEPT_BODY,
  // 校准声音/姿势见 calibratedSource/calibratedArtic；基频跟恢复的嗓音走（女声/童声刷新回来音高不能还停在男声）
  source: calibratedSource(KEPT_BODY),
  artic: calibratedArtic(),
  tipFree: true,
  // 默认音量见 DEFAULT_VOLUME：第一次点唱不吓人，嫌小拖顶栏滑杆，拖完存档记住
  volume: KEPT_SETTINGS.volume ?? DEFAULT_VOLUME,
  hold: false,
  heldNotes: [],
  view: { pressure: true, particles: true, grid: false, calipers: true },
  // 原作者 3D 人头默认开（2026-12-18 搬入），四页各记各的；关掉哪页存档哪页
  threeDByMode: KEPT_THREE_D_BY_MODE,
  setThreeD: (mode, on) => set((s) => ({ threeDByMode: { ...s.threeDByMode, [mode]: on } })),
  // the app opens on Sing: hearing a song is the quickest way in (the plugin opens there too)
  mode: "sing",
  setMode: (m) => {
    const prev = get().mode;
    if (prev === m) return;
    // 长笛乐句的飘字归动物园页：切走先停，别让字追到别的页签
    cancelFlutePhrase();
    if (inPlugin) {
      // Rust stops the notes and the breath when the mode changes, and applies Beatbox's posture
      // on the audio thread without overwriting Play's host parameters
      set({ mode: m, heldNotes: [], hold: false });
      engine.pluginMode(m);
      return;
    }
    session++;
    // notes held across the switch would keep breathing into the other voice
    set({ mode: m, heldNotes: [] });
    // 换上目标页那套姿势+声音。嗓音在另一页换过的话姿势照旧、基频跟新嗓音走，
    // 别把旧嗓音的音高带回来。
    const applySetup = (setup: VoiceSetup) => {
      const s = get();
      get().setSource(sameBody(setup.body, s.body) ? setup.source : { ...setup.source, f0: defaultF0(s.body) });
      get().setArtic(setup.artic, setup.tipFree);
    };
    if (prev === "play") {
      // 乱姿势存回玩声带本页，其余页换校准那套再发声
      playSetup = snapSetup(get());
      applySetup(
        stageSetup ?? { artic: calibratedArtic(), tipFree: true, source: calibratedSource(get().body), body: get().body },
      );
    }
    // speech belongs to Speak: under a creature the human clock stops and it would resume later
    if (prev === "speak" || m === "bestiary") stopSpeaking();
    if ((prev === "bestiary") !== (m === "bestiary")) {
      // a sustain belongs to the voice it was started on
      set({ hold: false });
      const s = get();
      engine.setCreature(m === "bestiary" ? s.creature : "human", s.cparams[s.creature]);
    }
    if (prev === "beatbox") {
      get().setBeatPlaying(false);
      engine.setMic(false);
      // 待命姿势和哼鸣改掉的音高都还原成进嘴打鼓前那套
      if (poseBeforeBeat) applySetup(poseBeforeBeat);
      poseBeforeBeat = null;
    }
    if (prev === "sing") stopSinging();
    if (m === "play") {
      // 先把其余页那套存好（嘴打鼓的待命姿势上面已还原），再换回玩声带自己的乱姿势；
      // 第一次进来还没有自己的，就从校准那套开始拖
      stageSetup = snapSetup(get());
      if (playSetup) applySetup(playSetup);
    }
    // speech and song breathe by themselves: a held breath would drone under them
    if (m === "speak" || m === "sing") set({ hold: false });
    if (m === "beatbox") {
      // a beatboxer waits with the jaw nearly closed; the sounds bring their own breath
      set({ hold: false });
      poseBeforeBeat = snapSetup(get());
      get().setArtic(beatReady(get().body));
      engine.setMic(get().mic);
    }
    updateGate(get());
  },
  creature: KEPT_CREATURE,
  cparams: KEPT_CPARAMS,
  keyCall: null,
  setKeyCall: (id) => {
    set({ keyCall: id, heldNotes: [] });
    updateGate(get());
  },
  beat: {
    steps: KEPT_BEAT?.steps ?? patternSteps(DEFAULT_PATTERN),
    bpm: KEPT_BEAT?.bpm ?? DEFAULT_PATTERN.bpm,
    swing: KEPT_BEAT?.swing ?? DEFAULT_PATTERN.swing,
    playing: false,
    preset: KEPT_BEAT ? KEPT_BEAT.preset : DEFAULT_PATTERN.label,
    follow: true,
    following: false,
    hostBpm: 0,
  },
  mic: KEPT_BEAT?.mic ?? BEAT_MIC_DEFAULT,
  bassNote: BASS_NOTE,
  setBassNote: (midi) => set({ bassNote: midi }),
  setBeatSteps: (steps, preset = null) => {
    set((s) => ({ beat: { ...s.beat, steps, preset } }));
    engine.setBeat({ steps, preset });
  },
  toggleBeatStep: (i, id) => {
    const steps = get().beat.steps.slice();
    steps[i] = steps[i]?.id === id ? null : id === "m" ? { id, note: get().bassNote } : { id };
    get().setBeatSteps(steps);
  },
  setBeatTempo: (v) => {
    set((s) => ({ beat: { ...s.beat, ...v } }));
    engine.setBeat(v);
  },
  setBeatPlaying: (on) => {
    if (on === get().beat.playing) return;
    set((s) => ({ beat: { ...s.beat, playing: on } }));
    if (inPlugin) {
      engine.setBeat({ playing: on });
      return;
    }
    if (!on) {
      engine.setBeat({ playing: false });
      return;
    }
    void get()
      .start()
      .then(() => {
        const b = get().beat;
        // the audio didn't start: the beat isn't playing, so its button offers Play (a retry), not Stop
        if (!get().started) set((s) => ({ beat: { ...s.beat, playing: false } }));
        else if (b.playing) engine.setBeat({ steps: b.steps, bpm: b.bpm, swing: b.swing, playing: true });
      });
  },
  setBeatFollow: (on) => {
    set((s) => ({ beat: { ...s.beat, follow: on } }));
    engine.pluginFollowHost(on);
  },
  loadBeatPreset: (name) => {
    const p = BEAT_PATTERNS.find((x) => x.label === name);
    if (!p) return;
    get().setBeatSteps(patternSteps(p), p.label);
    // 空白只清格子，速度留着玩家自己的
    if (p.text) get().setBeatTempo({ bpm: p.bpm, swing: p.swing });
  },
  beatHit: (id) => {
    void get()
      .start()
      .then(() => {
        if (get().started) engine.beatHit(id, id === "m" ? get().bassNote : undefined);
      });
  },
  setMic: (on) => {
    set({ mic: on });
    if (inPlugin || get().mode === "beatbox") engine.setMic(on);
  },
  setCreature: (id) => {
    if (id === get().creature) return;
    // 换动物前先停长笛乐句飘字
    cancelFlutePhrase();
    set({ creature: id, keyCall: null, heldNotes: [] });
    if (get().mode === "bestiary") engine.setCreature(id, get().cparams[id]);
    updateGate(get());
  },
  setCParam: (key, v) => {
    const id = get().creature;
    set((s) => ({ cparams: { ...s.cparams, [id]: { ...(s.cparams[id] ?? {}), [key]: v } } }));
    engine.setCreatureParams({ [key]: v });
  },
  playCall: (id, pitch) => {
    void get()
      .start()
      .then(() => {
        if (!get().started) return;
        engine.playCall(id, pitch);
        // 鸣禽「长笛乐句」彩蛋：原作者三音，飘字逐音走（见 flutePhrase.ts），不补尾音。
        // 声音真发出去才排乐句，第一次点等引擎启动也不会字先于声。
        if (!inPlugin && id === "flute" && get().mode === "bestiary" && get().creature === "songbird") {
          startFlutePhrase();
        } else {
          cancelFlutePhrase();
        }
      });
  },
  start: () => {
    if (get().started) return Promise.resolve();
    if (startPromise) return startPromise;
    set({ starting: true, startError: null });
    startPromise = (async () => {
      try {
        await engine.start();
        // anything set before audio existed was not delivered: send the whole state now
        sendState(get());
        set({ started: true, starting: false });
      } catch (e) {
        set({ starting: false, startError: e instanceof Error ? e.message : String(e) });
      } finally {
        startPromise = null;
      }
    })();
    return startPromise;
  },
  setBody: (b) => {
    session++;
    // the new voice starts without the old one's score: a sung note would hang
    if (get().mode === "sing") stopSinging();
    const f0 = defaultF0(b);
    // nor does speech carry over (and the new voice's clock starts again from zero)
    if (get().mode === "speak") stopSpeaking();
    set((s) => ({ body: b, source: { ...s.source, f0 } }));
    engine.setBody(b);
  },
  previewBody: (b) => set({ body: b }),
  setSource: (v) => {
    set((s) => ({ source: { ...s.source, ...v } }));
    engine.setSource(v);
  },
  setArtic: (v, tipFree) => {
    set((s) => ({ artic: { ...s.artic, ...v }, tipFree: tipFree ?? s.tipFree }));
    engine.setArtic(v, tipFree);
  },
  setVolume: (v) => {
    set({ volume: v });
    engine.setVolume(v);
  },
  setHold: (h) => {
    set({ hold: h });
    updateGate(get());
  },
  toggleBreath: async () => {
    if (get().hold) return get().setHold(false);
    // on at once, so a second press while the audio starts turns it off again; switching tabs
    // meanwhile clears it as any switch does (setMode)
    get().setHold(true);
    await get().start();
    // the audio didn't start: nothing breathes, so the button offers Breathe (a retry) again
    if (!get().started) get().setHold(false);
  },
  noteOn: (midi, velocity = 96) => {
    const held = get().heldNotes.filter((n) => n !== midi).concat(midi);
    set({ heldNotes: held });
    if (inPlugin) {
      // new hum steps take the last key played
      if (get().mode === "beatbox") set({ bassNote: midi });
      engine.pluginNote(midi, true, velocity);
      return;
    }
    const s = get();
    const press = ++pressSerial;
    pressOf.set(midi, press);
    // 没有单独的开始按钮：按下琴键就是启动手势。启动要一会儿（第一次还要加载引擎），
    // 这一下不能白点——还按着就补发一次性消息（唱的字、动物叫声；持续音高和气息
    // 启动时会整体重发），已经松开就补一声短音。只补最后一下，滑过的中间键不补。
    if (!s.started) {
      const sess = session;
      void s.start().then(() => {
        const t = get();
        if (!t.started || session !== sess) return;
        if (pressOf.get(midi) === press) {
          if (t.mode === "sing" || (t.mode === "bestiary" && t.keyCall)) t.noteOn(midi, velocity);
        } else if (releasedPress.get(midi) === press && press === pressSerial) {
          t.noteOn(midi, velocity);
          const replay = pressOf.get(midi);
          setTimeout(() => {
            if (pressOf.get(midi) === replay) get().noteOff(midi);
          }, 240);
        }
      });
      if (s.mode === "sing" || (s.mode === "bestiary" && s.keyCall)) return;
    }
    if (s.mode === "sing") singNoteOn(midi, velocity, s.body);
    else if (s.mode === "bestiary") {
      const pp = creatureById(s.creature)?.params.find((p) => p.role === "pitch");
      const f = pp ? creatureKeyHz(midi, pp) : undefined;
      if (s.keyCall) s.playCall(s.keyCall, f);
      else if (pp && f) {
        // 按住定音高是用户接管鸣禽：长笛乐句飘字先停
        cancelFlutePhrase();
        s.setCParam(pp.key, f);
      }
    } else if (s.mode === "beatbox") {
      // keys hum a bass note under the beat (lips shut, nose open); new hum steps take it too
      set({ bassNote: midi });
      if (held.length === 1) s.setArtic({ lipAp: -0.25, velum: 0.9 });
      s.setSource({ f0: midiToHz(midi) });
    } else s.setSource({ f0: midiToHz(midi) });
    updateGate(get());
  },
  noteOff: (midi) => {
    const press = pressOf.get(midi);
    if (press !== undefined) releasedPress.set(midi, press);
    pressOf.delete(midi);
    const held = get().heldNotes.filter((n) => n !== midi);
    set({ heldNotes: held });
    if (inPlugin) {
      engine.pluginNote(midi, false);
      return;
    }
    const s = get();
    if (s.mode === "sing") {
      singNoteOff(midi, s.body);
      return;
    }
    if (s.mode === "beatbox" && !held.length) s.setArtic({ lipAp: beatReady(s.body).lipAp, velum: NEUTRAL.velum });
    if (held.length) {
      // fall back to the most recent note still held (legato)
      const last = held[held.length - 1];
      if (s.mode !== "bestiary") s.setSource({ f0: midiToHz(last) });
      else if (!s.keyCall) {
        const pp = creatureById(s.creature)?.params.find((p) => p.role === "pitch");
        if (pp) s.setCParam(pp.key, creatureKeyHz(last, pp));
      }
    }
    updateGate(get());
  },
  setView: (v) => set((s) => ({ view: { ...s.view, ...v } })),
  midi: { status: "off", inputs: [] },
  setMidi: (on) => {
    const noteOff = (n: number) => get().noteOff(n);
    if (!on) {
      disconnectMidi();
      set({ midi: { status: "off", inputs: [] } });
      return;
    }
    set({ midi: { status: "connecting", inputs: [] } });
    // the click that connects is also the gesture that may start audio
    void get().start();
    connectMidi({
      noteOn: (n, v) => {
        void get().start();
        get().noteOn(n, v);
      },
      noteOff,
      inputs: (names) => set({ midi: { status: "on", inputs: names } }),
    }).catch(() => {
      if (get().midi.status === "connecting") set({ midi: { status: "denied", inputs: [] } });
    });
  },
}));

// 嘴打鼓存档：节奏、速度、摇摆、贴嘴麦一改就存，刷新回来还是编好的那套（播放状态不存）
useStore.subscribe((s, p) => {
  if (s.beat.steps === p.beat.steps && s.beat.bpm === p.beat.bpm && s.beat.swing === p.beat.swing && s.beat.preset === p.beat.preset && s.mic === p.mic) return;
  saveKeptBeat({ steps: s.beat.steps, bpm: s.beat.bpm, swing: s.beat.swing, preset: s.beat.preset, mic: s.mic });
});

// 统一存档：音量、嗓音、动物、动物参数、每页 3D 开关一改就存，刷新回来还是上次那套
useStore.subscribe((s, p) => {
  if (inPlugin) return;
  if (s.volume === p.volume && s.body === p.body && s.creature === p.creature && s.cparams === p.cparams && s.threeDByMode === p.threeDByMode) return;
  saveKeptSettings({ volume: s.volume, body: s.body, creature: s.creature, cparams: s.cparams, threeDByMode: s.threeDByMode });
});

engine.onStatus(() => useStore.setState({ lightAudio: engine.light, overloaded: engine.overloaded }));
// the lighter audio is a new engine: the phrase being sung or spoken is gone (the score was the
// old engine's), and the rest is sent again
engine.onRebuilt(() => {
  session++;
  stopSinging();
  stopSpeaking();
  useStore.setState({ heldNotes: [] });
  sendState(useStore.getState());
});
