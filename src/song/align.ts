/**
 * 歌词音节数 ↔ 旋律音符数对齐断言。
 * 一首歌的原歌词必须一个字（音节，含拖长「 - 」）对一个音符，严格相等。
 * 差一个都不能悄悄循环/截断接着唱——那样每个字落到错的音高上，
 * 整首调就错位了（以前踩过）。对不上直接报错说明，停唱等修谱。
 * 自己改的词套曲调唱是另一条路（fit.ts 按句适配），不走这道断言。
 */
export function alignmentError(songName: string, syllableCount: number, noteCount: number): string | null {
  if (syllableCount === noteCount) return null;
  const diff = syllableCount - noteCount;
  const detail = diff > 0 ? `歌词多了 ${diff} 个字` : `歌词少了 ${-diff} 个字`;
  return `《${songName}》歌词和旋律对不上：歌词 ${syllableCount} 个字、旋律 ${noteCount} 个音，${detail}。先停唱，免得整首唱错位；这首谱需要修。`;
}

export function assertAligned(songName: string, syllableCount: number, noteCount: number): void {
  const error = alignmentError(songName, syllableCount, noteCount);
  if (error) throw new Error(error);
}
