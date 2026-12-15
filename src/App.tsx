/**
 * 声带模拟器外壳：顶栏 + 声道剖面头 + 身体预设 + 模式面板 + 底部五页签。
 * 引擎与模式逻辑在 ui/ 与 panels.tsx；这里只管布局和状态显示。
 */
import { useEffect, useState, type ReactNode } from "react";
import { useStore, type Mode } from "./ui/store";
import { AnatomyView, type InfoFn } from "./ui/components/AnatomyView";
import { CreatureView } from "./ui/components/CreatureView";
import { PRESETS, presetOf } from "./ui/body";
import type { BodyName } from "./worklet/protocol";
import { mouthWords } from "./ui/mouthWords";
import { sungNow, tickSinging } from "./ui/singing";
import { spokenWordNow } from "./ui/speech";
import { beatSpeedScale, beatWordNow } from "./ui/beatWords";
import { BeatPanel, BeatQuickControls, BestiaryPanel, PlayPanel, PlayQuickControls, SingPanel, SpeakPanel, noteName } from "./panels";

const TABS: { mode: Mode; label: string; sub: string }[] = [
  { mode: "sing", label: "唱歌", sub: "输歌词" },
  { mode: "play", label: "玩声带", sub: "拖舌头" },
  { mode: "speak", label: "说话", sub: "打字念" },
  { mode: "beatbox", label: "嘴打鼓", sub: "编节拍" },
  { mode: "bestiary", label: "动物园", sub: "换嗓子" },
];

const singWords = mouthWords(sungNow);
const speechWords = mouthWords(spokenWordNow);
/** 嘴打鼓飘拟声字（咚/哒/呲），飘速跟节拍走，快打快飘不叠字 */
const beatWords = mouthWords(beatWordNow, 1, { speed: beatSpeedScale });

/** 唱歌/玩声带时剖面图上只留当前音一行，不堆 F1/F2/F3 和厘米数（读数在玩声带「调节」档） */
const singInfo: InfoFn = (_m, _f, tele) =>
  tele && tele.t.voicing > 0.3 ? [`当前音 ${noteName(tele.t.f0)} · ${tele.t.f0.toFixed(0)} Hz`] : [];

function StatusLine() {
  const started = useStore((s) => s.started);
  const starting = useStore((s) => s.starting);
  const startError = useStore((s) => s.startError);
  const light = useStore((s) => s.lightAudio);
  const overloaded = useStore((s) => s.overloaded);
  if (startError) return <span className="status"><span className="err">出声失败：{startError}，再点一次发声按钮重试</span></span>;
  if (starting) return <span className="status">正在启动…</span>;
  // 没启动时什么都不写：没有单独的开始按钮，点唱、说、呼吸发声或琴块就直接出声
  if (!started) return null;
  // 不显示负载百分比：瞬时值跳来跳去，还和轻量模式对不上，看着像 bug
  return (
    <span className="status">
      出声中
      {light && <span className="warn"> · 轻量模式</span>}
      {overloaded && <span className="err"> · 设备吃力，声音可能卡</span>}
    </span>
  );
}

/** 三条杠菜单抽屉的条目：每条三五句说清，点开在抽屉内展开，不跳页、不打断播放 */
const MENU_ITEMS: { title: string; body: ReactNode }[] = [
  {
    title: "关于本软件",
    body: (
      <p>
        这里没有录音，也没有采样。每个声音都来自一具模拟的气道：肺送气、声带振动、咽腔和口腔塑形、嘴唇和鼻子放行。
        不用先点启动，点「唱」「说」「呼吸发声」或琴块，声音直接起来。你拖的舌头、下巴、软腭，都是这具标本的真零件。
        哪页滑杆调乱了，去那页调节区点「重置」，一键回默认，歌词、格子、文本都不动。
      </p>
    ),
  },
  {
    title: "唱歌玩法",
    body: (
      <p>
        点歌名选歌，中文歌、外国歌连歌词一起换；「曲调」只换旋律、套当前歌词。歌词像提词器逐字高亮，点哪个字从哪个字唱，
        唱时点红色「停」立刻停。改词点「编辑歌词」大窗改；一个字拖几个音，就在字后面加「 - 」。字会从嘴边一个个飘出来，钢琴档按块唱字、左右滑连弹。
      </p>
    ),
  },
  {
    title: "玩声带",
    body: (
      <p>
        拖舌头、舌尖、下巴、嘴唇、软腭和喉头摆口型，再点「呼吸发声」听。元音垫上拖圆点，在 a、o、e、i、u、ü 之间变口型，
        摆好切到钢琴档，按块就是这个口型的音。剖面图右上角放大可全屏大拖，双击舌尖它会自己找位置；耳语和复位姿势常驻底部。
        这里拖得再乱也只留本页，切去唱歌说话自动回校准姿势，回来乱姿势还在。
      </p>
    ),
  },
  {
    title: "说话",
    body: (
      <p>
        输入档点文本框大窗打字，点「说」就念，中文带四声，写什么文字它按什么语言念。示例句收在「示例」按钮里，
        文本框下面一行是带声调的拼音读音。韵母、声母格子点哪个念哪个，语速滑杆常驻底部。
      </p>
    ),
  },
  {
    title: "嘴打鼓",
    body: (
      <p>
        点打鼓垫试听并选中，再点八格两行的节拍格子编排，点亮哪格哪格响。点「预设」选原作者的七条节奏或空白，
        速度挨着格子边播边调。撤销一步步退，清空要点两次防误触；拟声字咚、哒、呲从嘴边飘出，打得快飘得快。
      </p>
    ),
  },
  {
    title: "动物园",
    body: (
      <p>
        点右上角动物名换鸣禽、海豹、鳄鱼、大象，换完自动播它的第一个叫声。叫法格子点一下叫一声、长按连叫、
        正在叫的再点一下停。钢琴档能定音高，调节档拖滑杆捏声音；持续送气和停叫常驻底部，拟声字从嘴边飘出来。
      </p>
    ),
  },
  {
    title: "存档说明",
    body: (
      <p>
        歌词、节拍、音量、嗓音、说话文本和语速、动物和动物参数都自动存档，刷新不丢，只存在你这台设备的浏览器里。
        录视频用手机自带录屏就行。
      </p>
    ),
  },
  {
    title: "署名与来源",
    body: (
      <>
        <p>版本：v1.0 测试版</p>
        <p>
          本软件核心引擎基于开源项目 CHIMERA，由 Jameson Hodge 开发，移植基于该项目 2026 年 12
          月主分支。该项目采用物理建模方式模拟人体声带与声道结构，通过气流驱动与腔体共鸣生成声音，不依赖录音采样与神经网络合成，可实现歌唱、语音、节奏口技及动物鸣叫等多种发声模式。
        </p>
        <p>
          原项目地址：
          <a href="https://github.com/jamesondh/chimera-vocal-synth" target="_blank" rel="noreferrer">
            github.com/jamesondh/chimera-vocal-synth
          </a>
          <br />
          授权协议：MIT License
        </p>
        <p>
          本软件为非官方中文移植版本，与原作者无隶属关系。中文界面、移动端布局适配、中文歌曲集成及声母韵母发音校准，由漂泊非人事完成。
        </p>
        <p>
          数据来源：中文拼音数据基于 mozillazg/pinyin-data，英文发音词典基于 CMU Pronouncing
          Dictionary，授权说明随源码一并保留。内置中文歌曲为传统民歌及儿歌。
        </p>
        <p>隐私说明：本软件纯本地运行，不联网，不收集、不上传任何用户数据。歌词与设置仅保存在本机。</p>
        <p>系统要求：Android 设备，现代浏览器。</p>
        <p>
          本项目地址：
          <a href="https://github.com/DriftBeyond/shengdai-simulator" target="_blank" rel="noreferrer">
            github.com/DriftBeyond/shengdai-simulator
          </a>
          <br />
          问题反馈：请通过本项目 GitHub 页面提交。
        </p>
        <p>谨向原作者致谢。</p>
      </>
    ),
  },
];

/** 右侧抽屉：顶栏三条杠点开，条目点开在抽屉内展开，关掉回原页，播放不中断 */
function MenuDrawer(props: { onClose: () => void }) {
  const { onClose } = props;
  const [open, setOpen] = useState<string | null>("关于本软件");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="drawer-backdrop" onClick={props.onClose}>
      <aside
        className="menu-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="菜单：关于与玩法"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-head">
          <div className="drawer-head-text">
            <h2>声带模拟器</h2>
            <p className="drawer-sign">中文版整理：漂泊非人事</p>
            <p className="drawer-sub">物理模拟气道发声 · 纯中文手机版</p>
          </div>
          <button type="button" className="drawer-close" aria-label="关闭菜单" onClick={props.onClose}>
            ×
          </button>
        </div>
        <nav className="menu-list" aria-label="关于与玩法条目">
          {MENU_ITEMS.map((item) => {
            const expanded = open === item.title;
            return (
              <div key={item.title} className="menu-item">
                <button
                  type="button"
                  className="menu-item-btn"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : item.title)}
                >
                  <span>{item.title}</span>
                  <span className={`menu-chevron${expanded ? " open" : ""}`} aria-hidden="true">
                    ▸
                  </span>
                </button>
                {expanded && <div className="menu-item-body">{item.body}</div>}
              </div>
            );
          })}
        </nav>
      </aside>
    </div>
  );
}

/** 三条杠图标：小圆按钮里的汉堡菜单符号 */
function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  );
}

/** 放大 / 缩小图标：斜着的双箭头，就是平时放大用的那个符号 */
function ExpandIcon(props: { shrink?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {props.shrink ? (
        <>
          <path d="M9 3v6H3" />
          <path d="M15 21v-6h6" />
          <path d="M3 9l6-6" />
          <path d="M21 15l-6 6" />
        </>
      ) : (
        <>
          <path d="M15 3h6v6" />
          <path d="M9 21H3v-6" />
          <path d="M21 3l-7 7" />
          <path d="M3 21l7-7" />
        </>
      )}
    </svg>
  );
}

export function App() {
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const volume = useStore((s) => s.volume);
  const setVolume = useStore((s) => s.setVolume);
  const body = useStore((s) => s.body);
  const setBody = useStore((s) => s.setBody);
  const [menu, setMenu] = useState(false);
  /** 全屏大看：玩声带大拖舌头、嘴打鼓看嘴型，剖面头占满屏幕 */
  const [heroFull, setHeroFull] = useState(false);
  const bestiary = mode === "bestiary";
  const preset = presetOf(body);

  // 唱歌进度（当前字高亮）靠每帧推进
  useEffect(() => {
    if (mode !== "sing") return;
    let raf = 0;
    const loop = () => {
      tickSinging();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  // 全屏大看只属于玩声带和嘴打鼓：切走页签或按 Esc 就收回去
  useEffect(() => {
    if (mode !== "play" && mode !== "beatbox") setHeroFull(false);
  }, [mode]);
  useEffect(() => {
    if (!heroFull) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHeroFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [heroFull]);

  return (
    <div className="one-screen">
      <div className="shell" onContextMenu={(e) => e.preventDefault()}>
        <header className="topbar pt-safe">
          <StatusLine />
          <span className="spacer" />
          <label className="volume">
            音量
            <input type="range" aria-label="音量" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
          </label>
          <button
            type="button"
            className="menu-btn"
            aria-label="打开菜单，关于与玩法"
            aria-haspopup="dialog"
            aria-expanded={menu}
            onClick={() => setMenu(true)}
          >
            <MenuIcon />
          </button>
        </header>

        {/* 人头固定占上半屏，高度不随档位和出声状态变，绝不上下跳 */}
        <div className={`hero${bestiary ? " hero-creature" : mode === "play" ? " hero-play" : mode === "sing" ? " hero-sing" : mode === "speak" ? " hero-speak" : " hero-beat"}`}>
          {bestiary ? (
            <div className="creature-wrap">
              <CreatureView />
            </div>
          ) : heroFull ? null : mode === "sing" ? (
            <AnatomyView minimal info={singInfo} overlay={singWords} />
          ) : mode === "speak" ? (
            <AnatomyView minimal info={() => []} overlay={speechWords} />
          ) : mode === "beatbox" ? (
            <AnatomyView minimal info={() => []} overlay={beatWords} />
          ) : (
            <AnatomyView minimal info={singInfo} />
          )}
          {(mode === "play" || mode === "beatbox") && !heroFull && (
            <button
              type="button"
              className="hero-expand-btn"
              aria-label={mode === "play" ? "放大剖面图，全屏拖舌头" : "放大剖面图，全屏看嘴型打鼓"}
              onClick={() => setHeroFull(true)}
            >
              <ExpandIcon />
            </button>
          )}
        </div>

        {!bestiary && (
          <div className="body-row">
            <span className="lab">嗓音</span>
            <div className="seg" role="group" aria-label="选嗓音">
              {(Object.keys(PRESETS) as BodyName[]).map((name) => (
                <button key={name} type="button" className={preset === name ? "on" : ""} aria-pressed={preset === name} onClick={() => setBody(PRESETS[name])}>
                  {name === "male" ? "男声" : name === "female" ? "女声" : "童声"}
                </button>
              ))}
            </div>
            {preset === null && <span className="hint-text">混合嗓音</span>}
          </div>
        )}

        {mode === "sing" ? (
          <SingPanel />
        ) : mode === "play" ? (
          <PlayPanel />
        ) : mode === "speak" ? (
          <SpeakPanel />
        ) : mode === "beatbox" ? (
          <BeatPanel />
        ) : (
          <BestiaryPanel />
        )}

        <nav className="tabbar pb-safe" aria-label="模式">
          {TABS.map((t) => (
            <button key={t.mode} type="button" className={`tab${mode === t.mode ? " on" : ""}`} aria-pressed={mode === t.mode} onClick={() => setMode(t.mode)}>
              {t.label}
              <span className="tab-sub">{t.sub}</span>
            </button>
          ))}
        </nav>

        {heroFull && (mode === "play" || mode === "beatbox") && (
          <div className="play-full" role="dialog" aria-modal="true" aria-label={mode === "play" ? "全屏玩声带" : "全屏嘴打鼓"}>
            <div className="play-full-stage">
              {mode === "beatbox" ? <AnatomyView minimal info={() => []} overlay={beatWords} /> : <AnatomyView minimal info={() => []} />}
              <p className="hero-hint">{mode === "play" ? "拖舌头、舌尖、下巴、嘴唇、软腭和喉头" : "嘴巴跟着鼓点动，拟声字从嘴边飘出来"}</p>
              <button
                type="button"
                className="hero-expand-btn"
                aria-label={mode === "play" ? "缩小剖面图，回到玩声带" : "缩小剖面图，回到嘴打鼓"}
                onClick={() => setHeroFull(false)}
              >
                <ExpandIcon shrink />
              </button>
            </div>
            <div className="play-full-bar pb-safe">{mode === "play" ? <PlayQuickControls /> : <BeatQuickControls />}</div>
          </div>
        )}

        {menu && <MenuDrawer onClose={() => setMenu(false)} />}
      </div>
    </div>
  );
}
