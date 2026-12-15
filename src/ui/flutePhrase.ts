/**
 * 鸣禽第一个叫法「长笛乐句」的彩蛋：原作者的三音双声（你短促、干重音、嘛拖长上扬），
 * 嘴边飘字逐音飘「你」「干」「嘛」，霓虹色，字跟着声音走；
 * 按钮名字和说明都不剧透，玩家点下去自己发现。
 *
 * 叫法本身在引擎（WASM）里，三音的时间照原作者的谱：
 * 你 0.02–0.23s、干 0.30–0.53s、嘛 0.60–1.20s。前端只管飘字，
 * 不补尾音、不驱动鸣禽参数、不碰气门——声音就是原作者那三声，原汁原味。
 *
 * 乐句时钟跟引擎的音频时钟走（鸣禽遥测里的 clock），不跟墙钟：
 * 设备卡顿时音频时钟和墙钟会脱节，字必须贴着声音，不能贴着墙。
 */
import { liveTelemetry } from "./creatureLive";
import type { MouthWord } from "./mouthWords";

/** 三个音的发声时刻（毫秒，相对叫法开始）与飘的字 */
const NOTES: { at: number; text: string }[] = [
  { at: 20, text: "你" },
  { at: 300, text: "干" },
  { at: 600, text: "嘛" },
];
/** 乐句总长：嘛 1.20s 收声，字再多飘一小会儿；这段时间按钮保持「停」、通用拟声字不插进来 */
const PHRASE_MS = 1350;

/** 乐句发出时刻（墙钟），只用来兜底过期；0 = 没在唱 */
let startWall = 0;
/** 叫法在音频时钟上的开始时刻（秒）；遥测里第一次看见 flute 在响时定下 */
let startClock: number | null = null;
let phraseId = 0;

/** 乐句已经唱了多久（毫秒，音频时钟）；还没对上叫法就 null */
function elapsedMs(): number | null {
  if (!startWall) return null;
  const live = liveTelemetry("songbird");
  if (startClock === null) {
    if (!live || live.call !== "flute") return null;
    // 遥测每约 16ms 一帧，叫法开始比第一帧遥测早一点点
    startClock = live.clock - 0.03;
  }
  if (!live) return null;
  return (live.clock - startClock) * 1000;
}

/** 乐句进行中（含字飘完前）：这段时间不许冒别的拟声字 */
export function flutePhraseActive(): boolean {
  if (!startWall) return false;
  // 墙钟只兜底防挂死，放得很宽：设备卡顿时音频时钟走得比墙钟慢得多
  if (performance.now() - startWall > 60000) return false;
  const t = elapsedMs();
  return t === null || t < PHRASE_MS;
}

/** 此刻该飘的字（按乐句时钟现算，逐音），没有就 null */
export function fluteWordNow(): MouthWord | null {
  if (!startWall) return null;
  const t = elapsedMs();
  if (t === null) {
    // 叫法一直没对上（被停了/引擎没起来）：墙钟兜底过期，别把状态挂住
    if (performance.now() - startWall > 30000) cancelFlutePhrase();
    return null;
  }
  if (t >= PHRASE_MS) {
    startWall = 0;
    startClock = null;
    return null;
  }
  for (let i = NOTES.length - 1; i >= 0; i--) {
    const n = NOTES[i];
    if (n && t >= n.at) return { key: `flute-${phraseId}-${i}`, text: n.text };
  }
  return null;
}

/** 停下乐句：清掉还没飘的字。声音本身由调用方停（engine.stopCall）。 */
export function cancelFlutePhrase(): void {
  startWall = 0;
  startClock = null;
}

/** 叫法刚发给引擎时调它：记下乐句，飘字按音频时钟逐音走 */
export function startFlutePhrase(): void {
  cancelFlutePhrase();
  phraseId++;
  startWall = performance.now();
  startClock = null;
}
