/**
 * 一道总截止线：下载本体、组装、实例化全程共用同一个计时，
 * 到点就报错给重试按钮，绝不无限停在「正在组装」。
 * fetch 能真取消（signal），组装/解压取消不了，就用竞速先把错误抛给界面，
 * 后台那份就算晚到也不许覆盖重试的新结果（调用方用 attempt 序号挡）。
 */
export class Deadline {
  readonly signal: AbortSignal;
  private readonly ctl = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;
  private rejectRace: ((e: Error) => void) | null = null;
  private readonly racePromise: Promise<never>;

  constructor(
    ms: number,
    private readonly message: string,
  ) {
    this.signal = this.ctl.signal;
    this.racePromise = new Promise<never>((_, reject) => {
      this.rejectRace = reject;
    });
    // 没人竞速时超时也不能变成未处理拒绝
    this.racePromise.catch(() => {});
    this.timer = setTimeout(() => {
      this.ctl.abort();
      this.rejectRace?.(new Error(this.message));
    }, ms);
  }

  get expired(): boolean {
    return this.ctl.signal.aborted;
  }

  /** 把一步不可取消的操作（读本体、组装、解压）纳入截止线 */
  async guard<T>(step: Promise<T>): Promise<T> {
    try {
      return await Promise.race([step, this.racePromise]);
    } catch (e) {
      if (this.expired) throw new Error(this.message);
      throw e;
    }
  }

  /** fetch 专用：取消信号 + 本体读取都算在截止线内 */
  async fetchBytes(url: string): Promise<Uint8Array> {
    let res: Response;
    try {
      res = await fetch(url, { signal: this.signal });
    } catch (e) {
      if (this.expired) throw new Error(this.message);
      throw e;
    }
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    // 本体下载单独竞速：服务器回了头、文件却迟迟下不完，同样到点报错
    return new Uint8Array(await this.guard(res.arrayBuffer()));
  }

  done(): void {
    clearTimeout(this.timer);
  }
}
