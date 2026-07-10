// HUD / 提示 / 敌血条 / 消息
export const ui = {
  hpFill: null, stFill: null, cdQ: null,
  enemyWrap: null, enemyFill: null, enemyName: null,
  tipEl: null, msgEl: null, flashEl: null,
  shownEnemy: null, enemyTimer: 0,
  msgTimer: null,

  _init() {
    if (this.hpFill) return;
    this.hpFill = document.getElementById('hp-fill');
    this.stFill = document.getElementById('stamina-fill');
    this.cds = {
      q: document.getElementById('cd-q'),
      r: document.getElementById('cd-r'),
      f: document.getElementById('cd-f'),
      c: document.getElementById('cd-c'),
    };
    this.slotC = document.getElementById('slot-c');
    this.enemyWrap = document.getElementById('enemy-wrap');
    this.enemyFill = document.getElementById('enemy-fill');
    this.enemyName = document.getElementById('enemy-name');
    this.tipEl = document.getElementById('interact-tip');
    this.msgEl = document.getElementById('msg');
    this.flashEl = document.getElementById('damage-flash');
  },

  update(G, rawDt) {
    this._init();
    const p = G.player;
    if (!p) return;
    this.hpFill.style.width = `${(p.hp / p.maxHp) * 100}%`;
    this.stFill.style.width = `${(p.stamina / p.maxStamina) * 100}%`;
    for (const k of ['q', 'r', 'f', 'c']) {
      const el = this.cds[k];
      const sk = p.skills[k];
      if (el && sk) el.style.transform = `scaleY(${sk.cd > 0 ? sk.cd / sk.max : 0})`;
    }
    // 怒吼强化中：C 槽发光
    if (this.slotC) {
      const buffed = G.time < p.buffUntil;
      this.slotC.style.boxShadow = buffed ? '0 0 14px rgba(80,230,200,.8)' : 'none';
      this.slotC.style.borderColor = buffed ? '#59e6c8' : '#33454e';
    }

    if (this.shownEnemy) {
      this.enemyTimer -= rawDt;
      this.enemyFill.style.width = `${(this.shownEnemy.hp / this.shownEnemy.maxHp) * 100}%`;
      if (this.enemyTimer <= 0 || this.shownEnemy.gone) {
        this.enemyWrap.classList.add('hidden');
        this.shownEnemy = null;
      }
    }
  },

  showEnemy(e) {
    this._init();
    this.shownEnemy = e;
    this.enemyTimer = 4;
    this.enemyName.textContent = e.name;
    this.enemyWrap.classList.remove('hidden');
  },
  hideEnemyLater(e) { this.enemyTimer = Math.min(this.enemyTimer, 2); },

  interactTip(text) {
    this._init();
    if (text) {
      this.tipEl.textContent = text;
      this.tipEl.classList.remove('hidden');
    } else {
      this.tipEl.classList.add('hidden');
    }
  },

  msg(text) {
    this._init();
    this.msgEl.textContent = text;
    this.msgEl.style.opacity = 1;
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => { this.msgEl.style.opacity = 0; }, 2200);
  },

  damageFlash() {
    this._init();
    this.flashEl.style.opacity = 1;
    setTimeout(() => { this.flashEl.style.opacity = 0; }, 140);
  },

  flashSkill() {
    this._init();
  },
};
