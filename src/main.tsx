import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const spaceQueryClient = new QueryClient();
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initChimera } from "./wasm/chimera";
import "./theme.css";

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
