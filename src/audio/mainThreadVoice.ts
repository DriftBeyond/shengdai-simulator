/**
 * 主线程兜底渲染：有些环境（沙箱 iframe 等）里 Blob 地址的 AudioWorklet 加载会挂起或被拦，
 * 那就把同一份处理器逻辑（worklet/processorMain.ts）放到主线程跑，用 ScriptProcessorNode 出声。
 * 声音与音频线程版一致，只是渲染位置不同、延迟大一点。
 */
import { ChimeraProcessorMain } from "../worklet/processorMain";
import type { FromWorklet, ToWorklet } from "../worklet/protocol";

export class MainThreadVoice {
  /** 与 AudioWorkletNode 同形的门面：postMessage 进处理器，onmessage 只是占位（回话走构造回调） */
  readonly port: { onmessage: unknown; postMessage: (m: ToWorklet) => void };
  private readonly node: ScriptProcessorNode;
  private readonly proc: ChimeraProcessorMain;

  constructor(ctx: AudioContext, module: WebAssembly.Module, onMessage: (m: FromWorklet) => void) {
    this.proc = new ChimeraProcessorMain({
      processorOptions: { module },
      sampleRate: ctx.sampleRate,
      onMessage,
    });
    this.port = {
      onmessage: null,
      postMessage: (m: ToWorklet) => this.proc.port.onmessage?.({ data: m }),
    };
    this.node = ctx.createScriptProcessor(2048, 0, 2);
    this.node.onaudioprocess = (e: AudioProcessingEvent) => {
      const ch0 = e.outputBuffer.getChannelData(0);
      const ch1 = e.outputBuffer.getChannelData(1);
      // 按 128 采样一片喂，和音频线程的渲染量子一致，遥测节奏不变
      for (let o = 0; o < ch0.length; o += 128) {
        this.proc.process([], [[ch0.subarray(o, o + 128), ch1.subarray(o, o + 128)]]);
      }
    };
  }

  connect(dest: AudioNode): void {
    this.node.connect(dest);
  }

  disconnect(): void {
    this.node.disconnect();
  }
}
