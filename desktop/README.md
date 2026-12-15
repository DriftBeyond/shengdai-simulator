# 声带模拟器 · 桌面版

CHIMERA 原版桌面界面**纯翻译**中文版：布局、功能、引擎一律不动，只把英文 UI 标签换成中文。含原版 3D 人头、双人、频谱、MIDI 等手机版没有的功能。

- 在线玩：https://driftbeyond.github.io/shengdai-simulator/desktop/
- 手机版在仓库根目录，在线链接：https://driftbeyond.github.io/shengdai-simulator/ ，安卓 APK 在 Releases。

本地运行（在仓库根目录执行）：

```bash
npm install
npm run dev:desktop
```

构建：根目录 `npm run build` 一次产出手机版 `dist/` 与桌面版 `dist/desktop/`。

署名：核心引擎与原版界面基于 **CHIMERA**，作者 **Jameson Hodge**（https://github.com/jamesondh/chimera-vocal-synth），MIT License；中文翻译：**漂泊非人事**。本项目为非官方中文移植，与原作者无隶属关系。引擎与词库二进制复用仓库根目录 `src/assets/` 三个文件（chimera.wasm、cmudict.txt.gz、mandarin.txt.gz），许可证见根目录 LICENSE、CMUDICT-LICENSE.txt、MANDARIN-PINYIN-LICENSE.txt。
