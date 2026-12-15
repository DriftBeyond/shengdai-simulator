/** MIDI 已砍（手机用不上）；保留接口让状态代码不用改，恒为不支持。 */
export type MidiStatus = "off" | "connecting" | "on" | "denied";
export function midiSupported(): boolean {
  return false;
}
export function connectMidi(_handlers: {
  noteOn: (n: number, v: number) => void;
  noteOff: (n: number) => void;
  inputs: (names: string[]) => void;
}): Promise<void> {
  return Promise.reject(new Error("MIDI 不支持"));
}
export function disconnectMidi(): void {}
