/**
 * On-screen panel for chasing the tab-switch flicker. Plain DOM (no Svelte), appended to <body>, drawn with solid colors only (no
 * blur, no animation, no will-change) so it cannot cause or hide the thing it is looking at.
 *
 *  - frame meter: fps, the worst frame time of the last ~2 s, and how many frames were slower than 25 ms (a slow frame is where the
 *    compositor falls behind, which is when layers drop out).
 *  - replay: switch the tab from here, once or in a loop, so the same swipe can be watched again and again.
 *  - slow motion: the swipe runs at 1/2, 1/4, 1/10 speed so a glitch lasts long enough to see which element it is.
 *  - switches (lib/dbg.ts): turn one suspect off at a time and watch.
 *  - tally: press "FLICKER!" whenever you see it; the panel counts it against the swipes played with the current switches, per
 *    combination, so two setups can be compared with numbers.
 */
import { dbg, FLAGS, applyDbg, clearDbgDom, configKey, loadDbg, saveDbg, type DbgSaved } from './dbg';

export interface DebugHost {
  getTab(): number;
  setTab(i: number): void;
}

const SPEEDS: Array<[string, number]> = [['1x', 1], ['1/2', 0.5], ['1/4', 0.25], ['1/10', 0.1]];
const EVERY = [2, 3, 4, 6];
const ZOOMS: Array<[string, number | null]> = [['normal (2)', null], ['1.5', 1.5], ['1.2', 1.2], ['0.8', 0.8]];
const DIPS: Array<[string, number | null]> = [['normal', null], ['half', 0.3], ['off', 0]];
const GROUPS: Array<[string, 'code' | 'blur' | 'other']> = [
  ['Window code (menuSwipe)', 'code'],
  ['Backdrop blurs', 'blur'],
  ['Other compositor work', 'other']
];

const CSS = `
#cgdbg{all:initial;position:fixed;left:8px;bottom:8px;z-index:2147483647;width:330px;max-height:calc((100vh - 16px) / var(--z,1));overflow:auto;
  background:#14141a;border:1px solid #6b6b7a;border-radius:8px;color:#e8e8ee;font:12px/1.35 ui-monospace,Consolas,Menlo,monospace;
  box-sizing:border-box;padding:8px;pointer-events:auto;user-select:none;transform:scale(var(--z,1));transform-origin:0 100%}
#cgdbg *{box-sizing:border-box;font:inherit;color:inherit;margin:0;padding:0}
#cgdbg .hd{display:flex;align-items:center;gap:6px;margin-bottom:6px}
#cgdbg .hd b{flex:1;letter-spacing:.5px}
#cgdbg button{background:#2b2b36;border:1px solid #55556a;border-radius:5px;padding:3px 7px;cursor:pointer}
#cgdbg button:hover{background:#3a3a4a}
#cgdbg button.on{background:#2d6cdf;border-color:#6aa0ff;color:#fff}
#cgdbg button.big{background:#8a1f1f;border-color:#e06060;color:#fff;padding:7px 10px;font-weight:700;flex:1}
#cgdbg button.big:hover{background:#a82a2a}
#cgdbg .sec{margin:8px 0 3px;color:#9a9ab0;text-transform:uppercase;font-size:10px;letter-spacing:.8px}
#cgdbg .row{display:flex;gap:4px;align-items:center;flex-wrap:wrap}
#cgdbg .grid{display:grid;grid-template-columns:1fr 1fr;gap:2px 8px}
#cgdbg label{display:flex;gap:5px;align-items:center;cursor:pointer;padding:1px 0}
#cgdbg label.act{color:#ffd24a}
#cgdbg input{width:13px;height:13px;flex:none;cursor:pointer}
#cgdbg .meter{background:#0b0b0f;border-radius:5px;padding:4px 6px;margin-bottom:4px;white-space:pre}
#cgdbg .meter.bad{color:#ff8a8a}
#cgdbg .tal{margin-top:3px;max-height:110px;overflow:auto}
#cgdbg .tal div{display:flex;gap:6px;justify-content:space-between;padding:1px 0;border-bottom:1px solid #26262f}
#cgdbg .tal div.cur{color:#ffd24a}
#cgdbg .tal span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#cgdbg .tal span:last-child{flex:none}
#cgdbg.min{width:auto;padding:4px 6px}
`;

export function mountDebugPanel(host: DebugHost): () => void {
  const saved: DbgSaved = loadDbg();
  dbg.flags = new Set(saved.flags);
  dbg.speed = saved.speed;
  dbg.maxSize = saved.maxSize;
  dbg.dip = saved.dip;
  applyDbg();

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'cgdbg';
  document.body.appendChild(root);

  let size = saved.size;
  let collapsed = saved.collapsed;
  let meterOn = saved.meter;
  let loop = false;
  let every = 3;
  const tally = saved.tally;
  const order = saved.order.slice();
  let loopTimer = 0;
  let raf = 0;
  let destroyed = false;

  const persist = () =>
    saveDbg({ flags: [...dbg.flags], speed: dbg.speed, maxSize: dbg.maxSize, dip: dbg.dip, size, collapsed, meter: meterOn, tally, order });

  const entry = (key = configKey()) => {
    if (!tally[key]) tally[key] = { n: 0, seen: 0 };
    const i = order.indexOf(key);
    if (i !== 0) {
      if (i > 0) order.splice(i, 1);
      order.unshift(key);
      if (order.length > 40) delete tally[order.pop() as string];
    }
    return tally[key];
  };

  // ---- layer memory estimate (filled in by MenuSwipe.layout) ----
  const memText = () => {
    const mb = [...dbg.raster.values()].reduce((a, b) => a + b, 0);
    return `DPR ${window.devicePixelRatio}   item layers at swipe start ~${mb ? Math.round(mb) + ' MB' : '(play a swipe first)'}`;
  };

  // ---- frame meter ----
  const buf: number[] = [];
  let lastT = 0;
  let lastUi = 0;
  let slowTotal = 0;
  let meterEl: HTMLElement | null = null;
  const frame = (now: number) => {
    if (destroyed) return;
    if (lastT) {
      const d = now - lastT;
      buf.push(d);
      if (buf.length > 120) buf.shift();
      if (d > 25) slowTotal++;
    }
    lastT = now;
    if (meterEl && now - lastUi > 250 && buf.length) {
      lastUi = now;
      const recent = buf.slice(-30);
      const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
      const worst = Math.max(...buf);
      meterEl.textContent = `fps ${String(Math.round(1000 / avg)).padStart(3)}   worst ${worst.toFixed(0).padStart(3)} ms\nframes >25 ms since reset: ${slowTotal}\n${memText()}`;
      meterEl.classList.toggle('bad', worst > 25);
    }
    raf = requestAnimationFrame(frame);
  };
  const startMeter = () => {
    if (!raf && meterOn) {
      lastT = 0;
      raf = requestAnimationFrame(frame);
    }
  };
  const stopMeter = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  // ---- presets ----
  const preset = (id: string) => {
    dbg.flags = new Set();
    dbg.maxSize = null;
    dbg.dip = null;
    if (id === 'orig-small') dbg.maxSize = 0.8;
    if (id === 'hold-small') {
      dbg.flags.add('holdHint');
      dbg.maxSize = 0.8;
    }
    if (id === 'hold-tiny') {
      dbg.flags.add('holdHint');
      dbg.maxSize = 0.8;
      dbg.dip = 0;
    }
    applyDbg();
  };

  // ---- replay ----
  const goTab = (i: number) => {
    if (i === 0) {
      entry().n++;
      persist();
      renderTally();
    }
    host.setTab(i);
  };
  const setLoop = (on: boolean) => {
    loop = on;
    window.clearInterval(loopTimer);
    loopTimer = 0;
    if (on) {
      goTab(host.getTab() === 0 ? 2 : 0);
      loopTimer = window.setInterval(() => goTab(host.getTab() === 0 ? 2 : 0), every * 1000);
    }
    render();
  };

  // ---- ui ----
  let tallyEl: HTMLElement | null = null;
  const renderTally = () => {
    if (!tallyEl) return;
    const cur = configKey();
    const e = tally[cur];
    const head = root.querySelector('[data-cur]');
    if (head) head.textContent = `this setup: ${e ? `${e.seen} flicker / ${e.n} swipes` : '0 flicker / 0 swipes'}`;
    tallyEl.innerHTML = '';
    for (const k of order.slice(0, 12)) {
      const t = tally[k];
      if (!t) continue;
      const row = document.createElement('div');
      if (k === cur) row.className = 'cur';
      const a = document.createElement('span');
      a.textContent = k;
      a.title = k;
      const b = document.createElement('span');
      b.textContent = `${t.seen}/${t.n}`;
      row.append(a, b);
      tallyEl.appendChild(row);
    }
  };

  function render() {
    root.style.setProperty('--z', String(size)); // a scale, not `zoom`: the height limit above is divided by it, so the header never leaves the screen
    root.classList.toggle('min', collapsed);
    if (collapsed) {
      root.innerHTML = '<div class="hd" style="margin:0"><b>FLICKER DEBUG</b><button data-a="open">open</button></div>';
      meterEl = null;
      tallyEl = null;
      return;
    }
    const active = dbg.flags.size + (dbg.maxSize !== null ? 1 : 0) + (dbg.dip !== null ? 1 : 0);
    let h = `<div class="hd"><b>FLICKER DEBUG</b><button data-a="smaller">A-</button><button data-a="bigger">A+</button><button data-a="close">hide</button></div>`;
    h += `<div class="meter" data-meter>${meterOn ? 'measuring...\n' + memText() : 'meter off'}</div>`;
    h += `<div class="row"><button data-a="mreset">reset</button><button data-a="meter" class="${meterOn ? 'on' : ''}">meter ${meterOn ? 'on' : 'off'}</button></div>`;
    h += `<div class="sec">Replay the tab switch</div><div class="row">`;
    h += `<button data-a="tab2">to Settings</button><button data-a="tab1">to HUD Editor</button><button data-a="tab0">to ClickGUI</button></div>`;
    h += `<div class="row" style="margin-top:4px"><button data-a="loop" class="${loop ? 'on' : ''}">${loop ? 'stop loop' : 'loop ClickGUI/Settings'}</button>`;
    h += `<button data-a="every">every ${every}s</button></div>`;
    h += `<div class="sec">Slow motion (swipe speed)</div><div class="row">`;
    for (const [name, v] of SPEEDS) h += `<button data-speed="${v}" class="${dbg.speed === v ? 'on' : ''}">${name}</button>`;
    h += `</div>`;
    h += `<div class="sec">Swipe physics</div><div class="row"><span style="width:62px">zoom cap</span>`;
    for (const [name, v] of ZOOMS) h += `<button data-zoom="${v ?? ''}" class="${dbg.maxSize === v ? 'on' : ''}">${name}</button>`;
    h += `</div><div class="row" style="margin-top:3px"><span style="width:62px">dip</span>`;
    for (const [name, v] of DIPS) h += `<button data-dip="${v ?? ''}" class="${dbg.dip === v ? 'on' : ''}">${name}</button>`;
    h += `</div><div class="sec">Presets (one click, then replay)</div><div class="row">`;
    h += `<button data-p="orig-small">original + zoom 0.8</button><button data-p="hold-small">hold + zoom 0.8</button><button data-p="hold-tiny">hold + zoom 0.8 + no dip</button></div>`;
    for (const [title, g] of GROUPS) {
      h += `<div class="sec">${title}</div><div class="grid">`;
      for (const f of FLAGS.filter((x) => x.group === g)) {
        const on = dbg.flags.has(f.id);
        h += `<label class="${on ? 'act' : ''}"><input type="checkbox" data-flag="${f.id}" ${on ? 'checked' : ''}>${f.label}</label>`;
      }
      h += `</div>`;
    }
    h += `<div class="sec">Tally</div><div class="row"><button class="big" data-a="seen">FLICKER!</button><button data-a="unseen">-1</button><button data-a="treset">clear tally</button></div>`;
    h += `<div data-cur style="margin-top:4px"></div><div class="tal" data-tally></div>`;
    h += `<div class="row" style="margin-top:6px"><button data-a="clear">switch everything back to normal</button></div>`;
    h += `<div style="margin-top:4px;color:#9a9ab0">${active ? `${active} switch${active > 1 ? 'es' : ''} on` : 'no switches on: normal behaviour'}</div>`;
    root.innerHTML = h;
    meterEl = root.querySelector('[data-meter]');
    tallyEl = root.querySelector('[data-tally]');
    renderTally();
  }

  const onChange = (e: Event) => {
    const t = e.target as HTMLInputElement;
    const id = t?.getAttribute?.('data-flag');
    if (!id) return;
    if (t.checked) dbg.flags.add(id);
    else dbg.flags.delete(id);
    applyDbg();
    persist();
    render();
  };

  const onClick = (e: MouseEvent) => {
    const t = (e.target as HTMLElement)?.closest?.('button') as HTMLElement | null;
    if (!t) return;
    const sp = t.getAttribute('data-speed');
    if (sp) {
      dbg.speed = Number(sp);
      persist();
      render();
      return;
    }
    const zm = t.getAttribute('data-zoom');
    if (zm !== null) {
      dbg.maxSize = zm === '' ? null : Number(zm);
      persist();
      render();
      return;
    }
    const dp = t.getAttribute('data-dip');
    if (dp !== null) {
      dbg.dip = dp === '' ? null : Number(dp);
      persist();
      render();
      return;
    }
    const pr = t.getAttribute('data-p');
    if (pr) {
      preset(pr);
      persist();
      render();
      return;
    }
    switch (t.getAttribute('data-a')) {
      case 'smaller': size = Math.max(0.6, +(size - 0.25).toFixed(2)); break;
      case 'bigger': size = Math.min(4, +(size + 0.25).toFixed(2)); break;
      case 'close': collapsed = true; break;
      case 'open': collapsed = false; break;
      case 'mreset': slowTotal = 0; buf.length = 0; break;
      case 'meter':
        meterOn = !meterOn;
        if (meterOn) startMeter();
        else stopMeter();
        break;
      case 'tab0': goTab(0); break;
      case 'tab1': goTab(1); break;
      case 'tab2': goTab(2); break;
      case 'loop': setLoop(!loop); return;
      case 'every':
        every = EVERY[(EVERY.indexOf(every) + 1) % EVERY.length];
        if (loop) setLoop(true);
        break;
      case 'seen': entry().seen++; break;
      case 'unseen': { const en = entry(); en.seen = Math.max(0, en.seen - 1); break; }
      case 'treset': for (const k of Object.keys(tally)) delete tally[k]; order.length = 0; break;
      case 'clear':
        dbg.flags.clear();
        dbg.speed = 1;
        dbg.maxSize = null;
        dbg.dip = null;
        applyDbg();
        break;
      default: return;
    }
    persist();
    render();
  };

  root.addEventListener('change', onChange);
  root.addEventListener('click', onClick);
  render();
  startMeter();

  return () => {
    destroyed = true;
    stopMeter();
    window.clearInterval(loopTimer);
    root.removeEventListener('change', onChange);
    root.removeEventListener('click', onClick);
    root.remove();
    style.remove();
    clearDbgDom();
    dbg.flags = new Set();
    dbg.speed = 1;
    dbg.maxSize = null;
    dbg.dip = null;
  };
}
