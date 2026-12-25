import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import {
  prepareFontSource,
  buildWordPrintModel,
  exportGeometriesToBinarySTL,
  splitGraphemes
} from './wordGenerators.js?v=9';
import {
  ensureEmojisLoaded,
  isEmojiGrapheme,
  getEmojiFilenameSlug
} from './emojiResolver.js?v=9';
import { initEmojiPicker } from './emojiPicker.js?v=9';
import { initIntroModal } from './introModal.js?v=9';

const STORAGE_KEY_ACTIVE = 'printable_words_active_v1';
const STORAGE_KEY_HISTORY = 'printable_words_history_v1';
const MAX_HISTORY_STEPS = 100;

const BUILTIN_FONTS = {
  // Round & Playful
  lilita: {
    label: 'Lilita One',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/lilitaone/LilitaOne-Regular.ttf'
  },
  titan: {
    label: 'Titan One',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/titanone/TitanOne-Regular.ttf'
  },
  concert: {
    label: 'Concert One',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/concertone/ConcertOne-Regular.ttf'
  },
  boogaloo: {
    label: 'Boogaloo',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/boogaloo/Boogaloo-Regular.ttf'
  },
  luckiest: {
    label: 'Luckiest Guy',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/apache/luckiestguy/LuckiestGuy-Regular.ttf'
  },
  // Bold Sans & Geometric
  paytone: {
    label: 'Paytone One',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/paytoneone/PaytoneOne-Regular.ttf'
  },
  passion: {
    label: 'Passion One Black',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/passionone/PassionOne-Black.ttf'
  },
  righteous: {
    label: 'Righteous',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/righteous/Righteous-Regular.ttf'
  },
  helvetiker: {
    label: 'Helvetiker Bold',
    kind: 'three',
    url: 'https://cdn.jsdelivr.net/npm/three@0.164.1/examples/fonts/helvetiker_bold.typeface.json'
  },
  // Slab & Serif
  alfaslab: {
    label: 'Alfa Slab One',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/alfaslabone/AlfaSlabOne-Regular.ttf'
  },
  ultra: {
    label: 'Ultra',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/apache/ultra/Ultra-Regular.ttf'
  },
  calistoga: {
    label: 'Calistoga',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/calistoga/Calistoga-Regular.ttf'
  },
  shrikhand: {
    label: 'Shrikhand',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/shrikhand/Shrikhand-Regular.ttf'
  },
  // Script & Marker
  oleo: {
    label: 'Oleo Script Bold',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/oleoscript/OleoScript-Bold.ttf'
  },
  lobster: {
    label: 'Lobster',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/lobster/Lobster-Regular.ttf'
  },
  pacifico: {
    label: 'Pacifico',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/pacifico/Pacifico-Regular.ttf'
  },
  marker: {
    label: 'Permanent Marker',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/apache/permanentmarker/PermanentMarker-Regular.ttf'
  },
  // Block & Sci-Fi Display
  bungee: {
    label: 'Bungee',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/bungee/Bungee-Regular.ttf'
  },
  bangers: {
    label: 'Bangers',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/bangers/Bangers-Regular.ttf'
  },
  audiowide: {
    label: 'Audiowide',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/audiowide/Audiowide-Regular.ttf'
  },
  rubikmono: {
    label: 'Rubik Mono One',
    kind: 'opentype',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/rubikmonoone/RubikMonoOne-Regular.ttf'
  }
};

const PALETTES = {
  terracotta: {
    label: 'Terracotta Clay',
    monoBase: 0xc96448,
    monoTexture: 0xd57155,
    monoBorder: 0xe07e62,
    swapBase: 0x3b2c28,
    swapTexture: 0xd47254,
    swapBorder: 0xf7efe6
  },
  slate: {
    label: 'Cobalt & Ice',
    monoBase: 0x4b69c9,
    monoTexture: 0x5877db,
    monoBorder: 0x6988eb,
    swapBase: 0x1e2b4f,
    swapTexture: 0x5e7ce2,
    swapBorder: 0xeef4ff
  },
  sage: {
    label: 'Sage Mint',
    monoBase: 0x4d8769,
    monoTexture: 0x589676,
    monoBorder: 0x66a685,
    swapBase: 0x243d31,
    swapTexture: 0x5e9e7d,
    swapBorder: 0xf2f7f0
  },
  ivory: {
    label: 'Matte Ivory & Gold',
    monoBase: 0xe3ddd1,
    monoTexture: 0xebe5da,
    monoBorder: 0xf4efe6,
    swapBase: 0xe9e3d8,
    swapTexture: 0xc8b89e,
    swapBorder: 0xd49b38
  },
  obsidian: {
    label: 'Obsidian & Gold',
    monoBase: 0x2a313f,
    monoTexture: 0x323a4a,
    monoBorder: 0x3b4457,
    swapBase: 0x1f2430,
    swapTexture: 0x495670,
    swapBorder: 0xf0b429
  }
};

function createDefaultConfig() {
  return {
    letterHeightMm: 38,
    strokeExpandMm: 0.0,
    arrangement: 'auto', // 'auto' | 'bounce' | 'arc' | 'stacked' | 'single_line'
    letterOverlapMm: 1.3,
    dotOverlapMm: 1.2,
    effectAmount: 5.0,
    rowOverlapMm: 1.4,
    rowAlign: 'center',
    borderOverlapMode: 'left_over_right', // 'left_over_right' | 'right_over_left' | 'both'
    hangingLoop: 'none',
    borderWidthMm: 1.25,
    baseHeightMm: 2.4,
    borderRaiseMm: 1.4,
    pattern: 'stripes', // 'stripes' | 'honeycomb' | 'chevron' | 'concentric' | 'diamonds' | 'dots' | 'grid' | 'none'
    textureRaiseMm: 0.55,
    patternPitchMm: 3.0,
    patternAngleDeg: 35,
    textCase: 'asis',
    emojiStyle: 'detailed' // 'detailed' | 'silhouette'
  };
}

const state = {
  text: 'print',
  activeFontKey: 'lilita',
  fontCategory: 'all',
  customFontSource: null,
  customFontName: null,
  viewMode: 'studio', // 'studio' | 'top' | 'layers'
  palette: 'terracotta',
  showBuildPlate: true,
  wireframe: false,
  rightCollapsedDesktop: false,
  mobileOpenDrawer: null,
  cfg: createDefaultConfig(),
  lastModel: null
};

const fontCache = new Map();
const threeFontLoader = new FontLoader();

let scene, camera, renderer, orbit;
let wordGroup, plateGroup;
let rebuildTimer = null;
let introModalController = null;

// 100-step persisted Undo/Redo history state
const historyState = {
  entries: [],
  index: -1,
  debounceTimer: null,
  pendingDirty: false,
  suppressRecord: false
};

/* ============================================================================
 * Persistence (localStorage), Shareable URL Codec, & 100-Step Undo/Redo
 * ============================================================================ */

const VALID_ENUMS = {
  arrangement: ['auto', 'bounce', 'arc', 'stacked', 'single_line'],
  rowAlign: ['center', 'left', 'right', 'stagger'],
  borderOverlapMode: ['left_over_right', 'right_over_left', 'both'],
  hangingLoop: ['none', 'left_tab', 'top_left', 'top_center', 'dual_top'],
  pattern: ['stripes', 'honeycomb', 'chevron', 'concentric', 'diamonds', 'dots', 'grid', 'none'],
  textCase: ['asis', 'lower', 'upper'],
  emojiStyle: ['detailed', 'silhouette'],
  viewMode: ['studio', 'top', 'layers']
};

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeConfigObject(rawCfg) {
  const def = createDefaultConfig();
  const c = rawCfg && typeof rawCfg === 'object' ? rawCfg : {};
  const pickEnum = (key) => (VALID_ENUMS[key].includes(c[key]) ? c[key] : def[key]);

  const out = {
    letterHeightMm: clampNum(c.letterHeightMm, 18, 85, def.letterHeightMm),
    strokeExpandMm: clampNum(c.strokeExpandMm, -0.4, 2.0, def.strokeExpandMm),
    arrangement: pickEnum('arrangement'),
    letterOverlapMm: clampNum(c.letterOverlapMm, 0.4, 4.0, def.letterOverlapMm),
    dotOverlapMm: clampNum(c.dotOverlapMm, 0.4, 3.0, def.dotOverlapMm),
    effectAmount: clampNum(c.effectAmount, -12, 12, def.effectAmount),
    rowOverlapMm: clampNum(c.rowOverlapMm, 0.5, 4.0, def.rowOverlapMm),
    rowAlign: pickEnum('rowAlign'),
    borderOverlapMode: pickEnum('borderOverlapMode'),
    hangingLoop: pickEnum('hangingLoop'),
    borderWidthMm: clampNum(c.borderWidthMm, 0.6, 2.8, def.borderWidthMm),
    baseHeightMm: clampNum(c.baseHeightMm, 1.0, 5.0, def.baseHeightMm),
    borderRaiseMm: clampNum(c.borderRaiseMm, 0.5, 3.0, def.borderRaiseMm),
    pattern: pickEnum('pattern'),
    textureRaiseMm: clampNum(c.textureRaiseMm, 0.15, 2.8, def.textureRaiseMm),
    patternPitchMm: clampNum(c.patternPitchMm, 1.6, 6.5, def.patternPitchMm),
    patternAngleDeg: clampNum(c.patternAngleDeg, -90, 90, def.patternAngleDeg),
    textCase: pickEnum('textCase'),
    emojiStyle: pickEnum('emojiStyle')
  };

  if (out.textureRaiseMm > out.borderRaiseMm - 0.2) {
    out.textureRaiseMm = Math.max(0.15, Number((out.borderRaiseMm - 0.25).toFixed(2)));
  }
  return out;
}

function sanitizeDesignSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = typeof raw.text === 'string' ? raw.text.slice(0, 64) : 'print';
  const activeFontKey =
    typeof raw.activeFontKey === 'string' && Object.prototype.hasOwnProperty.call(BUILTIN_FONTS, raw.activeFontKey)
      ? raw.activeFontKey
      : 'lilita';
  const palette =
    typeof raw.palette === 'string' && Object.prototype.hasOwnProperty.call(PALETTES, raw.palette)
      ? raw.palette
      : 'terracotta';

  return {
    text,
    activeFontKey,
    palette,
    cfg: sanitizeConfigObject(raw.cfg)
  };
}

function extractDesignSnapshot() {
  return {
    text: state.text,
    activeFontKey: state.activeFontKey,
    palette: state.palette,
    cfg: { ...state.cfg }
  };
}

function applyDesignSnapshotToState(snap) {
  const clean = sanitizeDesignSnapshot(snap);
  if (!clean) return false;
  state.text = clean.text;
  state.activeFontKey = clean.activeFontKey;
  state.palette = clean.palette;
  state.cfg = { ...clean.cfg };
  // Reverting/loading a saved built-in font configuration clears transient custom file overrides
  state.customFontSource = null;
  state.customFontName = null;
  return true;
}

function snapshotsAreEqual(a, b) {
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function safeStorageGet(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn('localStorage read unavailable:', err);
    return null;
  }
}

function safeStorageSet(key, val) {
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch (err) {
    console.warn('localStorage write unavailable:', err);
  }
}

function persistActiveState() {
  safeStorageSet(STORAGE_KEY_ACTIVE, {
    ...extractDesignSnapshot(),
    fontCategory: state.fontCategory,
    viewMode: state.viewMode,
    showBuildPlate: state.showBuildPlate,
    wireframe: state.wireframe,
    rightCollapsedDesktop: state.rightCollapsedDesktop
  });
}

function persistHistoryState() {
  safeStorageSet(STORAGE_KEY_HISTORY, {
    entries: historyState.entries,
    index: historyState.index
  });
}

function syncHistoryButtonsUI() {
  const btnUndo = document.getElementById('btnUndo');
  const btnRedo = document.getElementById('btnRedo');
  if (!btnUndo || !btnRedo) return;

  const canUndo = historyState.pendingDirty
    ? historyState.index >= 0
    : historyState.index > 0;
  const canRedo = !historyState.pendingDirty && historyState.index < historyState.entries.length - 1;

  btnUndo.disabled = !canUndo;
  btnRedo.disabled = !canRedo;

  const undoSteps = historyState.pendingDirty ? historyState.index + 1 : Math.max(0, historyState.index);
  const redoSteps = canRedo ? (historyState.entries.length - 1 - historyState.index) : 0;

  btnUndo.title = canUndo
    ? `Undo (Ctrl+Z) — ${undoSteps} step${undoSteps === 1 ? '' : 's'} available`
    : 'Undo (Ctrl+Z) — at oldest saved step';
  btnRedo.title = canRedo
    ? `Redo (Ctrl+Y) — ${redoSteps} step${redoSteps === 1 ? '' : 's'} available`
    : 'Redo (Ctrl+Y) — at latest step';
}

function pushHistorySnapshotNow() {
  clearTimeout(historyState.debounceTimer);
  historyState.debounceTimer = null;
  historyState.pendingDirty = false;
  if (historyState.suppressRecord) return;

  const snap = extractDesignSnapshot();
  const currentHead = historyState.entries[historyState.index];
  if (currentHead && snapshotsAreEqual(currentHead, snap)) {
    persistActiveState();
    syncHistoryButtonsUI();
    return;
  }

  // Drop redo branch if user makes a new edit after undoing
  const nextEntries = historyState.entries.slice(0, historyState.index + 1);
  nextEntries.push(snap);
  if (nextEntries.length > MAX_HISTORY_STEPS) {
    nextEntries.splice(0, nextEntries.length - MAX_HISTORY_STEPS);
  }

  historyState.entries = nextEntries;
  historyState.index = nextEntries.length - 1;
  persistHistoryState();
  persistActiveState();
  syncHistoryButtonsUI();
}

/**
 * Call right BEFORE applying a discrete change (e.g. clicking a font, preset, or pattern)
 * so any un-flushed typing or slider drag is saved as its own undo step first!
 */
function flushPendingHistoryBeforeDiscreteChange() {
  if (historyState.pendingDirty) {
    pushHistorySnapshotNow();
  }
}

function scheduleHistoryCommit(delayMs = 420) {
  if (historyState.suppressRecord) return;
  historyState.pendingDirty = true;
  persistActiveState();
  syncHistoryButtonsUI();
  clearTimeout(historyState.debounceTimer);
  historyState.debounceTimer = setTimeout(() => {
    pushHistorySnapshotNow();
  }, delayMs);
}

async function stepHistory(delta) {
  // If user hits Undo immediately after typing/dragging before debounce fired, commit current edit first
  if (historyState.pendingDirty) {
    pushHistorySnapshotNow();
  }
  const targetIdx = historyState.index + delta;
  if (targetIdx < 0 || targetIdx >= historyState.entries.length) return;

  historyState.index = targetIdx;
  const targetSnap = historyState.entries[targetIdx];

  historyState.suppressRecord = true;
  try {
    applyDesignSnapshotToState(targetSnap);
    persistHistoryState();
    persistActiveState();
    syncUIFromState();
    syncHistoryButtonsUI();
    await rebuildWordNow(false);
    showToast(
      `${delta < 0 ? '↶ Undo' : '↷ Redo'} (${targetIdx + 1} / ${historyState.entries.length})`,
      1400
    );
  } finally {
    historyState.suppressRecord = false;
  }
}

// Compact UTF-8 Base64URL Share Link Codec (?c=...)
const SHARE_KEY_MAP = [
  ['letterHeightMm', 'lh'],
  ['strokeExpandMm', 'se'],
  ['arrangement', 'ar'],
  ['letterOverlapMm', 'lo'],
  ['dotOverlapMm', 'do'],
  ['effectAmount', 'ea'],
  ['rowOverlapMm', 'ro'],
  ['rowAlign', 'ra'],
  ['borderOverlapMode', 'bo'],
  ['hangingLoop', 'hl'],
  ['borderWidthMm', 'bw'],
  ['baseHeightMm', 'bh'],
  ['borderRaiseMm', 'br'],
  ['pattern', 'pt'],
  ['textureRaiseMm', 'tr'],
  ['patternPitchMm', 'pp'],
  ['patternAngleDeg', 'pa'],
  ['textCase', 'tc'],
  ['emojiStyle', 'es']
];

function encodeSnapshotToShareParam(snap) {
  const def = createDefaultConfig();
  const compactCfg = {};
  for (const [fullKey, shortKey] of SHARE_KEY_MAP) {
    if (snap.cfg[fullKey] !== def[fullKey]) {
      compactCfg[shortKey] = snap.cfg[fullKey];
    }
  }
  const payload = { v: 1, t: snap.text };
  if (snap.activeFontKey !== 'lilita') payload.f = snap.activeFontKey;
  if (snap.palette !== 'terracotta') payload.p = snap.palette;
  if (Object.keys(compactCfg).length > 0) payload.c = compactCfg;

  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeShareParamToSnapshot(paramStr) {
  if (!paramStr || typeof paramStr !== 'string') return null;
  try {
    const b64 = paramStr.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || typeof obj !== 'object') return null;

    const expandedCfg = {};
    if (obj.c && typeof obj.c === 'object') {
      for (const [fullKey, shortKey] of SHARE_KEY_MAP) {
        if (Object.prototype.hasOwnProperty.call(obj.c, shortKey)) {
          expandedCfg[fullKey] = obj.c[shortKey];
        } else if (Object.prototype.hasOwnProperty.call(obj.c, fullKey)) {
          expandedCfg[fullKey] = obj.c[fullKey];
        }
      }
    }

    return sanitizeDesignSnapshot({
      text: obj.t,
      activeFontKey: obj.f,
      palette: obj.p,
      cfg: expandedCfg
    });
  } catch (err) {
    console.warn('Invalid share parameter:', err);
    return null;
  }
}

export function buildShareUrlForSnapshot(snap) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('c', encodeSnapshotToShareParam(snap));
  return url.toString();
}

export function buildShareableUrl() {
  return buildShareUrlForSnapshot(extractDesignSnapshot());
}

async function copyShareLinkToClipboard() {
  flushPendingHistoryBeforeDiscreteChange();
  const shareUrl = buildShareableUrl();
  let copied = false;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(shareUrl);
      copied = true;
    } catch (_) {
      copied = false;
    }
  }

  if (!copied) {
    const ta = document.createElement('textarea');
    ta.value = shareUrl;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      copied = document.execCommand('copy');
    } catch (_) {
      copied = false;
    }
    ta.remove();
  }

  const btnShare = document.getElementById('btnShare');
  const lbl = document.getElementById('shareBtnLabel');
  if (copied) {
    btnShare.classList.add('btn-share-copied');
    if (lbl) lbl.textContent = 'Copied!';
    clearTimeout(copyShareLinkToClipboard._timer);
    copyShareLinkToClipboard._timer = setTimeout(() => {
      btnShare.classList.remove('btn-share-copied');
      if (lbl) lbl.textContent = 'Share';
    }, 1800);

    if (state.customFontSource) {
      showToast(
        `🔗 Link copied! (Custom local font files aren't embedded; link uses ${BUILTIN_FONTS[state.activeFontKey].label}.)`,
        4000
      );
    } else {
      showToast('🔗 Shareable configuration link copied to clipboard!');
    }
  } else {
    window.prompt('Copy your shareable configuration link:', shareUrl);
  }
}

/**
 * Restores persisted history + active settings from localStorage, and gives precedence
 * to an incoming `?c=...` shared URL configuration if present.
 */
function hydrateStateFromUrlAndStorage() {
  // 1. Hydrate persisted 100-step undo/redo history stack
  const savedHist = safeStorageGet(STORAGE_KEY_HISTORY);
  if (savedHist && Array.isArray(savedHist.entries)) {
    const validEntries = savedHist.entries
      .map(sanitizeDesignSnapshot)
      .filter(Boolean)
      .slice(-MAX_HISTORY_STEPS);
    if (validEntries.length > 0) {
      historyState.entries = validEntries;
      historyState.index = Math.min(
        validEntries.length - 1,
        Math.max(0, Number.isInteger(savedHist.index) ? savedHist.index : validEntries.length - 1)
      );
    }
  }

  // 2. Hydrate non-design UI preferences & saved design from localStorage
  const savedActive = safeStorageGet(STORAGE_KEY_ACTIVE);
  if (savedActive && typeof savedActive === 'object') {
    if (typeof savedActive.fontCategory === 'string') state.fontCategory = savedActive.fontCategory;
    if (VALID_ENUMS.viewMode.includes(savedActive.viewMode)) state.viewMode = savedActive.viewMode;
    if (typeof savedActive.showBuildPlate === 'boolean') state.showBuildPlate = savedActive.showBuildPlate;
    if (typeof savedActive.wireframe === 'boolean') state.wireframe = savedActive.wireframe;
    if (typeof savedActive.rightCollapsedDesktop === 'boolean') {
      state.rightCollapsedDesktop = savedActive.rightCollapsedDesktop;
    }
    applyDesignSnapshotToState(savedActive);
  }

  // 3. Check incoming `?c=...` URL query parameter (takes precedence over localStorage!)
  const params = new URLSearchParams(window.location.search);
  const rawShareParam = params.get('c');
  let loadedFromShareUrl = false;
  let invalidShareUrl = false;

  if (rawShareParam !== null) {
    const sharedSnap = decodeShareParamToSnapshot(rawShareParam);
    if (sharedSnap) {
      applyDesignSnapshotToState(sharedSnap);
      loadedFromShareUrl = true;
    } else {
      invalidShareUrl = true;
    }

    // Remove `?c=` from address bar after importing so subsequent edits + page refreshes
    // persist cleanly instead of reverting back to the initial shared URL!
    params.delete('c');
    const qs = params.toString();
    const cleanUrl = window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash;
    window.history.replaceState(null, '', cleanUrl);
  }

  // Ensure current active design is recorded at the head of history
  if (historyState.entries.length === 0) {
    historyState.entries = [extractDesignSnapshot()];
    historyState.index = 0;
    persistHistoryState();
    persistActiveState();
  } else if (loadedFromShareUrl) {
    pushHistorySnapshotNow();
  } else {
    persistActiveState();
  }

  syncHistoryButtonsUI();
  return { loadedFromShareUrl, invalidShareUrl };
}

const materials = {
  base: new THREE.MeshPhysicalMaterial({
    color: 0xc96448,
    roughness: 0.42,
    metalness: 0.04,
    clearcoat: 0.14
  }),
  texture: new THREE.MeshPhysicalMaterial({
    color: 0xd57155,
    roughness: 0.38,
    metalness: 0.06,
    clearcoat: 0.18
  }),
  border: new THREE.MeshPhysicalMaterial({
    color: 0xe07e62,
    roughness: 0.30,
    metalness: 0.08,
    clearcoat: 0.28
  })
};

function showToast(msg, duration = 2500) {
  const el = document.getElementById('statusToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), duration);
}

/* ============================================================================
 * Font Loading & Caching
 * ============================================================================ */

async function loadFontByKey(fontKey) {
  if (fontKey === 'custom' && state.customFontSource) {
    return state.customFontSource;
  }
  if (fontCache.has(fontKey)) {
    return fontCache.get(fontKey);
  }
  const meta = BUILTIN_FONTS[fontKey] || BUILTIN_FONTS.helvetiker;

  try {
    if (meta.kind === 'opentype') {
      const res = await fetch(meta.url);
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${meta.label}`);
      const buf = await res.arrayBuffer();
      const parsed = window.opentype.parse(buf);
      const prepared = prepareFontSource(parsed, 'opentype');
      fontCache.set(fontKey, prepared);
      return prepared;
    } else {
      const threeFont = await threeFontLoader.loadAsync(meta.url);
      const prepared = prepareFontSource(threeFont, 'three');
      fontCache.set(fontKey, prepared);
      return prepared;
    }
  } catch (err) {
    console.warn(`Failed loading ${meta.label}, falling back to Helvetiker Bold:`, err);
    if (fontKey !== 'helvetiker') {
      showToast(`Could not load ${meta.label}; using Clean Sans Bold fallback.`);
      return loadFontByKey('helvetiker');
    }
    throw err;
  }
}

/* ============================================================================
 * Three.js Studio Scene & 220mm Build Plate Reference
 * ============================================================================ */

function initScene() {
  const container = document.getElementById('canvasContainer');
  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(
    36,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    1,
    2500
  );
  camera.position.set(0, 145, 115);

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.07;
  orbit.maxPolarAngle = Math.PI * 0.495;
  orbit.minDistance = 25;
  orbit.maxDistance = 900;
  orbit.target.set(0, 2, 0);

  // Studio Lighting tuned to highlight subtle 0.5mm surface relief & raised letter rims!
  const hemi = new THREE.HemisphereLight(0xeef4ff, 0x1b2230, 0.9);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.75);
  keyLight.position.set(85, 155, 95);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 20;
  keyLight.shadow.camera.far = 550;
  const d = 175;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  // Low-angle grazing raking light from top-left so subtle interior textures pop crisply!
  const rakeLight = new THREE.DirectionalLight(0xc7d8ff, 0.85);
  rakeLight.position.set(-120, 52, -95);
  scene.add(rakeLight);

  const rimLight = new THREE.DirectionalLight(0xffeedd, 0.45);
  rimLight.position.set(20, 75, -140);
  scene.add(rimLight);

  plateGroup = buildPrintBedReference(220);
  scene.add(plateGroup);

  wordGroup = new THREE.Group();
  scene.add(wordGroup);

  window.addEventListener('resize', onWindowResize);

  const animate = () => {
    requestAnimationFrame(animate);
    orbit.update();
    renderer.render(scene, camera);
  };
  animate();
}

function buildPrintBedReference(bedSizeMm = 220) {
  const group = new THREE.Group();

  // Subtle PEI dark textured build plate
  const plateGeo = new THREE.BoxGeometry(bedSizeMm, 1.2, bedSizeMm);
  plateGeo.translate(0, -0.62, 0);
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x141923,
    roughness: 0.78,
    metalness: 0.15
  });
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.receiveShadow = true;
  group.add(plateMesh);

  // 10mm minor grid + 55mm major rulings across 220x220mm bed
  const gridMinor = new THREE.GridHelper(bedSizeMm, 22, 0x3b4a68, 0x222b3c);
  gridMinor.position.y = -0.01;
  group.add(gridMinor);

  // Outer bed border frame
  const half = bedSizeMm / 2;
  const borderPts = [
    new THREE.Vector3(-half, 0.03, -half),
    new THREE.Vector3(half, 0.03, -half),
    new THREE.Vector3(half, 0.03, half),
    new THREE.Vector3(-half, 0.03, half),
    new THREE.Vector3(-half, 0.03, -half)
  ];
  const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
  const borderLine = new THREE.Line(
    borderGeo,
    new THREE.LineBasicMaterial({ color: 0x4f6899 })
  );
  group.add(borderLine);

  return group;
}

let lastCanvasW = 0;
let lastCanvasH = 0;

function onWindowResize() {
  const container = document.getElementById('canvasContainer');
  if (!container || !renderer || !camera) return;
  const w = Math.max(1, container.clientWidth);
  const h = Math.max(1, container.clientHeight);
  if (w === lastCanvasW && h === lastCanvasH) return;
  lastCanvasW = w;
  lastCanvasH = h;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}

/* ============================================================================
 * Material & Camera Framing Updates
 * ============================================================================ */

function applyMaterialPalette() {
  const pal = PALETTES[state.palette] || PALETTES.terracotta;
  const isColorSwapView = state.viewMode === 'layers';

  materials.base.color.setHex(isColorSwapView ? pal.swapBase : pal.monoBase);
  materials.texture.color.setHex(isColorSwapView ? pal.swapTexture : pal.monoTexture);
  materials.border.color.setHex(isColorSwapView ? pal.swapBorder : pal.monoBorder);

  for (const mat of Object.values(materials)) {
    mat.wireframe = state.wireframe;
    mat.needsUpdate = true;
  }
}

function frameCameraForView(smoothReset = true) {
  if (!camera || !orbit) return;
  const stats = state.lastModel?.stats;
  const spanX = stats ? stats.widthMm : 100;
  const spanZ = stats ? stats.depthMm : 45;

  const vHalfRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
  const hHalfRad = Math.atan(Math.tan(vHalfRad) * Math.max(0.45, camera.aspect));
  const fitHoriz = (spanX * 0.64) / Math.tan(hHalfRad);
  const fitVert = (spanZ * 0.75) / Math.tan(vHalfRad);
  const dist = Math.max(95, fitHoriz, fitVert);

  orbit.target.set(0, (stats?.totalHeightMm || 3.8) * 0.45, 0);

  if (state.viewMode === 'top') {
    camera.position.set(0, dist * 1.08, 0.01);
  } else {
    camera.position.set(0, dist * 0.76, dist * 0.68);
  }
  if (smoothReset) {
    orbit.update();
  }
}

/* ============================================================================
 * Rebuild 3D Word Mesh & Stats
 * ============================================================================ */

function disposeWordGroup() {
  while (wordGroup.children.length > 0) {
    const child = wordGroup.children.pop();
    if (child.geometry) child.geometry.dispose();
  }
}

async function rebuildWordNow(reframe = false) {
  try {
    const fontKey = state.customFontSource ? 'custom' : state.activeFontKey;
    const [fontSource] = await Promise.all([
      loadFontByKey(fontKey),
      ensureEmojisLoaded(state.text, splitGraphemes)
    ]);

    // Ensure texture relief stays strictly below raised border height so the border always differentiates!
    if (state.cfg.textureRaiseMm > state.cfg.borderRaiseMm - 0.2) {
      state.cfg.textureRaiseMm = Math.max(0.15, Number((state.cfg.borderRaiseMm - 0.25).toFixed(2)));
    }

    const model = buildWordPrintModel(fontSource, state.text, state.cfg);
    if (!model) return;

    disposeWordGroup();
    state.lastModel = model;
    applyMaterialPalette();

    if (model.baseGeo) {
      const m = new THREE.Mesh(model.baseGeo, materials.base);
      m.castShadow = true;
      m.receiveShadow = true;
      wordGroup.add(m);
    }
    if (model.textureGeo) {
      const m = new THREE.Mesh(model.textureGeo, materials.texture);
      m.castShadow = true;
      m.receiveShadow = true;
      wordGroup.add(m);
    }
    if (model.borderGeo) {
      const m = new THREE.Mesh(model.borderGeo, materials.border);
      m.castShadow = true;
      m.receiveShadow = true;
      wordGroup.add(m);
    }

    updateStatsUI(model.stats);
    syncContextualVisibility();
    if (reframe) frameCameraForView();
  } catch (err) {
    console.error('Error building 3D word:', err);
    showToast(`Build error: ${err.message}`, 4000);
  }
}

function scheduleRebuild(delayMs = 45, reframe = false) {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => rebuildWordNow(reframe), delayMs);
}

function updateStatsUI(stats) {
  const wStr = stats.widthMm.toFixed(1);
  const dStr = stats.depthMm.toFixed(1);
  const fits220 = stats.widthMm <= 220 && stats.depthMm <= 220;
  const fitsDiag220 = Math.hypot(stats.widthMm, stats.depthMm) <= 290 && Math.min(stats.widthMm, stats.depthMm) <= 210;

  const fpEl = document.getElementById('statFootprint');
  fpEl.textContent = `${wStr} × ${dStr} mm`;
  fpEl.className = `stat-value ${fits220 ? '' : (fitsDiag220 ? 'stat-warn' : 'stat-warn')}`;

  document.getElementById('statHeight').textContent = `${stats.totalHeightMm.toFixed(2)} mm`;
  document.getElementById('statTris').textContent = stats.triangles.toLocaleString();

  const connEl = document.getElementById('statConnected');
  if (stats.islandCount === 1) {
    connEl.textContent = '✓ 1 Solid Piece';
    connEl.className = 'stat-value stat-ok';
  } else {
    connEl.textContent = `${stats.islandCount} Pieces (↑ Overlap)`;
    connEl.className = 'stat-value stat-warn';
  }

  const swapEl = document.getElementById('statSwaps');
  if (state.cfg.pattern === 'none') {
    swapEl.textContent = `Border > ${stats.baseTopMm.toFixed(2)} mm`;
  } else {
    swapEl.textContent = `>${stats.baseTopMm.toFixed(2)} · >${stats.textureTopMm.toFixed(2)} mm`;
  }
}

function syncContextualVisibility() {
  const arr = state.cfg.arrangement;
  const effGroup = document.getElementById('effectControlGroup');
  const effLabel = document.getElementById('lbl-effectAmount');
  if (arr === 'arc' || arr === 'bounce') {
    effGroup.classList.remove('hidden-control');
    effLabel.textContent = arr === 'arc' ? 'Arc Curve (+Arch / −Smile)' : 'Bounce Energy';
  } else {
    effGroup.classList.add('hidden-control');
  }

  const hasMultipleRows = (state.lastModel?.stats?.rowCount || 1) > 1 || arr === 'stacked';
  document.getElementById('multiRowControls').classList.toggle('hidden-control', !hasMultipleRows);

  const texBody = document.getElementById('textureControlsBody');
  texBody.classList.toggle('disabled', state.cfg.pattern === 'none');
  document.getElementById('patternAngleGroup').classList.toggle(
    'hidden-control',
    state.cfg.pattern === 'concentric'
  );
}

function syncUIFromState() {
  const cleanLen = splitGraphemes((state.text || '').replace(/\s+/g, '')).length;
  document.getElementById('charCountBadge').textContent = `${cleanLen} char${cleanLen === 1 ? '' : 's'}`;

  const wordInp = document.getElementById('wordInput');
  if (wordInp && wordInp.value !== state.text) wordInp.value = state.text;
  const mobInp = document.getElementById('mobileWordInput');
  const mobText = state.text.replace(/\n+/g, ' ');
  if (mobInp && mobInp.value !== mobText) mobInp.value = mobText;

  document.querySelectorAll('.chip-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.sample === state.text);
  });

  document.querySelectorAll('.case-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.case === state.cfg.textCase);
  });

  document.querySelectorAll('.estyle-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.estyle === (state.cfg.emojiStyle || 'detailed'));
  });

  document.querySelectorAll('.font-cat-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.cat === state.fontCategory);
  });

  let visibleFonts = 0;
  document.querySelectorAll('.font-btn').forEach((b) => {
    const show = state.fontCategory === 'all' || b.dataset.cat === state.fontCategory;
    b.classList.toggle('hidden-control', !show);
    if (show) visibleFonts++;
    b.classList.toggle('active', !state.customFontSource && b.dataset.font === state.activeFontKey);
  });
  const fontCountEl = document.getElementById('fontCountBadge');
  if (fontCountEl) fontCountEl.textContent = `${visibleFonts} font${visibleFonts === 1 ? '' : 's'}`;

  document.getElementById('customFontLabel').textContent = state.customFontName || '.TTF / .OTF';

  document.getElementById('btnViewStudio').classList.toggle('active', state.viewMode === 'studio');
  document.getElementById('btnViewTop').classList.toggle('active', state.viewMode === 'top');
  document.getElementById('btnViewLayers').classList.toggle('active', state.viewMode === 'layers');

  document.querySelectorAll('.swatch-dot').forEach((b) => {
    b.classList.toggle('active', b.dataset.palette === state.palette);
  });

  document.querySelectorAll('.pattern-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.pattern === state.cfg.pattern);
  });

  const c = state.cfg;
  const setSlider = (id, valId, val, text) => {
    const inp = document.getElementById(id);
    if (inp) inp.value = val;
    const lbl = document.getElementById(valId);
    if (lbl) lbl.textContent = text;
  };

  setSlider('inp-letterHeight', 'val-letterHeight', c.letterHeightMm, `${c.letterHeightMm} mm`);
  setSlider('inp-strokeExpand', 'val-strokeExpand', c.strokeExpandMm, `${c.strokeExpandMm >= 0 ? '+' : ''}${c.strokeExpandMm.toFixed(1)} mm`);
  setSlider('inp-letterOverlap', 'val-letterOverlap', c.letterOverlapMm, `${c.letterOverlapMm.toFixed(1)} mm`);
  setSlider('inp-dotOverlap', 'val-dotOverlap', c.dotOverlapMm, `${c.dotOverlapMm.toFixed(2)} mm`);
  setSlider('inp-effectAmount', 'val-effectAmount', c.effectAmount, `${c.effectAmount > 0 ? '+' : ''}${c.effectAmount.toFixed(1)}`);
  setSlider('inp-rowOverlap', 'val-rowOverlap', c.rowOverlapMm, `${c.rowOverlapMm.toFixed(1)} mm`);
  setSlider('inp-borderWidth', 'val-borderWidth', c.borderWidthMm, `${c.borderWidthMm.toFixed(2)} mm`);
  setSlider('inp-baseHeight', 'val-baseHeight', c.baseHeightMm, `${c.baseHeightMm.toFixed(1)} mm`);
  setSlider('inp-borderRaise', 'val-borderRaise', c.borderRaiseMm, `+${c.borderRaiseMm.toFixed(2)} mm`);
  setSlider('inp-textureRaise', 'val-textureRaise', c.textureRaiseMm, `+${c.textureRaiseMm.toFixed(2)} mm`);
  setSlider('inp-patternPitch', 'val-patternPitch', c.patternPitchMm, `${c.patternPitchMm.toFixed(1)} mm`);
  setSlider('inp-patternAngle', 'val-patternAngle', c.patternAngleDeg, `${c.patternAngleDeg}°`);

  document.getElementById('selArrangement').value = c.arrangement;
  document.getElementById('selRowAlign').value = c.rowAlign;
  document.getElementById('selBorderOverlap').value = c.borderOverlapMode;
  document.getElementById('selHangingLoop').value = c.hangingLoop;
  document.getElementById('chkBuildPlate').checked = state.showBuildPlate;
  document.getElementById('chkWireframe').checked = state.wireframe;

  // Desktop right panel collapse & mobile bottom sheets
  const ws = document.getElementById('workspaceEl');
  ws.classList.toggle('right-collapsed', state.rightCollapsedDesktop);
  const btnRightDesk = document.getElementById('btnToggleRightDesktop');
  btnRightDesk.textContent = state.rightCollapsedDesktop ? '⚙️ Customize ◂' : '⚙️ Customize ▸';

  document.getElementById('panelLeft').classList.toggle('mobile-open', state.mobileOpenDrawer === 'left');
  document.getElementById('panelRight').classList.toggle('mobile-open', state.mobileOpenDrawer === 'right');
  document.getElementById('btnMobileLeft').classList.toggle('active', state.mobileOpenDrawer === 'left');
  document.getElementById('btnMobileRight').classList.toggle('active', state.mobileOpenDrawer === 'right');

  syncContextualVisibility();
}

/* ============================================================================
 * STL & Multi-Color AMS/MMU ZIP Exports
 * ============================================================================ */

function sanitizeFilenameSlug(str) {
  const parts = [];
  for (const g of splitGraphemes((str || 'word').trim())) {
    if (/^\s+$/u.test(g)) {
      parts.push('_');
    } else if (isEmojiGrapheme(g)) {
      parts.push(`_${getEmojiFilenameSlug(g)}_`);
    } else {
      parts.push(g);
    }
  }
  const slug = parts
    .join('')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 36);
  return slug || 'printable_word';
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportSingleWordSTL() {
  if (!state.lastModel) return;
  const { baseGeo, textureGeo, borderGeo } = state.lastModel;
  const stlBuf = exportGeometriesToBinarySTL([baseGeo, textureGeo, borderGeo]);
  const slug = sanitizeFilenameSlug(state.text);
  const filename = `${slug}_flat_print.stl`;
  triggerDownload(new Blob([stlBuf], { type: 'application/octet-stream' }), filename);
  showToast(`Exported ${filename} (ready to slice flat!)`);
}

async function exportMultiColorZip() {
  if (!state.lastModel || !window.JSZip) return;
  const zip = new window.JSZip();
  const slug = sanitizeFilenameSlug(state.text);
  const { baseGeo, textureGeo, borderGeo, stats } = state.lastModel;

  // 1. Unified single-piece STL
  zip.file(
    `${slug}_unified_single_print.stl`,
    exportGeometriesToBinarySTL([baseGeo, textureGeo, borderGeo])
  );

  // 2. Separate aligned sub-part STLs for multi-extruder / Bambu AMS / Prusa MMU import
  if (baseGeo) {
    zip.file(`${slug}_part1_base.stl`, exportGeometriesToBinarySTL([baseGeo]));
  }
  if (textureGeo) {
    zip.file(`${slug}_part2_interior_texture.stl`, exportGeometriesToBinarySTL([textureGeo]));
  }
  if (borderGeo) {
    zip.file(`${slug}_part3_raised_border.stl`, exportGeometriesToBinarySTL([borderGeo]));
  }

  const fontLabel = state.customFontName || BUILTIN_FONTS[state.activeFontKey]?.label || 'Built-in Font';
  const manifest = [
    '============================================================',
    '  PRINTABLE WORDS STUDIO — 3D PRINT & FILAMENT SWAP GUIDE',
    '============================================================',
    `Text:               "${state.text.replace(/\n/g, ' / ')}"`,
    `Font:               ${fontLabel}`,
    `Interior Pattern:   ${state.cfg.pattern}`,
    `Overall Footprint:  ${stats.widthMm.toFixed(1)} mm (W) x ${stats.depthMm.toFixed(1)} mm (D)`,
    `Total Thickness:    ${stats.totalHeightMm.toFixed(2)} mm (Z)`,
    `Connected Pieces:   ${stats.islandCount} (${stats.islandCount === 1 ? 'Single flat connected print' : 'Multiple islands'})`,
    '',
    '--- RECOMMENDED FDM SLICER SETTINGS ---',
    '- Orientation:      Flat on build plate (already exported Z-up!)',
    '- Supports:         NONE (100% flat support-free print)',
    '- Layer Height:     0.20 mm (or 0.16 mm for extra-crisp texture detail)',
    '- Wall Generator:   Arachne recommended for sharp typography & patterns',
    '- Top Surface:      Monotonic Lines or Concentric (Ironing optional on top layer)',
    '',
    '--- SINGLE-EXTRUDER PAUSE-AT-HEIGHT COLOR SWAPS ---',
    `1. Base Pocket Floor:    0.00 mm -> ${stats.baseTopMm.toFixed(2)} mm`,
    state.cfg.pattern !== 'none'
      ? `2. Interior Texture:     Swap filament first layer ABOVE ${stats.baseTopMm.toFixed(2)} mm (tops out at ${stats.textureTopMm.toFixed(2)} mm)`
      : '2. Interior Texture:     Disabled (smooth pocket floor)',
    `3. Raised Border Rim:    Swap filament first layer ABOVE ${stats.textureTopMm.toFixed(2)} mm (tops out at ${stats.borderTopMm.toFixed(2)} mm)`,
    '',
    '--- BAMBU STUDIO / ORCASLICER / PRUSASLICER MULTI-COLOR (AMS / MMU) ---',
    'Drag part1_base.stl, part2_interior_texture.stl, and part3_raised_border.stl',
    'into your slicer together and click "Yes" when asked to load as a single',
    'multi-part object, then assign a filament slot to each part!',
    ''
  ].join('\n');

  zip.file('PRINT_MANIFEST.txt', manifest);

  const blob = await zip.generateAsync({ type: 'blob' });
  const zipName = `${slug}_3D_Word_Set.zip`;
  triggerDownload(blob, zipName);
  showToast(`Exported ${zipName} with multi-color parts & print guide!`);
}

/* ============================================================================
 * UI Event Bindings
 * ============================================================================ */

function bindEvents() {
  // First-Visit Intro / How-To Modal with 3 Live Examples
  introModalController = initIntroModal({
    dialogEl: document.getElementById('introDialog'),
    openBtnEl: document.getElementById('btnIntro'),
    closeBtnEls: [
      document.getElementById('btnCloseIntroTop'),
      document.getElementById('btnCloseIntroStart')
    ],
    examplesContainerEl: document.getElementById('introExamplesGrid'),
    buildExampleHref: (ex) => buildShareUrlForSnapshot(ex.snapshot),
    onSelectExample: async (ex) => {
      flushPendingHistoryBeforeDiscreteChange();
      applyDesignSnapshotToState(ex.snapshot);
      state.viewMode = ex.viewMode || 'studio';
      applyMaterialPalette();
      syncUIFromState();
      pushHistorySnapshotNow();
      await rebuildWordNow(true);
      showToast(`Loaded example: ${ex.title}`);
    }
  });

  // Credits Dialog
  const creditsDialog = document.getElementById('creditsDialog');
  document.getElementById('btnCredits').addEventListener('click', () => {
    creditsDialog.showModal();
  });
  creditsDialog.addEventListener('click', (e) => {
    if (e.target === creditsDialog) creditsDialog.close();
  });

  // Undo / Redo & Share Buttons + Global Keyboard Shortcuts
  document.getElementById('btnUndo').addEventListener('click', () => stepHistory(-1));
  document.getElementById('btnRedo').addEventListener('click', () => stepHistory(1));
  document.getElementById('btnShare').addEventListener('click', copyShareLinkToClipboard);

  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      stepHistory(-1);
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      e.preventDefault();
      stepHistory(1);
    }
  });

  window.addEventListener('beforeunload', () => {
    if (historyState.pendingDirty) {
      pushHistorySnapshotNow();
    } else {
      persistActiveState();
    }
  });

  // Word Input (Desktop Textarea + Mobile Floating Pill)
  const onTextEdit = (val, reframe = false) => {
    state.text = val;
    syncUIFromState();
    scheduleRebuild(55, reframe);
    scheduleHistoryCommit(450);
  };

  document.getElementById('wordInput').addEventListener('input', (e) => {
    onTextEdit(e.target.value, false);
  });
  document.getElementById('wordInput').addEventListener('blur', () => {
    flushPendingHistoryBeforeDiscreteChange();
  });

  document.getElementById('mobileWordInput').addEventListener('input', (e) => {
    onTextEdit(e.target.value, false);
  });
  document.getElementById('mobileWordInput').addEventListener('blur', () => {
    flushPendingHistoryBeforeDiscreteChange();
  });

  // Helper to insert any emoji at the current caret position
  const insertEmojiAtCaret = (emoji) => {
    flushPendingHistoryBeforeDiscreteChange();
    const inp = document.getElementById('wordInput');
    const start = typeof inp.selectionStart === 'number' ? inp.selectionStart : state.text.length;
    const end = typeof inp.selectionEnd === 'number' ? inp.selectionEnd : state.text.length;
    const nextVal = state.text.slice(0, start) + emoji + state.text.slice(end);
    state.text = nextVal;
    inp.value = nextVal;
    const newCaret = start + emoji.length;
    syncUIFromState();
    pushHistorySnapshotNow();
    rebuildWordNow(false);
    if (window.innerWidth > 960) {
      inp.focus();
      inp.setSelectionRange(newCaret, newCaret);
    }
  };

  // Quick Emoji Insert Bar
  document.querySelectorAll('.emoji-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      insertEmojiAtCaret(btn.dataset.emoji);
    });
  });

  // Emoji Style Toggle (Detailed vs Silhouette)
  document.querySelectorAll('.estyle-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      flushPendingHistoryBeforeDiscreteChange();
      state.cfg.emojiStyle = btn.dataset.estyle;
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildWordNow(false);
    });
  });

  // Searchable All-Emoji Picker Dialog (Windows PC & Mobile friendly)
  initEmojiPicker({
    dialogEl: document.getElementById('emojiPickerDialog'),
    openBtnEls: [
      document.getElementById('btnOpenEmojiPicker'),
      document.getElementById('btnMobileEmojiPicker')
    ],
    closeBtnEl: document.getElementById('btnCloseEmojiPicker'),
    searchInputEl: document.getElementById('emojiSearchInput'),
    catBarEl: document.getElementById('emojiCatBar'),
    gridEl: document.getElementById('emojiPickerGrid'),
    statusEl: document.getElementById('emojiPickerStatus'),
    onSelectEmoji: insertEmojiAtCaret
  });

  // Sample Preset Chips (preserve current camera orientation!)
  document.querySelectorAll('.chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      flushPendingHistoryBeforeDiscreteChange();
      state.text = btn.dataset.sample;
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildWordNow(false);
    });
  });

  // Text Case Switcher
  document.querySelectorAll('.case-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      flushPendingHistoryBeforeDiscreteChange();
      state.cfg.textCase = btn.dataset.case;
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildWordNow(false);
    });
  });

  // Font Category Filter Pills
  document.querySelectorAll('.font-cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.fontCategory = btn.dataset.cat;
      persistActiveState();
      syncUIFromState();
    });
  });

  // Built-in Font Buttons (preserve current camera orientation!)
  document.querySelectorAll('.font-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      flushPendingHistoryBeforeDiscreteChange();
      state.activeFontKey = btn.dataset.font;
      state.customFontSource = null;
      state.customFontName = null;
      syncUIFromState();
      pushHistorySnapshotNow();
      await rebuildWordNow(false);
    });
  });

  // Custom .TTF / .OTF / .WOFF Font File Upload (preserve current camera orientation!)
  document.getElementById('customFontInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = window.opentype.parse(buf);
      state.customFontSource = prepareFontSource(parsed, 'opentype');
      state.customFontName = file.name.replace(/\.(ttf|otf|woff)$/i, '');
      syncUIFromState();
      await rebuildWordNow(false);
      showToast(`Loaded custom font: ${file.name}`);
    } catch (err) {
      console.error(err);
      showToast(`Could not parse font file: ${err.message}`, 4000);
    }
    e.target.value = '';
  });

  document.getElementById('btnResetFont').addEventListener('click', async () => {
    state.customFontSource = null;
    state.customFontName = null;
    syncUIFromState();
    await rebuildWordNow(false);
    showToast(`Restored ${BUILTIN_FONTS[state.activeFontKey].label}`);
  });

  // View Switcher (only reframe camera when switching into/out of overhead Top-Down Layout)
  const setViewMode = (mode) => {
    const prevMode = state.viewMode;
    state.viewMode = mode;
    persistActiveState();
    applyMaterialPalette();
    syncUIFromState();
    if (mode === 'top' || prevMode === 'top') {
      frameCameraForView();
    }
    if (mode === 'layers') {
      showToast('Layer Color-Swap Preview: Shows Base, Interior Texture & Raised Border filament zones!');
    }
  };
  document.getElementById('btnViewStudio').addEventListener('click', () => setViewMode('studio'));
  document.getElementById('btnViewTop').addEventListener('click', () => setViewMode('top'));
  document.getElementById('btnViewLayers').addEventListener('click', () => setViewMode('layers'));

  // Viewport Toolbar: Palette Swatches, Build Plate, Wireframe, Camera Reset
  document.querySelectorAll('.swatch-dot').forEach((btn) => {
    btn.addEventListener('click', () => {
      flushPendingHistoryBeforeDiscreteChange();
      state.palette = btn.dataset.palette;
      applyMaterialPalette();
      syncUIFromState();
      pushHistorySnapshotNow();
    });
  });

  document.getElementById('chkBuildPlate').addEventListener('change', (e) => {
    state.showBuildPlate = e.target.checked;
    plateGroup.visible = state.showBuildPlate;
    persistActiveState();
  });

  document.getElementById('chkWireframe').addEventListener('change', (e) => {
    state.wireframe = e.target.checked;
    applyMaterialPalette();
    persistActiveState();
  });

  document.getElementById('btnResetCamera').addEventListener('click', () => frameCameraForView());

  // Desktop Collapsible Right Pane & Mobile Bottom-Sheet Drawers
  document.getElementById('btnToggleRightDesktop').addEventListener('click', () => {
    state.rightCollapsedDesktop = !state.rightCollapsedDesktop;
    persistActiveState();
    syncUIFromState();
    onWindowResize();
  });

  document.getElementById('btnMobileLeft').addEventListener('click', () => {
    state.mobileOpenDrawer = state.mobileOpenDrawer === 'left' ? null : 'left';
    syncUIFromState();
  });

  document.getElementById('btnMobileRight').addEventListener('click', () => {
    state.mobileOpenDrawer = state.mobileOpenDrawer === 'right' ? null : 'right';
    syncUIFromState();
  });

  document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mobileOpenDrawer = null;
      syncUIFromState();
    });
  });

  document.getElementById('canvasContainer').addEventListener('pointerdown', () => {
    if (state.mobileOpenDrawer && window.innerWidth <= 960) {
      state.mobileOpenDrawer = null;
      syncUIFromState();
    }
  });

  // Pattern Grid
  document.querySelectorAll('.pattern-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      flushPendingHistoryBeforeDiscreteChange();
      state.cfg.pattern = btn.dataset.pattern;
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildWordNow(false);
    });
  });

  // Sliders & Dropdowns (coalesce rapid slider drag frames into one undo step on release/pause!)
  const bindSlider = (id, prop, reframe = false) => {
    const el = document.getElementById(id);
    el.addEventListener('input', (e) => {
      state.cfg[prop] = Number(e.target.value);
      if (prop === 'borderRaiseMm' && state.cfg.textureRaiseMm > state.cfg.borderRaiseMm - 0.2) {
        state.cfg.textureRaiseMm = Math.max(0.15, Number((state.cfg.borderRaiseMm - 0.25).toFixed(2)));
      }
      if (prop === 'textureRaiseMm' && state.cfg.textureRaiseMm > state.cfg.borderRaiseMm - 0.2) {
        state.cfg.borderRaiseMm = Number((state.cfg.textureRaiseMm + 0.25).toFixed(2));
      }
      syncUIFromState();
      scheduleRebuild(30, reframe);
      scheduleHistoryCommit(340);
    });
    el.addEventListener('change', () => {
      pushHistorySnapshotNow();
    });
  };

  bindSlider('inp-letterHeight', 'letterHeightMm', false);
  bindSlider('inp-strokeExpand', 'strokeExpandMm', false);
  bindSlider('inp-letterOverlap', 'letterOverlapMm', false);
  bindSlider('inp-dotOverlap', 'dotOverlapMm', false);
  bindSlider('inp-effectAmount', 'effectAmount', false);
  bindSlider('inp-rowOverlap', 'rowOverlapMm', false);
  bindSlider('inp-borderWidth', 'borderWidthMm', false);
  bindSlider('inp-baseHeight', 'baseHeightMm', false);
  bindSlider('inp-borderRaise', 'borderRaiseMm', false);
  bindSlider('inp-textureRaise', 'textureRaiseMm', false);
  bindSlider('inp-patternPitch', 'patternPitchMm', false);
  bindSlider('inp-patternAngle', 'patternAngleDeg', false);

  const bindSelect = (id, prop, reframe = false) => {
    document.getElementById(id).addEventListener('change', (e) => {
      flushPendingHistoryBeforeDiscreteChange();
      state.cfg[prop] = e.target.value;
      syncUIFromState();
      pushHistorySnapshotNow();
      rebuildWordNow(reframe);
    });
  };

  bindSelect('selArrangement', 'arrangement', false);
  bindSelect('selRowAlign', 'rowAlign', false);
  bindSelect('selBorderOverlap', 'borderOverlapMode', false);
  bindSelect('selHangingLoop', 'hangingLoop', false);

  // Reset Customization Defaults (preserve current camera orientation!)
  document.getElementById('btnResetAll').addEventListener('click', () => {
    flushPendingHistoryBeforeDiscreteChange();
    const keepCase = state.cfg.textCase;
    state.cfg = createDefaultConfig();
    state.cfg.textCase = keepCase;
    syncUIFromState();
    pushHistorySnapshotNow();
    rebuildWordNow(false);
    showToast('Reset arrangement, border & texture settings to defaults');
  });

  // Exports
  document.getElementById('btnExportStl').addEventListener('click', exportSingleWordSTL);
  document.getElementById('btnExportZip').addEventListener('click', exportMultiColorZip);
}

/* ============================================================================
 * Boot Application
 * ============================================================================ */

(async function init() {
  try {
    initScene();
    const { loadedFromShareUrl, invalidShareUrl } = hydrateStateFromUrlAndStorage();
    plateGroup.visible = state.showBuildPlate;
    applyMaterialPalette();
    bindEvents();
    syncUIFromState();
    onWindowResize();
    introModalController?.maybeOpenOnFirstVisit();
    showToast('Loading 3D-print font & generating word...', 3000);
    await rebuildWordNow(true);
    if (loadedFromShareUrl) {
      showToast('🔗 Loaded shared design configuration!');
    } else if (invalidShareUrl) {
      showToast('Could not read share link — loaded saved configuration.', 3500);
    } else {
      showToast('Ready! Type any word or phrase to generate a single flat 3D print.');
    }
  } catch (err) {
    console.error(err);
    showToast(`Initialization error: ${err.message}`, 6000);
  }
})();
