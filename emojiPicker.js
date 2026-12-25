import { getTwemojiSvgUrl, registerEmojiSlug } from './emojiResolver.js?v=7';

const CATALOG_URL = 'https://cdn.jsdelivr.net/npm/unicode-emoji-json@0.6.0/data-by-group.json';
const RECENT_KEY = 'printable_words_recent_emojis_v1';

const CATEGORIES = [
  { slug: 'recent', label: 'Recent', icon: '🕒' },
  { slug: 'Smileys & Emotion', label: 'Smileys', icon: '😀' },
  { slug: 'People & Body', label: 'People', icon: '👋' },
  { slug: 'Animals & Nature', label: 'Animals', icon: '🐶' },
  { slug: 'Food & Drink', label: 'Food', icon: '🍕' },
  { slug: 'Travel & Places', label: 'Travel', icon: '🚀' },
  { slug: 'Activities', label: 'Activities', icon: '⚽' },
  { slug: 'Objects', label: 'Objects', icon: '💡' },
  { slug: 'Symbols', label: 'Symbols', icon: '❤️' },
  { slug: 'Flags', label: 'Flags', icon: '🏁' }
];

export function initEmojiPicker({
  dialogEl,
  openBtnEls,
  closeBtnEl,
  searchInputEl,
  catBarEl,
  gridEl,
  statusEl,
  onSelectEmoji
}) {
  let groupsByName = null;
  let allEmojisFlat = [];
  let loadPromise = null;
  let activeCat = 'Smileys & Emotion';

  function loadRecents() {
    try {
      const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw
        .map((it) => (typeof it === 'string' ? { emoji: it, name: it, slug: '' } : it))
        .filter((it) => it && typeof it.emoji === 'string');
    } catch (_) {
      return [];
    }
  }

  function saveRecent(item) {
    const recents = loadRecents().filter((r) => r.emoji !== item.emoji);
    recents.unshift({ emoji: item.emoji, name: item.name || item.emoji, slug: item.slug || '' });
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(recents.slice(0, 32)));
    } catch (_) {}
  }

  async function ensureCatalogLoaded() {
    if (groupsByName) return;
    if (!loadPromise) {
      statusEl.textContent = 'Loading full Unicode emoji catalog...';
      loadPromise = fetch(CATALOG_URL)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          const map = {};
          const flat = [];
          if (Array.isArray(data)) {
            for (const grp of data) {
              const list = Array.isArray(grp.emojis) ? grp.emojis : [];
              map[grp.name] = list;
              flat.push(...list);
            }
          } else if (data && typeof data === 'object') {
            for (const [name, list] of Object.entries(data)) {
              if (Array.isArray(list)) {
                map[name] = list;
                flat.push(...list);
              }
            }
          }
          for (const item of flat) {
            registerEmojiSlug(item.emoji, item.slug);
          }
          groupsByName = map;
          allEmojisFlat = flat;
        })
        .catch((err) => {
          loadPromise = null;
          throw err;
        });
    }
    return loadPromise;
  }

  function renderTabs() {
    catBarEl.innerHTML = CATEGORIES.map((c) => {
      const isAct = c.slug === activeCat && !searchInputEl.value.trim();
      return `<button type="button" class="ep-cat-btn${isAct ? ' active' : ''}" data-cat="${c.slug}" title="${c.label}">
        <span class="ep-cat-ico">${c.icon}</span>
        <span class="ep-cat-lbl">${c.label}</span>
      </button>`;
    }).join('');
  }

  function renderGrid() {
    if (!groupsByName) return;
    const query = searchInputEl.value.trim().toLowerCase();
    renderTabs();

    let items = [];
    let label = '';

    if (query) {
      items = allEmojisFlat.filter((it) => {
        const nm = (it.name || '').toLowerCase();
        const sl = (it.slug || '').replace(/_/g, ' ').toLowerCase();
        return nm.includes(query) || sl.includes(query) || it.emoji === query;
      });
      label = `${items.length} match${items.length === 1 ? '' : 'es'} for "${query}" · Shift+Click inserts multiple`;
    } else if (activeCat === 'recent') {
      items = loadRecents();
      label = items.length
        ? `${items.length} recently used · Shift+Click inserts multiple`
        : 'No recent emojis yet — pick any emoji below!';
      if (!items.length) {
        items = groupsByName['Smileys & Emotion'] || [];
      }
    } else {
      items = groupsByName[activeCat] || [];
      label = `${activeCat} (${items.length}) · Click to insert · Shift+Click keeps picker open`;
    }

    const esc = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const shown = items.slice(0, 280);
    gridEl.innerHTML = shown
      .map((it) => {
        const safeName = esc(it.name || it.emoji);
        const safeSlug = esc(it.slug || '');
        const safeEmoji = esc(it.emoji);
        const url = getTwemojiSvgUrl(it.emoji);
        const inner = url
          ? `<img class="ep-img" loading="lazy" decoding="async" src="${url}" alt="${safeEmoji}" />`
          : `<span>${safeEmoji}</span>`;
        return `<button type="button" class="ep-tile" data-emoji="${safeEmoji}" data-name="${safeName}" data-slug="${safeSlug}" title="${safeName}">${inner}</button>`;
      })
      .join('');

    // Graceful fallback if any individual Twemoji thumbnail 404s
    gridEl.querySelectorAll('img.ep-img').forEach((img) => {
      img.addEventListener(
        'error',
        () => {
          const span = document.createElement('span');
          span.textContent = img.alt;
          img.replaceWith(span);
        },
        { once: true }
      );
    });

    gridEl.scrollTop = 0;
    statusEl.textContent = label;
  }

  async function openPicker() {
    if (!dialogEl.open) dialogEl.showModal();
    renderTabs();
    searchInputEl.focus();
    searchInputEl.select();
    try {
      await ensureCatalogLoaded();
      const recents = loadRecents();
      if (recents.length > 0 && !groupsByName[activeCat]) {
        activeCat = 'recent';
      }
      renderGrid();
    } catch (err) {
      statusEl.textContent = `Could not load emoji catalog: ${err.message}`;
    }
  }

  openBtnEls.forEach((btn) => {
    if (btn) btn.addEventListener('click', openPicker);
  });

  if (closeBtnEl) {
    closeBtnEl.addEventListener('click', () => dialogEl.close());
  }

  dialogEl.addEventListener('click', (e) => {
    if (e.target === dialogEl) dialogEl.close();
  });

  searchInputEl.addEventListener('input', () => {
    renderGrid();
  });

  catBarEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.ep-cat-btn');
    if (!btn) return;
    activeCat = btn.dataset.cat;
    searchInputEl.value = '';
    renderGrid();
  });

  gridEl.addEventListener('click', (e) => {
    const tile = e.target.closest('.ep-tile');
    if (!tile) return;
    const item = {
      emoji: tile.dataset.emoji,
      name: tile.dataset.name,
      slug: tile.dataset.slug
    };
    saveRecent(item);
    onSelectEmoji(item.emoji);
    if (e.shiftKey) {
      statusEl.textContent = `Inserted ${item.emoji} (${item.name}) — Shift+Click to keep adding!`;
    } else {
      dialogEl.close();
    }
  });
}
