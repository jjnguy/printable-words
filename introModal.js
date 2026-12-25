const STORAGE_KEY_INTRO_SEEN = 'printable_words_intro_seen_v1';

export const INTRO_EXAMPLES = [
  {
    id: 'script-keychain',
    title: 'Script Keychain Tag',
    preview: 'love❤️',
    meta: 'Pacifico · Ripples · Left Keyring Loop',
    badge: 'Keychain',
    viewMode: 'studio',
    snapshot: {
      text: 'love❤️',
      activeFontKey: 'pacifico',
      palette: 'terracotta',
      cfg: {
        letterHeightMm: 36,
        strokeExpandMm: 0.1,
        arrangement: 'auto',
        letterOverlapMm: 1.5,
        dotOverlapMm: 1.2,
        effectAmount: 5.0,
        rowOverlapMm: 1.4,
        rowAlign: 'center',
        borderOverlapMode: 'left_over_right',
        hangingLoop: 'left_tab',
        borderWidthMm: 1.15,
        baseHeightMm: 2.4,
        borderRaiseMm: 1.4,
        pattern: 'concentric',
        textureRaiseMm: 0.55,
        patternPitchMm: 2.6,
        patternAngleDeg: 35,
        textCase: 'asis',
        emojiStyle: 'detailed'
      }
    }
  },
  {
    id: 'arched-dino',
    title: 'Arched Wall Sign',
    preview: 'roar🦖',
    meta: 'Ultra Slab · Curved Arc · Honeycomb · Dual Eyelets',
    badge: 'Wall Sign',
    viewMode: 'studio',
    snapshot: {
      text: 'roar🦖',
      activeFontKey: 'ultra',
      palette: 'sage',
      cfg: {
        letterHeightMm: 42,
        strokeExpandMm: 0.0,
        arrangement: 'arc',
        letterOverlapMm: 1.5,
        dotOverlapMm: 1.2,
        effectAmount: 7.5,
        rowOverlapMm: 1.4,
        rowAlign: 'center',
        borderOverlapMode: 'left_over_right',
        hangingLoop: 'dual_top',
        borderWidthMm: 1.25,
        baseHeightMm: 2.6,
        borderRaiseMm: 1.5,
        pattern: 'honeycomb',
        textureRaiseMm: 0.55,
        patternPitchMm: 3.4,
        patternAngleDeg: 0,
        textCase: 'asis',
        emojiStyle: 'detailed'
      }
    }
  },
  {
    id: 'bounced-plaque',
    title: 'Bounced Color-Swap Plaque',
    preview: 'stay cool😎',
    meta: 'Bungee Caps · Playful Bounce · Diamonds · Color-Swap',
    badge: 'Multi-Color',
    viewMode: 'layers',
    snapshot: {
      text: 'stay\ncool😎',
      activeFontKey: 'bungee',
      palette: 'obsidian',
      cfg: {
        letterHeightMm: 36,
        strokeExpandMm: 0.0,
        arrangement: 'bounce',
        letterOverlapMm: 1.6,
        dotOverlapMm: 1.2,
        effectAmount: 6.5,
        rowOverlapMm: 1.8,
        rowAlign: 'stagger',
        borderOverlapMode: 'right_over_left',
        hangingLoop: 'none',
        borderWidthMm: 1.25,
        baseHeightMm: 2.4,
        borderRaiseMm: 1.4,
        pattern: 'diamonds',
        textureRaiseMm: 0.55,
        patternPitchMm: 3.2,
        patternAngleDeg: 45,
        textCase: 'asis',
        emojiStyle: 'detailed'
      }
    }
  }
];

export function initIntroModal({ dialogEl, openBtnEl, closeBtnEls, examplesContainerEl, buildExampleHref, onSelectExample }) {
  if (!dialogEl) {
    return {
      open() {},
      maybeOpenOnFirstVisit() {}
    };
  }

  function hasSeenIntro() {
    try {
      return window.localStorage.getItem(STORAGE_KEY_INTRO_SEEN) === '1';
    } catch (e) {
      return false;
    }
  }

  function markIntroSeen() {
    try {
      window.localStorage.setItem(STORAGE_KEY_INTRO_SEEN, '1');
    } catch (e) {}
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function renderExamples() {
    if (!examplesContainerEl) return;

    examplesContainerEl.innerHTML = INTRO_EXAMPLES.map(ex => {
      const href = typeof buildExampleHref === 'function' ? buildExampleHref(ex) : '#';
      return `
        <a class="intro-ex-card" href="${escapeHtml(href)}" data-example-id="${escapeHtml(ex.id)}">
          <div class="intro-ex-top">
            <span class="intro-ex-badge">${escapeHtml(ex.badge)}</span>
            <span class="intro-ex-arrow" aria-hidden="true">↗</span>
          </div>
          <div class="intro-ex-preview">${escapeHtml(ex.preview)}</div>
          <div class="intro-ex-title">${escapeHtml(ex.title)}</div>
          <div class="intro-ex-meta">${escapeHtml(ex.meta)}</div>
        </a>
      `;
    }).join('');
  }

  function open() {
    if (!dialogEl.open) dialogEl.showModal();
  }

  function close() {
    if (dialogEl.open) dialogEl.close();
  }

  renderExamples();

  if (examplesContainerEl) {
    examplesContainerEl.addEventListener('click', e => {
      const card = e.target.closest('.intro-ex-card');
      if (!card) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;

      const exampleId = card.dataset.exampleId;
      const example = INTRO_EXAMPLES.find(ex => ex.id === exampleId);
      if (example) {
        e.preventDefault();
        markIntroSeen();
        close();
        if (typeof onSelectExample === 'function') onSelectExample(example);
      }
    });
  }

  if (openBtnEl) {
    openBtnEl.addEventListener('click', open);
  }

  if (closeBtnEls) {
    const closeBtnArray = Array.isArray(closeBtnEls) ? closeBtnEls : Array.from(closeBtnEls);
    closeBtnArray.forEach(btn => {
      btn.addEventListener('click', close);
    });
  }

  dialogEl.addEventListener('click', e => {
    if (e.target === dialogEl && dialogEl.open) close();
  });

  dialogEl.addEventListener('close', markIntroSeen);

  return {
    open,
    maybeOpenOnFirstVisit() {
      if (!hasSeenIntro()) open();
    }
  };
}