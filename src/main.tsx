import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const spaceQueryClient = new QueryClient();
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initChimera } from "./wasm/chimera";
import "./theme.css";

// 独立版（GitHub Pages / WebToApp 打的 APK）没有 Muse 宿主：OneScreen 按宿主
// 规矩从 100dvh 里减掉状态栏与导航栏安全区，宿主不在时底部就白留一条黑带
// （2026-12-16 APK 实机）。顶层窗口且宿主没注入 header/bottom 变量时打
// standalone 标记，theme.css 把外壳钉满全屏；空间里嵌在宿主中，不打标记。
const hostStyle = getComputedStyle(document.documentElement);
const inHost =
  window.self !== window.top ||
  hostStyle.getPropertyValue("--header-height").trim() !== "" ||
  hostStyle.getPropertyValue("--bottom-padding").trim() !== "";
if (!inHost) document.documentElement.classList.add("standalone");

// 引擎（WASM）必须先加载：界面模块在导入时就读引擎目录，所以 App 动态导入。
const rootEl = document.querySelector<HTMLElement>("#root");
if (!rootEl) {
  throw new Error("missing generated space root element");
}
const root = createRoot(rootEl);

function BootScreen(props: { error?: string; onRetry?: () => void }) {
  return (
    <div className="boot">
      <div className="boot-card">
        <p className="boot-title">声带模拟器</p>
        {props.error ? (
          <>
            <p className="boot-text">声音引擎没加载出来：{props.error}</p>
            <button type="button" className="primary-btn" onClick={props.onRetry}>
              再试一次
            </button>
          </>
        ) : (
          <p className="boot-text">正在组装肺、声带和舌头…</p>
        )}
      </div>
    </div>
  );
}

async function boot() {
  root.render(<BootScreen />);
  try {
    await initChimera();
    const { App } = await import("./App");
    root.render(
      <StrictMode>
        <QueryClientProvider client={spaceQueryClient}>
          <div className="app-root">
            <App />
          </div>
        </QueryClientProvider>
      </StrictMode>,
    );
  } catch (e) {
    root.render(<BootScreen error={e instanceof Error ? e.message : String(e)} onRetry={() => void boot()} />);
  }
}

void boot();
