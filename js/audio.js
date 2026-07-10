// 音频引擎：程序合成 BGM（羽调五声 · 拨弦/鼓/钟）+ 洞窟混响音效链
// 无任何外部音频文件
let ctx = null, master = null, sfxBus = null, wetBus = null, bgmBus = null;

export function initAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();

  // 主链：压缩器收拢动态，混响营造洞窟空间感
  master = ctx.createDynamicsCompressor();
  master.threshold.value = -18;
  master.knee.value = 24;
  master.ratio.value = 4;
  master.attack.value = 0.004;
  master.release.value = 0.24;
  const out = ctx.createGain();
  out.gain.value = 0.85;
  master.connect(out).connect(ctx.destination);

  // 洞窟混响（程序生成脉冲响应）
  const conv = ctx.createConvolver();
  conv.buffer = makeImpulse(2.8, 2.6);
  const wetGain = ctx.createGain();
  wetGain.gain.value = 0.42;
  conv.connect(wetGain).connect(master);
  wetBus = conv;

  sfxBus = ctx.createGain();
  sfxBus.gain.value = 0.9;
  sfxBus.connect(master);
  sfxBus.connect(wetBus);

  bgmBus = ctx.createGain();
  bgmBus.gain.value = 0.55;
  bgmBus.connect(master);
  bgmBus.connect(wetBus);
}

function makeImpulse(dur, decay) {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * dur);
  const buf = ctx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (1 - 0.3 * Math.sin(i / rate * 3));
    }
  }
  return buf;
}

function noiseBuffer(dur = 1) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function env(g, t0, a, peak, d, end = 0.0001) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + a);
  g.gain.exponentialRampToValueAtTime(end, t0 + a + d);
}

function playNoise({ dur = 0.3, type = 'bandpass', freq = 800, q = 1, peak = 0.4, attack = 0.005, sweep = null, hp = null, dest = null, when = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(dur + 0.05);
  let node = src;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, sweep), t0 + dur);
  node = node.connect(f);
  if (hp) {
    const h = ctx.createBiquadFilter();
    h.type = 'highpass'; h.frequency.value = hp;
    node = node.connect(h);
  }
  const g = ctx.createGain();
  env(g, t0, attack, peak, dur);
  node.connect(g).connect(dest || sfxBus);
  src.start(t0); src.stop(t0 + dur + 0.1);
}

function playTone({ freq = 200, dur = 0.2, type = 'sine', peak = 0.3, attack = 0.005, slide = null, dest = null, when = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const o = ctx.createOscillator();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t0 + dur);
  const g = ctx.createGain();
  env(g, t0, attack, peak, dur);
  o.connect(g).connect(dest || sfxBus);
  o.start(t0); o.stop(t0 + dur + 0.15);
}

// ---------- 拨弦（Karplus–Strong，古琴/筝质感） ----------
const pluckCache = new Map();
function pluckBuffer(freq) {
  const key = Math.round(freq);
  if (pluckCache.has(key)) return pluckCache.get(key);
  const rate = ctx.sampleRate;
  const dur = 2.2;
  const len = Math.floor(rate * dur);
  const buf = ctx.createBuffer(1, len, rate);
  const d = buf.getChannelData(0);
  const period = Math.max(2, Math.round(rate / freq));
  const ring = new Float32Array(period);
  for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
  let idx = 0;
  const damp = 0.996;
  for (let i = 0; i < len; i++) {
    const cur = ring[idx];
    const nxt = ring[(idx + 1) % period];
    const v = damp * 0.5 * (cur + nxt);
    ring[idx] = v;
    d[i] = cur * Math.pow(1 - i / len, 0.35);
    idx = (idx + 1) % period;
  }
  pluckCache.set(key, buf);
  return buf;
}
function pluck(freq, when = 0, vol = 0.5, bend = 0) {
  const t0 = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = pluckBuffer(freq);
  if (bend) {
    src.playbackRate.setValueAtTime(1, t0);
    src.playbackRate.linearRampToValueAtTime(1 + bend, t0 + 0.5); // 揉弦/滑音
  }
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t0);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 3600;
  src.connect(lp).connect(g).connect(bgmBus);
  src.start(t0);
}

// 大鼓 / 编钟
function drum(when = 0, vol = 0.5, low = 52) {
  playTone({ freq: low * 2.1, slide: low * 0.7, dur: 0.5, type: 'sine', peak: vol, attack: 0.003, dest: bgmBus, when });
  playNoise({ dur: 0.12, freq: 240, q: 0.7, peak: vol * 0.4, attack: 0.002, dest: bgmBus, when });
}
function bell(freq, when = 0, vol = 0.16) {
  // 双音编钟：基频 + 非谐泛音
  for (const [m, v, dr] of [[1, 1, 3.2], [2.76, 0.42, 2.2], [5.4, 0.18, 1.3]]) {
    playTone({ freq: freq * m, dur: dr, type: 'sine', peak: vol * v, attack: 0.004, dest: bgmBus, when });
  }
}

// ---------- BGM 作曲器：羽调五声，幽暗缓慢 ----------
// A 羽调式：A C D E G（以 A2 为宫外羽音）
const SCALE = [110.0, 130.81, 146.83, 164.81, 196.0]; // A2 C3 D3 E3 G3
const bgm = {
  running: false, timer: null, beat: 0, nextPhrase: 4,
  start() {
    if (this.running || !ctx) return;
    this.running = true;

    // 低音持续声（丹田般的暗涌）
    const droneG = ctx.createGain();
    droneG.gain.value = 0.0;
    droneG.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 6);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 160; lp.Q.value = 0.5;
    for (const [f, dt] of [[55, 0], [55.35, 0.5], [82.4, 0.2]]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = dt;
      const og = ctx.createGain(); og.gain.value = 0.33;
      o.connect(og).connect(lp);
      o.start();
    }
    lp.connect(droneG).connect(bgmBus);
    // 缓慢呼吸起伏
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.05;
    lfo.connect(lfoG).connect(droneG.gain);
    lfo.start();

    // 节拍调度（1 拍 = 1.05s，缓慢）
    const BEAT = 1.05;
    this.timer = setInterval(() => {
      if (!this.running) return;
      const b = this.beat++;
      // 鼓：每 8 拍一记闷鼓，偶发双击
      if (b % 8 === 0) drum(0, 0.4);
      if (b % 16 === 9) drum(0, 0.22);
      // 乐句：间隔 4~9 拍起一句 3-6 音拨弦
      if (b >= this.nextPhrase) {
        this.nextPhrase = b + 4 + Math.floor(Math.random() * 6);
        let deg = Math.floor(Math.random() * SCALE.length);
        const notes = 3 + Math.floor(Math.random() * 4);
        let t = 0;
        for (let i = 0; i < notes; i++) {
          const oct = Math.random() < 0.25 ? 2 : 1;
          const f = SCALE[deg] * oct;
          const bendAmt = Math.random() < 0.3 ? -0.03 - Math.random() * 0.03 : 0;
          pluck(f, t, 0.34 + Math.random() * 0.2, bendAmt);
          if (Math.random() < 0.3) pluck(f * 0.5, t + 0.02, 0.12); // 低八度衬
          t += (Math.random() < 0.4 ? 0.5 : 1) * BEAT * (0.9 + Math.random() * 0.3);
          deg = Math.max(0, Math.min(SCALE.length - 1, deg + (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.25 ? 2 : 1)));
        }
      }
      // 编钟：稀疏点缀
      if (b % 32 === 20) bell(SCALE[2] * 4, 0, 0.11);
    }, BEAT * 1000);
  },
  stop() { this.running = false; clearInterval(this.timer); },
};

// ---------- 人声（共振峰合成：喝声/闷哼/惨叫，无采样） ----------
// type: attacker 亮而短促；victim 沉而闭塞；raspy 加气声
function voice({ pitch = 130, drop = 0.55, dur = 0.22, vol = 0.3, formants = [[620, 8, 1], [1100, 9, 0.55], [2400, 10, 0.18]], rasp = 0.25, attack = 0.012, when = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const jitter = 0.9 + Math.random() * 0.22;
  const f0 = pitch * jitter;

  // 声源：锯齿（声带）+ 噪声（气息）
  const src = ctx.createOscillator();
  src.type = 'sawtooth';
  src.frequency.setValueAtTime(f0, t0);
  src.frequency.exponentialRampToValueAtTime(Math.max(40, f0 * drop), t0 + dur);
  const srcG = ctx.createGain();
  srcG.gain.value = 1 - rasp * 0.5;

  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(dur + 0.1);
  const noiseG = ctx.createGain();
  noiseG.gain.value = rasp * 0.5;

  const mix = ctx.createGain();
  src.connect(srcG).connect(mix);
  noise.connect(noiseG).connect(mix);

  // 共振峰组
  const out = ctx.createGain();
  env(out, t0, attack, vol, dur);
  for (const [freq, q, g] of formants) {
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(freq * (0.94 + Math.random() * 0.12), t0);
    // 元音滑动（哈→呃）：共振峰下滑
    f.frequency.exponentialRampToValueAtTime(freq * 0.72, t0 + dur);
    f.Q.value = q;
    const fg = ctx.createGain();
    fg.gain.value = g;
    mix.connect(f).connect(fg).connect(out);
  }
  out.connect(sfxBus);
  src.start(t0); src.stop(t0 + dur + 0.1);
  noise.start(t0); noise.stop(t0 + dur + 0.1);
}

export const sfx = {
  // 喝声：出招者发力吼
  shout(kind) {
    if (kind === 'light') {
      voice({ pitch: 165, drop: 0.6, dur: 0.15, vol: 0.16, rasp: 0.18 });                    // 哈!
    } else if (kind === 'heavy') {
      voice({ pitch: 115, drop: 0.5, dur: 0.3, vol: 0.26, rasp: 0.22, attack: 0.02 });       // 喝——!
    } else if (kind === 'skill') {
      voice({ pitch: 150, drop: 0.75, dur: 0.14, vol: 0.2, rasp: 0.2 });                     // 喝!
      voice({ pitch: 118, drop: 0.45, dur: 0.34, vol: 0.28, rasp: 0.25, when: 0.13 });       // 啊——!
    } else if (kind === 'enemy') {
      voice({ pitch: 185, drop: 0.55, dur: 0.2, vol: 0.15, rasp: 0.5, formants: [[540, 7, 1], [980, 8, 0.5], [2600, 9, 0.22]] }); // 嗬!
    }
  },
  // 受伤闷哼
  hurtPlayer() {
    voice({ pitch: 105, drop: 0.48, dur: 0.24, vol: 0.3, rasp: 0.3, formants: [[500, 7, 1], [900, 8, 0.4], [2200, 10, 0.12]] }); // 呃!
  },
  hurtEnemy() {
    voice({ pitch: 190 + Math.random() * 40, drop: 0.5, dur: 0.18, vol: 0.2, rasp: 0.55, formants: [[560, 6, 1], [1150, 7, 0.5], [2800, 8, 0.25]] }); // 嗬啊!
  },
  cryEnemy() {
    voice({ pitch: 215, drop: 0.3, dur: 0.75, vol: 0.24, rasp: 0.6, attack: 0.03, formants: [[520, 6, 1], [1050, 7, 0.55], [2600, 8, 0.2]] }); // 惨叫
  },
  cryPlayer() {
    voice({ pitch: 120, drop: 0.32, dur: 0.9, vol: 0.32, rasp: 0.35, attack: 0.04 });
  },

  whoosh(heavy) {
    // 破风：宽带噪声快速下扫 + 低频“势”
    playNoise({ dur: heavy ? 0.3 : 0.18, freq: heavy ? 1400 : 2200, sweep: heavy ? 260 : 500, q: 0.9, peak: heavy ? 0.3 : 0.2, attack: 0.012, hp: 180 });
    playTone({ freq: heavy ? 150 : 210, slide: heavy ? 70 : 120, dur: heavy ? 0.22 : 0.13, type: 'triangle', peak: heavy ? 0.16 : 0.09, attack: 0.01 });
  },
  hitFlesh(heavy) {
    // 打击：低频拳肉感 + 中频裂响 + 金铁余音
    playTone({ freq: heavy ? 95 : 125, slide: 48, dur: 0.18, type: 'sine', peak: heavy ? 0.55 : 0.42, attack: 0.002 });
    playNoise({ dur: 0.07, freq: 900, q: 1.1, peak: heavy ? 0.4 : 0.3, attack: 0.001, hp: 300 });
    if (heavy) playTone({ freq: 2400, dur: 0.3, type: 'sine', peak: 0.05, attack: 0.001, slide: 1800 });
  },
  stepStone() {
    playNoise({ dur: 0.05, freq: 700 + Math.random() * 400, q: 1.4, peak: 0.035, attack: 0.004, hp: 250 });
  },
  stepWater() {
    playNoise({ dur: 0.13, freq: 1600 + Math.random() * 900, q: 0.8, peak: 0.08, attack: 0.008, sweep: 800, hp: 400 });
  },
  splashIn() { playNoise({ dur: 0.35, freq: 1100, q: 0.8, peak: 0.2, attack: 0.015, sweep: 380, hp: 200 }); },
  dodge() {
    playNoise({ dur: 0.2, freq: 1800, sweep: 600, q: 1.1, peak: 0.11, attack: 0.02, hp: 500 });
  },
  shatter(wood) {
    if (wood) {
      playNoise({ dur: 0.22, freq: 700, q: 1.2, peak: 0.4, attack: 0.002, sweep: 260 });
      playTone({ freq: 150, dur: 0.14, type: 'triangle', peak: 0.18, slide: 80 });
    } else {
      // 陶瓷：三段高频碎裂
      for (let i = 0; i < 3; i++) {
        playNoise({ dur: 0.08 + i * 0.05, freq: 3200 - i * 700, q: 2.2, peak: 0.3 - i * 0.07, attack: 0.001, hp: 900, when: i * 0.035 });
      }
      playTone({ freq: 620, dur: 0.1, type: 'square', peak: 0.05, slide: 300 });
    }
  },
  ignite() {
    playNoise({ dur: 0.55, freq: 500, sweep: 2200, q: 0.9, peak: 0.26, attack: 0.05, hp: 150 });
    playTone({ freq: 110, dur: 0.45, type: 'sine', peak: 0.16, slide: 55 });
  },
  alert() { playTone({ freq: 196, dur: 0.3, type: 'triangle', peak: 0.07, slide: 147 }); },
  playerHurt() {
    playTone({ freq: 130, dur: 0.22, type: 'triangle', peak: 0.22, slide: 65 });
    playNoise({ dur: 0.1, freq: 500, peak: 0.15, attack: 0.002 });
    this.hurtPlayer();
  },
  playerDie() {
    playTone({ freq: 180, dur: 1.6, type: 'triangle', peak: 0.28, slide: 38 });
    drum(0.1, 0.5, 40);
    bell(SCALE[0] * 2, 0.5, 0.14);
    this.cryPlayer();
  },
  enemyDie() {
    playTone({ freq: 300, dur: 0.8, type: 'triangle', peak: 0.14, slide: 55 });
    playNoise({ dur: 0.7, freq: 1400, sweep: 220, q: 1.4, peak: 0.14, attack: 0.03, hp: 300 });
    this.cryEnemy();
  },

  // —— 技能音 ——
  skillCharge() { playNoise({ dur: 0.45, freq: 400, sweep: 2400, q: 3, peak: 0.14, attack: 0.14, hp: 200 }); },
  skillBlast() {
    playNoise({ dur: 0.6, freq: 2000, sweep: 180, q: 0.8, peak: 0.42, attack: 0.004, hp: 120 });
    playTone({ freq: 68, dur: 0.55, type: 'sine', peak: 0.5, slide: 34 });
    drum(0.02, 0.4, 46);
  },
  spinWhoosh(i) {
    playNoise({ dur: 0.22, freq: 1600 + i * 300, sweep: 420, q: 1.1, peak: 0.22, attack: 0.01, hp: 250 });
  },
  leap() {
    playNoise({ dur: 0.3, freq: 800, sweep: 2600, q: 1, peak: 0.14, attack: 0.03, hp: 300 });
  },
  slam() {
    drum(0, 0.6, 40);
    playNoise({ dur: 0.5, freq: 900, sweep: 110, q: 0.7, peak: 0.5, attack: 0.002 });
    playTone({ freq: 55, dur: 0.7, type: 'sine', peak: 0.5, slide: 28 });
    for (let i = 0; i < 4; i++) playNoise({ dur: 0.1, freq: 2400, q: 3, peak: 0.1, attack: 0.001, hp: 1200, when: 0.05 + i * 0.05 });
  },
  roar() {
    // 妖吼：低频吼声 + 失谐泛音 + 钟
    playTone({ freq: 82, dur: 1.1, type: 'sawtooth', peak: 0.3, slide: 58, attack: 0.05 });
    playTone({ freq: 123, dur: 0.9, type: 'square', peak: 0.1, slide: 82, attack: 0.06 });
    playNoise({ dur: 0.9, freq: 300, q: 0.6, peak: 0.22, attack: 0.08, sweep: 120 });
    bell(SCALE[0] * 4, 0.15, 0.13);
  },
  buffTick() { bell(SCALE[3] * 4, 0, 0.05); },
};

// 环境音：洞窟风鸣 + 水声 + 滴水 + BGM
export const amb = {
  started: false,
  start() {
    if (!ctx || this.started) return;
    this.started = true;

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer(4);
    windSrc.loop = true;
    const windF = ctx.createBiquadFilter();
    windF.type = 'lowpass'; windF.frequency.value = 200; windF.Q.value = 0.5;
    const windG = ctx.createGain();
    windG.gain.value = 0.05;
    windSrc.connect(windF).connect(windG).connect(sfxBus);
    windSrc.start();
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.025;
    lfo.connect(lfoG).connect(windG.gain);
    lfo.start();

    const wSrc = ctx.createBufferSource();
    wSrc.buffer = noiseBuffer(4);
    wSrc.loop = true;
    const wF = ctx.createBiquadFilter();
    wF.type = 'bandpass'; wF.frequency.value = 2400; wF.Q.value = 0.5;
    const wG = ctx.createGain();
    wG.gain.value = 0.012;
    wSrc.connect(wF).connect(wG).connect(sfxBus);
    wSrc.start();

    const drip = () => {
      if (!ctx) return;
      playTone({ freq: 1400 + Math.random() * 1200, dur: 0.07, type: 'sine', peak: 0.03, slide: 600 });
      setTimeout(drip, 2500 + Math.random() * 6000);
    };
    setTimeout(drip, 3000);

    bgm.start();
  },
};
