// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
/**
 * The CHIMERA engine (Rust, compiled to wasm) on the main thread: one compiled module, shared
 * with the AudioWorklet (which instantiates its own copy), and a synchronous JSON call interface
 * for everything that is not real time (planning, G2P, geometry, catalogues).
 * `initChimera()` must resolve before anything calls into the engine (main.tsx awaits it).
 */
import wasmUrl from "../assets/chimera.wasm?url";
import { Deadline } from "./deadline.ts";

type Fn = (...a: number[]) => number;
export interface ChimeraExports {
  memory: WebAssembly.Memory;
  chimera_alloc: Fn;
  chimera_free: Fn;
  chimera_call: Fn;
  chimera_result_ptr: Fn;
  chimera_result_len: Fn;
  [name: string]: Fn | WebAssembly.Memory;
}

let module: WebAssembly.Module | null = null;
let exports: ChimeraExports | null = null;
let loading: Promise<void> | null = null;
/** 第几次加载尝试：超时后重试时，旧尝试晚到的结果不许覆盖新尝试 */
let attempt = 0;

/** Compile and instantiate the engine (once). `source`: the wasm bytes or a URL (default: the bundled build). */
export function initChimera(source?: BufferSource | string): Promise<void> {
  if (loading) return loading;
  const mine = ++attempt;
  loading = (async () => {
    // 一道 20 秒总截止线管全程：等服务器回话、下载文件本体、组装、实例化，
    // 哪一步卡住都到点报错，界面给「再试一次」，绝不无限停在组装画面。
    const deadline = new Deadline(20000, "加载超时，网络可能不稳，点再试一次");
    try {
      let mod: WebAssembly.Module;
      if (source && typeof source !== "string") mod = await deadline.guard(WebAssembly.compile(source));
      else {
        const bytes = await deadline.fetchBytes(source ?? wasmUrl);
        mod = await deadline.guard(WebAssembly.compile(bytes));
      }
      if (WebAssembly.Module.imports(mod).length) throw new Error("engine: the wasm module must not have imports");
      const instance = await deadline.guard(WebAssembly.instantiate(mod, {}));
      if (mine !== attempt) return; // 已被重试取代，晚到结果作废
      exports = instance.exports as unknown as ChimeraExports;
      module = mod;
    } finally {
      deadline.done();
    }
  })();
  loading.catch(() => {
    if (mine === attempt) loading = null; // a failed load may be retried
  });
  return loading;
}

export function chimeraReady(): boolean {
  return exports !== null;
}

/** The compiled module, for the AudioWorklet's own instance. */
export function chimeraModule(): WebAssembly.Module {
  if (!module) throw new Error("engine not loaded (await initChimera())");
  return module;
}

function x(): ChimeraExports {
  if (!exports) throw new Error("engine not loaded (await initChimera())");
  return exports;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Call the engine's JSON interface (crates/chimera-wasm/src/api.rs); throws on an engine error. */
export function call<T>(fn: string, args: Record<string, unknown> = {}): T {
  const e = x();
  const bytes = enc.encode(JSON.stringify({ fn, ...args }));
  const p = e.chimera_alloc(bytes.length);
  new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes);
  const status = e.chimera_call(p, bytes.length);
  e.chimera_free(p, bytes.length);
  const out = dec.decode(new Uint8Array(e.memory.buffer, e.chimera_result_ptr(), e.chimera_result_len()));
  const v = JSON.parse(out);
  if (status !== 0) throw new Error(`engine ${fn}: ${v.error}`);
  return v as T;
}
