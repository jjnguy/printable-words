const svgMemoryCache = new Map();
const emojiSlugCache = new Map();

export function registerEmojiSlug(grapheme, slug) {
  if (!grapheme || !slug) return;
  const cand0 = graphemeToTwemojiHexCandidates(grapheme)[0];
  if (cand0) emojiSlugCache.set(cand0, slug);
}

export function getEmojiFilenameSlug(grapheme) {
  const cand0 = graphemeToTwemojiHexCandidates(grapheme)[0];
  if (!cand0) return 'emoji';
  if (emojiSlugCache.has(cand0)) return emojiSlugCache.get(cand0);
  const common = {
    '2764': 'heart', '2665': 'heart', '1f496': 'heart', '1f497': 'heart',
    '2b50': 'star', '1f31f': 'star', '2728': 'sparkles', '1f60a': 'smile',
    '1f60d': 'heart_eyes', '1f60e': 'cool', '1f43e': 'paw', '1f451': 'crown',
    '26a1': 'bolt', '1f338': 'flower', '1f319': 'moon', '2601': 'cloud',
    '1f340': 'clover', '1f3b5': 'music', '1f525': 'flame', '1f48e': 'gem',
    '2600': 'sun', '1f996': 'trex', '1f355': 'pizza', '1f680': 'rocket'
  };
  return common[cand0] || `e_${cand0.replace(/-/g, '_')}`;
}

export function isEmojiGrapheme(grapheme) {
  if (!grapheme || /^\s+$/u.test(grapheme)) return false;
  if (/\u20E3/u.test(grapheme) || /[\u{1F1E6}-\u{1F1FF}]/u.test(grapheme)) return true;
  if (Array.from(grapheme).every((c) => c.codePointAt(0) <= 0x7f)) return false;
  return (
    /\p{Extended_Pictographic}/u.test(grapheme) ||
    /[\u2600-\u27BF\u{1F000}-\u{1FAFF}\u2300-\u23FF\u2B50\u2B55]/u.test(grapheme)
  );
}

export function graphemeToTwemojiHexCandidates(grapheme) {
  if (!grapheme) return [];
  const codepoints = Array.from(grapheme, (c) => c.codePointAt(0));
  const hasZwj = codepoints.includes(0x200d);
  const toHex = (arr) => arr.map((cp) => cp.toString(16).toLowerCase()).join('-');
  const candidates = [];

  // 1. Twemoji standard rule: strip FE0F/FE0E when no ZWJ; keep FE0F when ZWJ is present
  const primary = hasZwj
    ? codepoints.filter((cp) => cp !== 0xfe0e)
    : codepoints.filter((cp) => cp !== 0xfe0f && cp !== 0xfe0e);
  if (primary.length) candidates.push(toHex(primary));

  // 2. All variation selectors stripped unconditionally
  const noVs = codepoints.filter((cp) => cp !== 0xfe0f && cp !== 0xfe0e);
  if (noVs.length) candidates.push(toHex(noVs));

  // 3. Skin-tone stripped base geometry fallback (3D prints are monochrome geometry)
  const noSkin = primary.filter((cp) => cp < 0x1f3fb || cp > 0x1f3ff);
  if (noSkin.length) candidates.push(toHex(noSkin));

  const noSkinNoVs = noVs.filter((cp) => cp < 0x1f3fb || cp > 0x1f3ff);
  if (noSkinNoVs.length) candidates.push(toHex(noSkinNoVs));

  // 4. Exact raw codepoint sequence
  candidates.push(toHex(codepoints));

  return [...new Set(candidates.filter(Boolean))];
}

export function getTwemojiSvgUrl(grapheme) {
  const candidates = graphemeToTwemojiHexCandidates(grapheme);
  return candidates.length
    ? `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/${candidates[0]}.svg`
    : null;
}

function safeSessionGet(key) {
  try {
    return window.sessionStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

function safeSessionSet(key, val) {
  try {
    window.sessionStorage.setItem(key, val);
  } catch (_) {}
}

export function getCachedEmojiSvg(grapheme) {
  const cands = graphemeToTwemojiHexCandidates(grapheme);
  if (!cands.length) return null;
  const key = cands[0];
  if (svgMemoryCache.has(key)) return svgMemoryCache.get(key);

  const cached = safeSessionGet('pws_twemoji_' + key);
  if (cached) {
    svgMemoryCache.set(key, cached);
    return cached;
  }
  return null;
}

export async function ensureEmojisLoaded(
  text,
  splitGraphemesFn = (t) => Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(t), (s) => s.segment)
) {
  if (!text) return;
  const graphemes = splitGraphemesFn(text);
  const toFetch = [];
  const seenKeys = new Set();

  for (const g of graphemes) {
    if (!isEmojiGrapheme(g)) continue;
    const cands = graphemeToTwemojiHexCandidates(g);
    if (!cands.length) continue;
    const key = cands[0];
    if (seenKeys.has(key) || svgMemoryCache.has(key)) continue;
    const fromSession = safeSessionGet('pws_twemoji_' + key);
    if (fromSession) {
      svgMemoryCache.set(key, fromSession);
      continue;
    }
    seenKeys.add(key);
    toFetch.push({ key, cands });
  }

  if (!toFetch.length) return;

  await Promise.all(
    toFetch.map(async ({ key, cands }) => {
      const urls = [
        ...cands.map((c) => `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/${c}.svg`),
        `https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/svg/${cands[0]}.svg`
      ];
      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (res.ok) {
            const svgText = await res.text();
            if (svgText && svgText.includes('<svg')) {
              svgMemoryCache.set(key, svgText);
              safeSessionSet('pws_twemoji_' + key, svgText);
              return;
            }
          }
        } catch (_) {}
      }
      svgMemoryCache.set(key, null);
    })
  );
}
