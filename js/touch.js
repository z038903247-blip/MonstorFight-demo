// 手機觸控操作：左下虛擬搖桿（8 方向）＋右下 輕拳/重拳/輕腳/重腳/跳，上方 暫停/視角
// 做法：觸控 → 合成鍵盤事件（跟鍵盤完全同一條路），所以搓招（↓↘→＋拳）、雙擊跑、按「後」防禦都照常
// 只在觸控裝置、對戰畫面（主選單隱藏時）顯示
const TOUCH = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const held = new Map();                                  // code → 按住的來源數
function key(code, down) {
  const n = held.get(code) || 0;
  if (down) { held.set(code, n + 1); if (n === 0) dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true })); }
  else if (n > 0) { held.set(code, n - 1); if (n === 1) dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); }
}
function cap(el, id) { try { el.setPointerCapture(id); } catch (e) { /* 合成事件 / 已放開的指標 */ } }
function releaseAll() { for (const [code, n] of held) if (n > 0) { held.set(code, 1); key(code, false); } }

const css = `
#touch { position: fixed; inset: 0; z-index: 8; pointer-events: none; user-select: none; -webkit-user-select: none; touch-action: none; }
#touch .pad { position: absolute; left: max(18px, env(safe-area-inset-left)); bottom: max(18px, env(safe-area-inset-bottom)); width: 136px; height: 136px; border-radius: 50%;
  background: rgba(20,20,28,.35); border: 2px solid rgba(255,255,255,.28); pointer-events: auto; touch-action: none; }
#touch .knob { position: absolute; left: 50%; top: 50%; width: 58px; height: 58px; margin: -29px 0 0 -29px; border-radius: 50%; background: rgba(255,240,220,.55); border: 2px solid rgba(255,255,255,.7); }
#touch .btns { position: absolute; right: max(14px, env(safe-area-inset-right)); bottom: max(14px, env(safe-area-inset-bottom)); display: grid; grid-template-columns: repeat(3, 64px); grid-template-rows: 64px 64px; gap: 10px; pointer-events: none; }
#touch .b { pointer-events: auto; touch-action: none; border-radius: 50%; display: grid; place-items: center; font-weight: 800; font-size: 15px; color: #1a0e04;
  background: rgba(255,178,58,.78); border: 2px solid rgba(255,230,190,.9); box-shadow: 0 3px 0 rgba(120,40,8,.8); }
#touch .b.k { background: rgba(120,190,255,.78); border-color: rgba(220,240,255,.9); box-shadow: 0 3px 0 rgba(20,60,120,.8); }
#touch .b.j { grid-row: 1 / span 2; grid-column: 3; align-self: center; height: 72px; width: 64px; background: rgba(240,240,240,.7); border-color: #fff; box-shadow: 0 3px 0 rgba(60,60,60,.8); }
#touch .b.on { transform: translateY(3px); box-shadow: none; filter: brightness(1.25); }
#touch .top { position: absolute; top: max(8px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); display: flex; gap: 8px; margin-top: 64px; }
#touch .s { pointer-events: auto; touch-action: none; padding: 6px 12px; border-radius: 8px; font-size: 13px; color: #eee; background: rgba(20,20,28,.6); border: 1px solid #888; }
#touch.hide { display: none; }
body.touchUI #fpsBox { bottom: calc(170px + env(safe-area-inset-bottom)); }
`;
function build() {
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const root = document.createElement('div'); root.id = 'touch'; root.className = 'hide';
  root.innerHTML = `<div class="pad"><div class="knob"></div></div>
    <div class="btns"><div class="b" data-k="KeyA">輕拳</div><div class="b" data-k="KeyS">重拳</div><div class="b j" data-k="Space">跳</div>
      <div class="b k" data-k="KeyD">輕腳</div><div class="b k" data-k="KeyF">重腳</div></div>
    <div class="top"><div class="s" data-k="Escape">⏸ 暫停</div><div class="s" data-k="KeyC">視角</div></div>`;
  document.body.appendChild(root); document.body.classList.add('touchUI');
  // 按鈕：每顆各自追蹤手指，可以同時按（A+D 翻滾、S+F 吹飛）
  for (const el of root.querySelectorAll('[data-k]')) {
    let id = null;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (id !== null) return; id = e.pointerId; cap(el, id); el.classList.add('on'); key(el.dataset.k, true); });
    const up = (e) => { if (e.pointerId !== id) return; id = null; el.classList.remove('on'); key(el.dataset.k, false); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  // 搖桿：8 方向（每格 45°），死區 30 %
  const pad = root.querySelector('.pad'), knob = root.querySelector('.knob'); let pid = null, dirs = new Set();
  const setDirs = (nd) => { for (const c of dirs) if (!nd.has(c)) key(c, false); for (const c of nd) if (!dirs.has(c)) key(c, true); dirs = nd; };
  const move = (e) => {
    const r = pad.getBoundingClientRect(), R = r.width / 2;
    let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R); const d = Math.hypot(dx, dy);
    const k = d > R ? R / d : 1; knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    const nd = new Set();
    if (d > R * 0.3) {
      const c = dx / d, s = dy / d, T = 0.383;               // sin 22.5°
      if (c > T) nd.add('ArrowRight'); if (c < -T) nd.add('ArrowLeft');
      if (s > T) nd.add('ArrowDown'); if (s < -T) nd.add('ArrowUp');
    }
    setDirs(nd);
  };
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); if (pid !== null) return; pid = e.pointerId; cap(pad, pid); move(e); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId === pid) move(e); });
  const end = (e) => { if (e.pointerId !== pid) return; pid = null; knob.style.transform = ''; setDirs(new Set()); };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  // 對戰中才顯示（主選單隱藏 = 對戰 / 暫停 / 結算）
  const menu = document.getElementById('menu');
  const sync = () => { const show = menu.classList.contains('hide'); root.classList.toggle('hide', !show); if (!show) { releaseAll(); setDirs(new Set()); } };
  new MutationObserver(sync).observe(menu, { attributes: true, attributeFilter: ['class'] }); sync();
  addEventListener('blur', () => { releaseAll(); dirs = new Set(); });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
}
if (TOUCH || new URLSearchParams(location.search).has('touch')) build();
