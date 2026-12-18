# 声带模拟器

CHIMERA vocal synthesizer Chinese localization — unofficial Chinese mobile port with Mandarin singing and vocal tract simulation.

**在线演示（手机版）：https://driftbeyond.github.io/shengdai-simulator/** （点开就能玩，不用下载安装）

**在线演示（电脑桌面版）：https://driftbeyond.github.io/shengdai-simulator/desktop/** （原版桌面大界面纯翻译中文，含 3D/双人/频谱/MIDI）

关键词：chimera · vocal-synth · chinese · mandarin · 汉化 · 中文版 · 声带模拟器

![图标](icon.png)

**CHIMERA 非官方中文版：手机版 + 电脑桌面版。** 手机版源码在本仓库根目录，安卓 APK 在 Releases；电脑桌面版源码在 [`desktop/`](desktop/) 文件夹，是原版桌面界面纯翻译（布局功能不动，只换中文），在线链接见上。 物理模拟肺、声带、舌头和气道发声——不是录音，不是 AI 合成，是真的一条模拟声道在振动。纯中文界面，手机触摸优先，完全本地运行，不联网、不收集数据。

## 更新公告（2026-12-18）

先致谢原作者 **Jameson Hodge**：CHIMERA 的物理声道引擎、剖面人头和 3D 人头都是原作者的作品，本项目只是非官方中文手机移植。3D 人头不是我们新做的功能，是把原作者已有的 3D 人头搬到手机版唱歌 / 玩声带 / 说话 / 嘴打鼓四页，并做了手机适配：各页 3D 开关独立、放大后可在大屏内开关 3D、动物园不加 3D。

本次同步还包括：3D 降像素比与静止降帧减卡顿发热、引擎加载 20 秒总超时重试、切页人头共用实例、歌词与音符对齐检查、删谱可恢复、选歌分自带 / 后加且点删除才出现删除标记。公开仓库只保留传统民歌、儿歌与原版自带歌曲。

## 五个玩法

- **唱歌**：输入中文歌词选曲调，KTV 提词器逐字高亮，嘴边飘出霓虹字；可切换原作者的 3D 人头（拖动转头、双指缩放）或剖面图。内置《小星星》《送别》《两只老虎》《茉莉花》《找朋友》《小燕子》《虫儿飞》《粉刷匠》等中文歌，也保留原版外国歌（语言跟歌走）。
- **玩声带**：直接拖剖面头里的舌头、喉头，元音垫 a o e i u ü，可全屏大拖。
- **说话**：打字念中文，带四声和变调；声母韵母格逐个校准；写英文自动按英文念。
- **嘴打鼓**：打击垫 + 节拍格子，原作者七种预置节奏，拟声字跟节拍飘。
- **动物园**：鸣禽、海豹、鳄鱼、大象，换一套发声器官叫。

特色：原作者 3D 人头手机适配（四页独立开关、可放大）、男声/女声/童声三嗓音、嘴边霓虹飘字（字跟声音走）、一屏固定布局不上下滚、设置本地存档。

## 界面截图

电脑桌面版（纯翻译原版大界面）：

![电脑桌面版](docs/screenshots/%E6%A1%8C%E9%9D%A2%E6%88%AA%E5%9B%BE.png)

手机版（唱歌 / 说话 / 嘴打鼓 / 动物园）：

![手机版唱歌](docs/screenshots/%E5%94%B1%E6%AD%8C_1797372714966edit.jpg)
![手机版说话](docs/screenshots/%E8%AF%B4%E8%AF%9D_1797372702048edit.jpg)
![手机版嘴打鼓](docs/screenshots/%E5%98%B4%E6%89%93%E9%BC%93_1797372691166edit.jpg)
![手机版动物园](docs/screenshots/%E5%8A%A8%E7%89%A9%E5%9B%AD_1797373047450edit.jpg)

## 本地运行

需要 Node.js 18+（推荐 20+）。

```bash
npm install
npm run dev
```

浏览器打开终端给出的地址即可（手机版）。桌面版开发：`npm run dev:desktop`。构建静态版（手机版在 `dist/` 根、桌面版在 `dist/desktop/`）：

```bash
npm run build
```

产物在 `dist/`，用任意静态服务器通过 http 访问（AudioWorklet 要求安全上下文，localhost 可以；不要直接双击 `dist/index.html` 以 file:// 打开）。

## 署名与来源

- 核心引擎基于 **CHIMERA**，作者 **Jameson Hodge**，原项目：https://github.com/jamesondh/chimera-vocal-synth ，MIT License。本项目为非官方中文移植，与原作者无隶属关系。
- 中文界面、手机布局、桌面版纯翻译、中文歌曲、声母韵母校准：**漂泊非人事**（GitHub: DriftBeyond）。
- 数据来源：普通话拼音数据 mozillazg/pinyin-data；英文发音词典 CMU Pronouncing Dictionary。各自许可证随源码保留（见 [CMUDICT-LICENSE.txt](CMUDICT-LICENSE.txt) 与 [MANDARIN-PINYIN-LICENSE.txt](MANDARIN-PINYIN-LICENSE.txt)）。
- 内置中文歌曲多为传统民歌与儿歌；《虫儿飞》为现代儿歌（1998 年电影《风云雄霸天下》插曲），词曲版权归原作者，本项目仅作非商业演示收录。
- 引擎说明：`src/assets/chimera.wasm` 是上游 CHIMERA 的 Rust 引擎编译产物，本仓库不含 Rust 源码。引擎源码与重建方法见上游仓库 https://github.com/jamesondh/chimera-vocal-synth （需要 Rust wasm 目标，构建后替换该文件即可）。

## 许可证

MIT License。保留原作者 Jameson Hodge 版权声明，中文移植部分版权归漂泊非人事。详见 [LICENSE](LICENSE)。
