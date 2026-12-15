/**
 * 嘴打鼓的嘴边飘字：哪个鼓点响，哪个拟声字就在那一瞬间从嘴边出生
 * （咚、哒、呲、嘶…），跟唱歌说话一个规矩——字跟着声音走，声音不跟着字走。
 * 节拍播放时读引擎报的当前步；手点垫子时由面板报一声，短暂盖过节拍的字。
 * 飘速跟节拍走：打得快字飘得快，不叠字。
 */
import { engine } from "../audio/AudioEngine";
import { useStore } from "./store";
import { beatOno } from "./beat";
import type { MouthWord } from "./mouthWords";

let counter = 0;
let lastStep = -1;
let current: MouthWord | null = null;
let manual: (MouthWord & { until: number }) | null = null;

/** 手点垫子（或点亮格子试听）时报一声：这个拟声字立刻从嘴边飘出来 */
export function noteBeatHit(id: string): void {
  manual = { key: ++counter, text: beatOno(id), until: performance.now() + 450 };
}

/** 此刻嘴边该飘的字：手点的优先，其次是节拍正响的那一步，空步不飘 */
export function beatWordNow(): MouthWord | null {
  if (manual && performance.now() < manual.until) return manual;
  manual = null;
  const beat = useStore.getState().beat;
  if (!beat.playing) {
    lastStep = -1;
    current = null;
    return null;
  }
  const step = engine.latest?.beatStep ?? -1;
  if (step !== lastStep) {
    lastStep = step;
    const s = step >= 0 ? beat.steps[step] : null;
    current = s ? { key: ++counter, text: beatOno(s.id) } : null;
  }
  return current;
}

/** 飘速倍率：速度越快字飘得越快，免得快打时字叠成一坨 */
export function beatSpeedScale(): number {
  const bpm = useStore.getState().beat.bpm;
  return Math.min(1.9, Math.max(0.65, bpm / 105));
}
