/**
 * 声带模拟器外壳：顶栏 + 声道剖面头 + 身体预设 + 模式面板 + 底部五页签。
 * 引擎与模式逻辑在 ui/ 与 panels.tsx；这里只管布局和状态显示。
 */
import { useEffect, useState, type ReactNode } from "react";
import { useStore, type HumanMode, type Mode } from "./ui/store";
import { AnatomyView, type InfoFn } from "./ui/components/AnatomyView";
import { AnatomyView3D } from "./ui/components/AnatomyView3D";
import { CreatureView } from "./ui/components/CreatureView";
import { PRESETS, presetOf } from "./ui/body";
import type { BodyName } from "./worklet/protocol";
import { mouthWords } from "./ui/mouthWords";
import { sungNow, tickSinging } from "./ui/singing";
import { spokenWordNow } from "./ui/speech";
import { beatSpeedScale, beatWordNow } from "./ui/beatWords";
import { BeatPanel, BeatQuickControls, BestiaryPanel, PlayPanel, PlayQuickControls, SingPanel, SingQuickControls, SpeakPanel, SpeakQuickControls, noteName } from "./panels";

const TABS: { mode: Mode; label: string; sub: string }[] = [
  { mode: "sing", label: "唱歌", sub: "输歌词" },
  { mode: "play", label: "玩声带", sub: "拖舌头" },
  { mode: "speak", label: "说话", sub: "打字念" },
  { mode: "beatbox", label: "嘴打鼓", sub: "编节拍" },
  { mode: "bestiary", label: "动物园", sub: "换嗓子" },
];

/** 有人头四页的中文名：放大/3D 开关的无障碍标签按页说清，只管本页 */
const HUMAN_MODE_ZH: Record<HumanMode, string> = {
  sing: "唱歌",
  play: "玩声带",
  speak: "说话",
  beatbox: "嘴打鼓",
};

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
        嗓音旁边的「3D」开关切原作者的 3D 人头：拖动转头、双指缩放，嘴巴照样跟着声音动；关掉就回剖面图。
        唱歌、玩声带、说话、嘴打鼓四页的 3D 各记各的，这页开不会串到那页；人头右上角放大后占大半屏，左上角也有 3D 开关，动物园没有。
        哪页滑杆调乱了，去那页调节区点「重置」，一键回默认，歌词、格子、文本都不动。3D 静止没声时会自动降帧省电，出声立刻跟上；切页放大还是同一颗头，不重播开场转头。
      </p>
    ),
  },
  {
    title: "唱歌玩法",
    body: (
      <p>
        点歌名选歌，中文歌、外国歌连歌词一起换；「曲调」只换旋律、套当前歌词。歌词像提词器逐字高亮，点哪个字从哪个字唱，
        唱时点红色「停」立刻停。改词点「编辑歌词」大窗改；一个字拖几个音，就在字后面加「 - 」。字会从嘴边一个个飘出来，钢琴档按块唱字、左右滑连弹。
        选歌窗里自带歌和后加的歌分开排，平时没有删除标记；点右上「删除」后加的歌旁边才出现垃圾桶，点「取消」标记消失，删错了在删除模式的「已删除」里恢复；自带歌锁定，删不了。原歌词字数和旋律音数对不上会直接报错停唱，不凑数唱错位。
      </p>
    ),
  },
  {
    title: "玩声带",
    body: (
      <p>
        剖面图上拖舌头、舌尖、下巴、嘴唇、软腭和喉头摆口型，再点「呼吸发声」听；3D 人头上拖动是转头，摆口型靠下面的元音垫和滑杆，
        想直接拖舌头就关掉「3D」回剖面图。元音垫上拖圆点，在 a、o、e、i、u、ü 之间变口型，
        摆好切到钢琴档，按块就是这个口型的音。右上角放大可全屏，剖面图双击舌尖它会自己找位置；耳语和复位姿势常驻底部。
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
        歌词、节拍、音量、嗓音、每页的 3D 开关、说话文本和语速、动物和动物参数都自动存档，刷新不丢，只存在你这台设备的浏览器里。
        录视频用手机自带录屏就行。
      </p>
    ),
  },
  {
    title: "署名与来源",
    body: (
      <>
        <p>版本：v1.1</p>
        <p>
          本软件核心引擎基于开源项目 CHIMERA，由 Jameson Hodge 开发，移植基于该项目 2026 年 12
          月主分支；3D 人头同样来自原项目（AnatomyView3D / anatomy3d / beams3d），按原版网格与驱动方式搬入，只做了中文与手机适配。
          该项目采用物理建模方式模拟人体声带与声道结构，通过气流驱动与腔体共鸣生成声音，不依赖录音采样与神经网络合成，可实现歌唱、语音、节奏口技及动物鸣叫等多种发声模式。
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

/**
 * 人头常驻共用一个实例：剖面图和原作者 3D 人头各挂一份、叠在一起，
 * 切页、放大、进动物园、开关 3D 都只换显隐和暂停绘制，不销毁重建，
 * 不再每次切页重播 1.6 秒开场转头、重建 WebGL。藏着的那份 paused，
 * 循环只空转等唤醒，不画不耗电。嘴边飘字和当前音按页换 props，实例不动。
 */
function FaceStage(props: { mode: Mode; threeD: boolean; paused: boolean }) {
  const { mode, threeD, paused } = props;
  const info = mode === "speak" || mode === "beatbox" ? () => [] : singInfo;
  const overlay = mode === "sing" ? singWords : mode === "speak" ? speechWords : mode === "beatbox" ? beatWords : undefined;
  return (
    <div className="face-stage" aria-hidden={paused || undefined}>
      <div className="face-layer" style={{ display: threeD ? "none" : undefined }}>
        <AnatomyView minimal info={info} overlay={overlay} paused={paused || threeD} />
      </div>
      <div className="face-layer" style={{ display: threeD ? undefined : "none" }}>
        <AnatomyView3D minimal info={info} overlay={overlay} paused={paused || !threeD} />
      </div>
    </div>
  );
}

export function App() {
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const volume = useStore((s) => s.volume);
  const setVolume = useStore((s) => s.setVolume);
  const body = useStore((s) => s.body);
  const setBody = useStore((s) => s.setBody);
  const setThreeD = useStore((s) => s.setThreeD);
  const bestiary = mode === "bestiary";
  const humanMode: HumanMode | null = mode === "bestiary" ? null : mode;
  // 3D 按页独立：只读当前页那份，唱歌页开 3D 不串到其他页
  const threeD = useStore((s) => (humanMode ? s.threeDByMode[humanMode] : false));
  // 原作者的 3D 人头（AnatomyView3D/anatomy3d/beams3d 原样搬入）与剖面图共用同一套
  // 发声姿势驱动，在 FaceStage 里常驻共用一个实例：切页/放大只换显隐，不重建
  const [menu, setMenu] = useState(false);
  /** 全屏大看：有人头的四页都能放大，人头占大半屏；动物园没有 */
  const [heroFull, setHeroFull] = useState(false);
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

  // 全屏大看属于有人头的四页，动物园没有：切到动物园或按 Esc 就收回去
  useEffect(() => {
    if (mode === "bestiary") setHeroFull(false);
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
    <div className="app-root">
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

        {/* 人头固定占上半屏，高度不随档位和出声状态变，绝不上下跳。
            放大时同一块 hero 撑满全屏（hero-full），人头实例原地不动、不重建；
            进动物园人头藏在动物后面暂停绘制，回来还是原来那颗头。 */}
        <div
          className={`hero${bestiary ? " hero-creature" : mode === "play" ? " hero-play" : mode === "sing" ? " hero-sing" : mode === "speak" ? " hero-speak" : " hero-beat"}${heroFull && humanMode ? " hero-full" : ""}`}
          {...(heroFull && humanMode ? { role: "dialog", "aria-modal": true, "aria-label": `全屏${HUMAN_MODE_ZH[humanMode]}人头` } : {})}
        >
          <FaceStage mode={mode} threeD={threeD} paused={bestiary} />
          {bestiary && (
            <div className="creature-wrap">
              <CreatureView />
            </div>
          )}
          {humanMode && !heroFull && (
            <button
              type="button"
              className="hero-expand-btn"
              aria-label={`放大${HUMAN_MODE_ZH[humanMode]}人头，占大半屏看`}
              onClick={() => setHeroFull(true)}
            >
              <ExpandIcon />
            </button>
          )}
          {humanMode && heroFull && (
            <>
              <p className="hero-hint">
                {threeD
                  ? mode === "play"
                    ? "拖动转头、双指缩放；左上角关 3D 才能拖舌头"
                    : "拖动转头、双指缩放，嘴巴跟着声音动；左上角可关 3D"
                  : mode === "play"
                    ? "拖舌头、舌尖、下巴、嘴唇、软腭和喉头；左上角可开 3D"
                    : "嘴巴跟着声音动，字从嘴边飘出来；左上角可开 3D"}
              </p>
              {/* 放大里边的 3D 开关：只管当前这一页，不串其他页 */}
              <button
                type="button"
                className={`hero-3d-btn${threeD ? " on" : ""}`}
                aria-pressed={threeD}
                aria-label={
                  threeD
                    ? `放大中：${HUMAN_MODE_ZH[humanMode]}页 3D 人头开着，点它切回剖面图，只影响本页`
                    : `放大中：${HUMAN_MODE_ZH[humanMode]}页 3D 人头关着，点它打开原作者 3D 人头，只影响本页`
                }
                onClick={() => setThreeD(humanMode, !threeD)}
              >
                3D
              </button>
              <button
                type="button"
                className="hero-expand-btn"
                aria-label={`缩小人头，回到${HUMAN_MODE_ZH[humanMode]}`}
                onClick={() => setHeroFull(false)}
              >
                <ExpandIcon shrink />
              </button>
            </>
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
            <span className="spacer" />
            {humanMode && (
              <button
                type="button"
                className={`chip three-d-toggle${threeD ? " on" : ""}`}
                aria-pressed={threeD}
                aria-label={
                  threeD
                    ? `${HUMAN_MODE_ZH[humanMode]}页 3D 人头开着，点它切回剖面图，只影响本页`
                    : `${HUMAN_MODE_ZH[humanMode]}页 3D 人头关着，点它打开原作者 3D 人头，只影响本页`
                }
                onClick={() => setThreeD(humanMode, !threeD)}
              >
                3D
              </button>
            )}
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

        {heroFull && humanMode && (
          <div className="play-full-bar play-full-bar-fixed pb-safe">
            {mode === "sing" ? (
              <SingQuickControls />
            ) : mode === "play" ? (
              <PlayQuickControls />
            ) : mode === "speak" ? (
              <SpeakQuickControls />
            ) : (
              <BeatQuickControls />
            )}
          </div>
        )}

        {menu && <MenuDrawer onClose={() => setMenu(false)} />}
      </div>
    </div>
  );
}
