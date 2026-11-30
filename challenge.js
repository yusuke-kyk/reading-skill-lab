export const TIMEOUT_KEY = 'reading-skill-lab:timeouts:v1';
export const QUESTION_MS = 60_000;

// カウンターを減らさず期限との差分を使い、バックグラウンドでの遅延にも対応する。
export class QuestionTimer {
  constructor({
    now = () => Date.now(),
    schedule = (callback, delay) => globalThis.setInterval(callback, delay),
    cancel = handle => globalThis.clearInterval(handle),
    onTick, onExpire
  }) {
    this.now = now; this.cancel = cancel; this.onTick = onTick; this.onExpire = onExpire;
    this.deadline = now() + QUESTION_MS; this.closed = false;
    this.handle = schedule(() => this.refresh(), 100);
    this.refresh();
  }
  remaining() { return Math.max(0, this.deadline - this.now()); }
  refresh() {
    if (this.closed) return;
    const remaining = this.remaining();
    this.onTick(remaining);
    if (!this.closed && remaining === 0) this.onExpire();
  }
  // 解答と期限到達を同じ判定箇所で競合させ、先に確定した1回だけを受理する。
  claim() {
    if (this.closed) return null;
    const outcome = this.remaining() === 0 ? 'timeout' : 'answer';
    this.stop(); return outcome;
  }
  stop() {
    if (this.closed) return;
    this.closed = true;
    this.cancel(this.handle);
  }
}
const validTimeout = a => a && typeof a.questionKey === 'string' && typeof a.category === 'string' && typeof a.sessionId === 'string' && typeof a.timedOutAt === 'string' && !Number.isNaN(Date.parse(a.timedOutAt));
export class TimeoutRepository {
  constructor(provider = () => globalThis.localStorage) {
    this.provider = provider; this.storage = null; this.events = []; this.warning = '';
    try {
      this.storage = provider();
      const raw = this.storage.getItem(TIMEOUT_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || !parsed.every(validTimeout)) throw new Error('invalid');
        this.events = parsed;
      }
    } catch { this.storage = null; this.warning = '時間切れ記録を読み込めません。この画面では一時的に記録します。'; }
  }
  getEvents() { return this.events.map(a => ({...a})); }
  record(event) {
    if (!validTimeout(event)) throw new Error('時間切れ記録の形式が正しくありません。');
    if (this.events.some(a => a.questionKey === event.questionKey && a.sessionId === event.sessionId)) return false;
    this.events.push({...event});
    try {
      if (!this.storage) throw new Error('unavailable');
      this.storage.setItem(TIMEOUT_KEY, JSON.stringify(this.events));
    } catch { this.warning = '時間切れ記録を保存できません。再読み込みすると今回の記録が失われる可能性があります。'; }
    return true;
  }
  reset() {
    try {
      const storage = this.storage || this.provider();
      storage.removeItem(TIMEOUT_KEY); this.storage = storage; this.events = []; this.warning = ''; return true;
    } catch { this.warning = '時間切れ記録を削除できませんでした。記録は保持しています。保存設定を確認し、もう一度お試しください。'; return false; }
  }
}
