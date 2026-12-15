/**
 * 插件桥的空桩：上游 CHIMERA 有 DAW 插件形态，声带模拟器只有网页形态。
 * 保留同一组导出，让搬过来的引擎/状态代码不用改分支；inPlugin 恒为 false，
 * 所有插件通道都是空操作。
 */
export const inPlugin = false;
export function ipc(_msg: unknown): void {}
export function sendToPlugin(_msg: unknown): void {}
export function setParam(_name: string, _value: number): void {}
export function volumeToDb(v: number): number {
  return 20 * Math.log10(Math.max(v, 1e-4));
}
/** 插件里参数修订号；网页形态恒为 0（拖动不会被外部改写打断）。 */
export function currentRevision(): number {
  return 0;
}
