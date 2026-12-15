/**
 * 界面中文对照表：引擎目录（catalog）里的英文名在这里翻成中文，id 不变。
 * 曲调、节拍、动物、参数、叫声都走这张表，界面和画布共用。
 */

export const TUNE_ZH: Record<string, string> = {
  dreamy: "梦幻",
  joyful: "明快",
  somber: "低沉",
  playful: "活泼",
  gentle: "温柔",
  twinkle: "小星星",
  tigers: "两只老虎",
  molihua: "茉莉花",
  "zhao-pengyou": "找朋友",
  xiaoyanzi: "小燕子",
  chongerfei: "虫儿飞",
  fenshuajiang: "粉刷匠",
  "song:Ночной ветер": "夜风（俄语歌）",
  "song:Daisy Bell": "雏菊钟（英文歌）",
  "song:さくら さくら": "樱花樱花（日语歌）",
  "song:送别": "送别",
};

export const BEAT_SOUND_ZH: Record<string, { name: string; hint: string }> = {
  B: { name: "底鼓", hint: "喉头上推压气，嘴唇爆开" },
  t: { name: "踩镲", hint: "舌尖松开，短促嘶声" },
  tss: { name: "开镲", hint: "踩镲不收，长嘶" },
  Pf: { name: "军鼓", hint: "嘴唇爆开，下唇贴牙嘶" },
  K: { name: "边击", hint: "舌根借喉头压的气爆开" },
  "^K": { name: "吸气军鼓", hint: "猛吸一口气过舌根" },
  "!": { name: "舌头咂嘴", hint: "舌头封住小腔，抽空再弹开" },
  "P!": { name: "嘴唇啵声", hint: "封住嘴唇，下巴一落，啵地弹开" },
  kch: { name: "吊镲", hint: "舌根松开，长长的圆唇嘶声" },
  m: { name: "哼鸣低音", hint: "闭嘴从鼻子哼出低音" },
};

export const AIR_ZH: Record<string, string> = {
  pulmonic: "呼气",
  ejective: "喉头活塞",
  click: "舌头抽吸",
  ingressive: "吸气",
  voiced: "声带",
};

export const BEAT_PRESET_ZH: Record<string, string> = {
  "Boots and cats": "经典律动",
  "Four on the floor": "四踩底鼓",
  Breakbeat: "碎拍",
  "Rimshot shuffle": "边击摇摆",
  "Inward snare": "吸气军鼓",
  "Clicks and pops": "咂嘴啵声",
  "Hum bass": "哼鸣低音",
};

export const CREATURE_ZH: Record<string, { name: string; blurb: string; role: string }> = {
  songbird: {
    name: "鸣禽",
    blurb: "鸣管里两对独立的唇瓣，左右支气管各一对、各唱各的调；喉腔跟着音高走。",
    role: "闪烁的双音主旋律、琶音颤音、故障般的啾鸣",
  },
  seal: {
    name: "海豹",
    blurb: "喉头叫声音域极宽：颤音能滑降好几秒，脉冲越滑越慢。",
    role: "下坠滑音、激光哔声、酸性扫频主音",
  },
  alligator: {
    name: "鳄鱼",
    blurb: "混沌的极低喉头咆哮，穿过一条长长的闭嘴声道；整个身体都在辐射声音。",
    role: "失真次低音嗡鸣、噪声低音、重击",
  },
  elephant: {
    name: "大象",
    blurb: "巨大声带的次声隆隆声，经两米长的象鼻或嘴巴送出；象鼻口的阀门嗡鸣就是号声。",
    role: "次低音隆隆声、失真铜管主音",
  },
};

/** 动物参数名：键是 `动物:参数`，同名参数在不同动物身上意思不同。 */
export const PARAM_ZH: Record<string, string> = {
  "songbird:pitch": "音高（左声）",
  "songbird:interval": "右声间隔",
  "songbird:voices": "左声 ↔ 双声 ↔ 右声",
  "songbird:drive": "驱动（纯净 → 沙哑）",
  "songbird:tension": "唇瓣张力",
  "songbird:pressure": "气囊压力",
  "songbird:purity": "喉腔跟随音高",
  "songbird:oec": "喉腔大小",
  "songbird:gape": "鸟喙开度",
  "seal:pitch": "音高",
  "seal:pulseRate": "脉冲速率",
  "seal:pulse": "脉冲深度",
  "seal:duty": "脉冲占空",
  "seal:bright": "明亮度",
  "seal:rough": "粗糙度",
  "seal:pressure": "气息压力",
  "seal:mouth": "嘴巴开度",
  "alligator:pitch": "音高",
  "alligator:chaos": "混沌（倍周期 → 混沌）",
  "alligator:pressure": "气息压力",
  "alligator:mouth": "嘴巴开度",
  "alligator:nostrils": "鼻腔通道",
  "alligator:hiss": "嘶声（声门打开）",
  "elephant:mode": "隆隆声 ↔ 号声",
  "elephant:pitch": "隆隆声音高",
  "elephant:lipPitch": "号声阀门音高",
  "elephant:pressure": "气息压力",
  "elephant:trunk": "嘴巴 ↔ 象鼻",
  "elephant:chaos": "混沌",
};

export const CALL_ZH: Record<string, { name: string; hint: string }> = {
  "songbird:flute": { name: "长笛乐句", hint: "林鸫式双声乐句" },
  "songbird:trill": { name: "金丝雀颤音", hint: "每秒 16 个音上滑" },
  "songbird:chirps": { name: "啾鸣瀑布", hint: "下坠啾鸣越来越快" },
  "songbird:buzz": { name: "雀鸟嗡鸣", hint: "沙哑脉冲嗡鸣" },
  "seal:trill": { name: "下坠颤音", hint: "滑降好几秒，脉冲渐慢" },
  "seal:zap": { name: "激光哔声", hint: "短促下坠哔声" },
  "seal:whistle": { name: "回弯哨声", hint: "沉下去再回来" },
  "seal:chug": { name: "低吼突突", hint: "低沉脉冲咕哝" },
  "alligator:bellow": { name: "咆哮", hint: "两秒混沌怒吼" },
  "alligator:growl": { name: "低吼警告", hint: "短促粗糙警告" },
  "alligator:hiss": { name: "嘶声", hint: "张嘴纯湍流嘶声" },
  "alligator:dance": { name: "水上之舞", hint: "次声搏动震水面" },
  "elephant:rumble": { name: "隆隆声", hint: "三秒次声隆隆" },
  "elephant:trumpet": { name: "象号", hint: "铜管长鸣碎入混沌" },
  "elephant:squeak": { name: "尖鸣", hint: "绷紧高音嗡鸣" },
};

/** 动物拟声字：按钮上标的、嘴边飘的，都是它 */
export const CREATURE_ONO: Record<string, string> = {
  songbird: "啾",
  seal: "呜",
  alligator: "吼",
  elephant: "昂",
};

/** 每种叫法的拟声字：叫到哪种，嘴边飘哪个 */
export const CALL_ONO: Record<string, string> = {
  "songbird:flute": "啾",
  "songbird:trill": "啾",
  "songbird:chirps": "啾",
  "songbird:buzz": "嗡",
  "seal:trill": "呜",
  "seal:zap": "哔",
  "seal:whistle": "呜",
  "seal:chug": "咕",
  "alligator:bellow": "吼",
  "alligator:growl": "吼",
  "alligator:hiss": "嘶",
  "alligator:dance": "嗡",
  "elephant:rumble": "隆",
  "elephant:trumpet": "昂",
  "elephant:squeak": "吱",
};

export const creatureOno = (id: string) => CREATURE_ONO[id] ?? "啊";
export const callOno = (creature: string, call: string) => CALL_ONO[`${creature}:${call}`] ?? creatureOno(creature);

export const creatureName = (id: string, fallback: string) => CREATURE_ZH[id]?.name ?? fallback;
export const paramLabel = (creature: string, key: string, fallback: string) => PARAM_ZH[`${creature}:${key}`] ?? fallback;
export const callName = (creature: string, call: string, fallback: string) => CALL_ZH[`${creature}:${call}`]?.name ?? fallback;
