// 兩段式警報聲：小聲提醒是每秒一聲輕柔的「滴」，大聲警報是連續的高低音警報聲
// 瀏覽器規定要先有使用者點擊才能發聲，所以按「開啟鏡頭」時呼叫 unlock()。
export function createAlarmSound() {
  let ac = null, mode = "off", timer = null, muted = false;

  function tone(freq, start, dur, gain, type = "sine") {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.015);
    g.gain.setValueAtTime(gain, start + dur - 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(ac.destination);
    o.start(start); o.stop(start + dur + 0.02);
  }
  // 小聲：約大聲的十分之一音量
  const soft = () => tone(1000, ac.currentTime, 0.09, 0.05);
  // 大聲：高低兩音交替，每輪 1 秒
  const loud = () => {
    const t = ac.currentTime;
    tone(960, t, 0.48, 0.35, "square");
    tone(720, t + 0.5, 0.48, 0.35, "square");
  };

  function apply() {
    clearInterval(timer); timer = null;
    if (!ac || muted || mode === "off") return;
    const fn = mode === "loud" ? loud : soft;
    fn();
    timer = setInterval(fn, 1000);
  }

  return {
    unlock() {
      try { ac ??= new AudioContext(); ac.resume(); } catch { /* 不支援就沒有聲音 */ }
    },
    set(next) {
      if (next === mode) return;
      mode = next;
      apply();
      if (mode === "loud") navigator.vibrate?.([400, 200, 400, 200, 400]);
    },
    get mode() { return mode; },
    setMuted(m) { muted = m; apply(); },
  };
}
