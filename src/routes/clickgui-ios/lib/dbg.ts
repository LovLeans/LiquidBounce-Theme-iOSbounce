/**
 * Debug switches for chasing the tab-switch flicker (the panel is lib/debugPanel.ts, mounted from ClickGuiRoute.svelte).
 * Everything here is INERT until a switch is turned on in the panel: with no flag set, nothing in the GUI behaves differently.
 *
 * Two kinds of switch:
 *  - code switches (`holdHint`, `noHint`, `keepKids`, `noScale`) are read by lib/menuSwipe.ts while it animates;
 *  - CSS switches set an attribute on <html> (`data-cgdbg="blurTab noMask ..."`) and one injected <style> turns the matching
 *    effect off (`!important`, so it beats the components' own styles and the inline styles of the swipe).
 *
 * To remove the panel completely set DEBUG_FX to false (ClickGuiRoute.svelte then never mounts it).
 */
export const DEBUG_FX = false;

export const dbg: {
  flags: Set<string>;
  /** playhead speed multiplier (slow motion) */
  speed: number;
  /** overrides of the swipe physics (null = the configured value): the zoom cap in screen heights (`maxSize`) and the dip below 1x */
  maxSize: number | null;
  dip: number | null;
  /** per MenuSwipe: estimated size of the item layers at the start of a swipe, in MB (filled in by layout()) */
  raster: Map<object, number>;
} = { flags: new Set(), speed: 1, maxSize: null, dip: null, raster: new Map() };

export interface FlagDef {
  id: string;
  group: 'code' | 'blur' | 'other';
  label: string;
  /** CSS switches only: selectors (appended after `html[data-cgdbg~="id"] `) and the declarations to force */
  sel?: string[];
  decl?: string;
}

const ALL = ['*', '*::before', '*::after'];
const NO_BLUR = '-webkit-backdrop-filter:none!important;backdrop-filter:none!important';

export const FLAGS: FlagDef[] = [
  // ---- code (lib/menuSwipe.ts) ----
  { id: 'holdHint', group: 'code', label: 'Hold will-change (no toggle)' },
  { id: 'noHint', group: 'code', label: 'No will-change on windows' },
  { id: 'keepKids', group: 'code', label: "Keep children's hints" },
  { id: 'noScale', group: 'code', label: 'No zoom (fade only)' },
  // ---- backdrop blurs ----
  { id: 'blurWin', group: 'blur', label: 'Window glass blur', sel: ['.panel::after'], decl: NO_BLUR },
  { id: 'blurEdge', group: 'blur', label: 'Edge blur strips', sel: ['.pb i'], decl: NO_BLUR },
  { id: 'blurSet', group: 'blur', label: 'Settings glass blur', sel: ['.win::after'], decl: NO_BLUR },
  { id: 'blurTab', group: 'blur', label: 'Tab bar blur', sel: ['i.cg-glass'], decl: NO_BLUR },
  { id: 'blurSearch', group: 'blur', label: 'Search bar blur', sel: ['.search.cg-glass'], decl: NO_BLUR },
  { id: 'blurAll', group: 'blur', label: 'ALL blurs', sel: ALL, decl: NO_BLUR },
  // ---- everything else that makes the compositor work ----
  { id: 'noMask', group: 'other', label: 'No masks', sel: ALL, decl: '-webkit-mask-image:none!important;mask-image:none!important' },
  { id: 'noShadow', group: 'other', label: 'No shadows', sel: ALL, decl: 'box-shadow:none!important' },
  { id: 'noFilter', group: 'other', label: 'No filters', sel: ALL, decl: 'filter:none!important' },
  { id: 'noClip', group: 'other', label: 'No pill clip-path', sel: ['.tl', '.fg'], decl: 'clip-path:none!important' },
  { id: 'noListWC', group: 'other', label: 'No list will-change', sel: ['.list'], decl: 'will-change:auto!important' },
  { id: 'noWC', group: 'other', label: 'No will-change at all', sel: ALL, decl: 'will-change:auto!important' },
  { id: 'noAnim', group: 'other', label: 'No CSS anim / transition', sel: ALL, decl: 'animation:none!important;transition:none!important' },
  { id: 'hideSet', group: 'other', label: 'Hide Settings window', sel: ['.win'], decl: 'visibility:hidden!important' }
];

export interface DbgSaved {
  flags: string[];
  speed: number;
  maxSize: number | null;
  dip: number | null;
  size: number;
  collapsed: boolean;
  meter: boolean;
  /** per configuration: swipes played, times the user pressed "flicker" */
  tally: Record<string, { n: number; seen: number }>;
  order: string[];
}

const KEY = 'clickgui.dbgfx';
const STYLE_ID = 'cgdbg-style';

export function loadDbg(): DbgSaved {
  const d: DbgSaved = { flags: [], speed: 1, maxSize: null, dip: null, size: 1, collapsed: false, meter: true, tally: {}, order: [] };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s === 'object') {
      if (Array.isArray(s.flags)) d.flags = s.flags.filter((id: unknown) => FLAGS.some((f) => f.id === id));
      if (typeof s.speed === 'number' && s.speed > 0 && s.speed <= 2) d.speed = s.speed;
      if (typeof s.maxSize === 'number' && s.maxSize > 0 && s.maxSize <= 4) d.maxSize = s.maxSize;
      if (typeof s.dip === 'number' && s.dip >= 0 && s.dip <= 1) d.dip = s.dip;
      if (typeof s.size === 'number' && s.size >= 0.6 && s.size <= 4) d.size = s.size;
      if (typeof s.collapsed === 'boolean') d.collapsed = s.collapsed;
      if (typeof s.meter === 'boolean') d.meter = s.meter;
      if (s.tally && typeof s.tally === 'object') d.tally = s.tally;
      if (Array.isArray(s.order)) d.order = s.order.filter((k: unknown) => typeof k === 'string');
    }
  } catch {
    /* no storage: the panel just starts from defaults */
  }
  return d;
}

export function saveDbg(s: DbgSaved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

function buildCss(): string {
  let css = '';
  for (const f of FLAGS) {
    if (!f.sel || !f.decl) continue;
    css += f.sel.map((s) => `html[data-cgdbg~="${f.id}"] ${s}`).join(',') + `{${f.decl}}\n`;
  }
  return css;
}

/** push dbg.flags into the page: the <html> attribute plus the (once created) style element */
export function applyDbg(): void {
  const root = document.documentElement;
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = buildCss();
    document.head.appendChild(st);
  }
  if (dbg.flags.size) root.setAttribute('data-cgdbg', [...dbg.flags].join(' '));
  else root.removeAttribute('data-cgdbg');
}

export function clearDbgDom(): void {
  document.documentElement.removeAttribute('data-cgdbg');
  document.getElementById(STYLE_ID)?.remove();
}

/** a key for the current combination of switches (the tally of the panel is kept per key) */
export function configKey(): string {
  const parts = [...dbg.flags].sort();
  if (dbg.maxSize !== null) parts.push(`zoom<=${dbg.maxSize}`);
  if (dbg.dip !== null) parts.push(`dip ${dbg.dip}`);
  const f = parts.join(' + ') || 'baseline';
  return dbg.speed !== 1 ? `${f} @${dbg.speed}x` : f;
}
