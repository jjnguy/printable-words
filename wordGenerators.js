import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CLIPPER_SCALE = 1000; // 1 micron integer precision in ClipperLib

/**
 * Normalizes any BufferGeometry so it is non-indexed and has clean position + normal attributes.
 */
export function cleanGeo(geo) {
  if (!geo) return null;
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal') {
      g.deleteAttribute(key);
    }
  }
  g.computeVertexNormals();
  return g;
}

/* ============================================================================
 * 2D Polygon & Clipper Utilities (Units: mm in float, microns in Clipper)
 * ============================================================================ */

function toClipperPath(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const X = Math.round(pts[i].x * CLIPPER_SCALE);
    const Y = Math.round(pts[i].y * CLIPPER_SCALE);
    if (out.length === 0 || out[out.length - 1].X !== X || out[out.length - 1].Y !== Y) {
      out.push({ X, Y });
    }
  }
  if (out.length > 1 && out[0].X === out[out.length - 1].X && out[0].Y === out[out.length - 1].Y) {
    out.pop();
  }
  return out;
}

function toClipperPaths(polys) {
  const out = [];
  for (const p of polys) {
    const cp = toClipperPath(p);
    if (cp.length >= 3) out.push(cp);
  }
  return out;
}

function fromClipperPath(cPath) {
  const pts = [];
  for (let i = 0; i < cPath.length; i++) {
    pts.push({
      x: cPath[i].X / CLIPPER_SCALE,
      y: cPath[i].Y / CLIPPER_SCALE
    });
  }
  return cleanContour2D(pts, 0.012);
}

function signedArea2D(pts) {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function pointToSegmentDist2D(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-10) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

/**
 * Removes duplicate consecutive vertices and collinear redundant vertices along straight walls
 * using anchored cumulative chord-deviation checking so curved loops ('o', 'u', 'e', 's')
 * NEVER drift by more than `chordTol` (6 microns) or collapse across curves.
 */
function cleanContour2D(pts, minDist = 0.005, chordTol = 0.006) {
  if (!pts || pts.length < 3) return [];
  const dedup = [];
  const minDistSq = minDist * minDist;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (dedup.length === 0) {
      dedup.push(p);
    } else {
      const prev = dedup[dedup.length - 1];
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      if (dx * dx + dy * dy >= minDistSq) {
        dedup.push(p);
      }
    }
  }
  while (dedup.length > 1) {
    const first = dedup[0];
    const last = dedup[dedup.length - 1];
    const dx = first.x - last.x;
    const dy = first.y - last.y;
    if (dx * dx + dy * dy < minDistSq) dedup.pop();
    else break;
  }
  if (dedup.length < 3) return [];

  const kept = [dedup[0]];
  let skipped = [];
  const m = dedup.length;
  for (let i = 1; i < m; i++) {
    const anchor = kept[kept.length - 1];
    const curr = dedup[i];
    const next = dedup[(i + 1) % m];

    const vx1 = curr.x - anchor.x;
    const vy1 = curr.y - anchor.y;
    const vx2 = next.x - curr.x;
    const vy2 = next.y - curr.y;

    let canSkip =
      (vx1 * vx2 + vy1 * vy2) > 0 &&
      pointToSegmentDist2D(curr, anchor, next) <= chordTol;

    if (canSkip && skipped.length > 0) {
      for (let s = 0; s < skipped.length; s++) {
        if (pointToSegmentDist2D(skipped[s], anchor, next) > chordTol) {
          canSkip = false;
          break;
        }
      }
    }

    if (canSkip && (kept.length + (m - 1 - i)) >= 3) {
      skipped.push(curr);
    } else {
      kept.push(curr);
      skipped = [];
    }
  }
  return kept.length >= 3 ? kept : dedup;
}

function clipperExecuteTree(clipType, subjPaths, clipPaths = null, fillType = null) {
  const CL = window.ClipperLib;
  const ft = fillType !== null ? fillType : CL.PolyFillType.pftNonZero;
  const c = new CL.Clipper();
  if (subjPaths && subjPaths.length) {
    c.AddPaths(subjPaths, CL.PolyType.ptSubject, true);
  }
  if (clipPaths && clipPaths.length) {
    c.AddPaths(clipPaths, CL.PolyType.ptClip, true);
  }
  const tree = new CL.PolyTree();
  c.Execute(clipType, tree, ft, ft);
  return tree;
}

function clipperExecutePaths(clipType, subjPaths, clipPaths = null, fillType = null) {
  const CL = window.ClipperLib;
  if (!subjPaths || subjPaths.length === 0) {
    if (clipType === CL.ClipType.ctUnion && clipPaths && clipPaths.length) {
      return clipperExecutePaths(CL.ClipType.ctUnion, clipPaths, null, fillType);
    }
    return [];
  }
  if ((clipType === CL.ClipType.ctDifference || clipType === CL.ClipType.ctUnion) && (!clipPaths || clipPaths.length === 0)) {
    if (clipType === CL.ClipType.ctDifference) return subjPaths;
  }
  if (clipType === CL.ClipType.ctIntersection && (!clipPaths || clipPaths.length === 0)) {
    return [];
  }
  const ft = fillType !== null ? fillType : CL.PolyFillType.pftNonZero;
  const c = new CL.Clipper();
  c.AddPaths(subjPaths, CL.PolyType.ptSubject, true);
  if (clipPaths && clipPaths.length) {
    c.AddPaths(clipPaths, CL.PolyType.ptClip, true);
  }
  const out = new CL.Paths();
  c.Execute(clipType, out, ft, ft);
  return out;
}

function clipperOffsetPaths(cPaths, deltaMm, joinType = null, miterLimit = 2.25) {
  const CL = window.ClipperLib;
  if (!cPaths || cPaths.length === 0) return [];
  if (Math.abs(deltaMm) < 1e-4) return cPaths;
  // Normalize input winding so outer contours have positive area and holes have negative area
  const normInput = clipperExecutePaths(CL.ClipType.ctUnion, cPaths, null, CL.PolyFillType.pftNonZero);
  if (!normInput.length) return [];
  const jt = joinType !== null ? joinType : (deltaMm > 0 ? CL.JoinType.jtRound : CL.JoinType.jtMiter);
  const co = new CL.ClipperOffset(miterLimit, 0.04 * CLIPPER_SCALE);
  co.AddPaths(normInput, jt, CL.EndType.etClosedPolygon);
  const res = new CL.Paths();
  co.Execute(res, deltaMm * CLIPPER_SCALE);
  // Use pftPositive so an expanded negative-winding hole NEVER inverts into positive solid!
  return clipperExecutePaths(CL.ClipType.ctUnion, res, null, CL.PolyFillType.pftPositive);
}

/**
 * Extracts solid islands from a Clipper PolyTree.
 * Each solid island is represented as { cPaths: [outerPath, ...holePaths], outerPts, holesPts, area, bbox }.
 * Handles nested islands inside holes recursively.
 */
function extractIslandsFromPolyTree(polyTree) {
  const CL = window.ClipperLib;
  const islands = [];

  function visitOuterNode(outerNode) {
    const outerCPath = outerNode.Contour();
    if (!outerCPath || outerCPath.length < 3) return;
    const outerPts = fromClipperPath(outerCPath);
    if (outerPts.length < 3) return;

    const cPaths = [outerCPath];
    const holesPts = [];
    let netArea = Math.abs(CL.Clipper.Area(outerCPath)) / (CLIPPER_SCALE * CLIPPER_SCALE);

    const holeNodes = outerNode.Childs();
    for (let i = 0; i < holeNodes.length; i++) {
      const hNode = holeNodes[i];
      const hCPath = hNode.Contour();
      if (hCPath && hCPath.length >= 3) {
        cPaths.push(hCPath);
        const hPts = fromClipperPath(hCPath);
        if (hPts.length >= 3) holesPts.push(hPts);
        netArea -= Math.abs(CL.Clipper.Area(hCPath)) / (CLIPPER_SCALE * CLIPPER_SCALE);
      }
      // Nested outer islands inside this hole (e.g. '@', bullseyes)
      const nestedOuters = hNode.Childs();
      for (let j = 0; j < nestedOuters.length; j++) {
        visitOuterNode(nestedOuters[j]);
      }
    }

    islands.push({
      cPaths,
      outerPts,
      holesPts,
      area: Math.max(0.001, netArea),
      bbox: computePointsBBox(outerPts)
    });
  }

  const topNodes = polyTree.Childs();
  for (let i = 0; i < topNodes.length; i++) {
    visitOuterNode(topNodes[i]);
  }
  return islands;
}

function computePointsBBox(pts) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5
  };
}

function computeCPathsBBox(cPaths) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let p = 0; p < cPaths.length; p++) {
    const path = cPaths[p];
    for (let i = 0; i < path.length; i++) {
      const x = path[i].X / CLIPPER_SCALE;
      const y = path[i].Y / CLIPPER_SCALE;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5
  };
}

function translateCPaths(cPaths, dxMm, dyMm) {
  const dX = Math.round(dxMm * CLIPPER_SCALE);
  const dY = Math.round(dyMm * CLIPPER_SCALE);
  return cPaths.map((path) => path.map((pt) => ({ X: pt.X + dX, Y: pt.Y + dY })));
}

function transformCPaths(cPaths, angleRad, pivotXMm, pivotYMm, dxMm = 0, dyMm = 0) {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const px = pivotXMm * CLIPPER_SCALE;
  const py = pivotYMm * CLIPPER_SCALE;
  const tx = dxMm * CLIPPER_SCALE;
  const ty = dyMm * CLIPPER_SCALE;
  return cPaths.map((path) =>
    path.map((pt) => {
      const rx = pt.X - px;
      const ry = pt.Y - py;
      return {
        X: Math.round(px + rx * cos - ry * sin + tx),
        Y: Math.round(py + rx * sin + ry * cos + ty)
      };
    })
  );
}

/* ============================================================================
 * Scanline Silhouette Contact & Closest-Approach Solvers
 * ============================================================================ */

/**
 * Samples horizontal scanlines across polygon edges (excluding hole interiors on outer boundaries,
 * though outer boundary extremes are sufficient for horizontal/vertical envelope contact!).
 * Returns Map<binIndex, { min, max }>.
 */
function buildHorizontalScanEnvelope(cPaths, binSizeMm = 0.2) {
  const env = new Map();
  const invBin = 1 / (binSizeMm * CLIPPER_SCALE);

  const recordPoint = (yScaled, xMm) => {
    const bin = Math.floor(yScaled * invBin);
    for (let b = bin - 1; b <= bin + 1; b++) {
      let rec = env.get(b);
      if (!rec) {
        env.set(b, { min: xMm, max: xMm });
      } else {
        if (xMm < rec.min) rec.min = xMm;
        if (xMm > rec.max) rec.max = xMm;
      }
    }
  };

  for (const path of cPaths) {
    const n = path.length;
    for (let i = 0; i < n; i++) {
      const a = path[i];
      const b = path[(i + 1) % n];
      const dy = Math.abs(b.Y - a.Y);
      const steps = Math.max(1, Math.ceil(dy * invBin));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const yS = a.Y + (b.Y - a.Y) * t;
        const xMm = (a.X + (b.X - a.X) * t) / CLIPPER_SCALE;
        recordPoint(yS, xMm);
      }
    }
  }
  return env;
}

function buildVerticalScanEnvelope(cPaths, binSizeMm = 0.2) {
  const env = new Map();
  const invBin = 1 / (binSizeMm * CLIPPER_SCALE);

  const recordPoint = (xScaled, yMm) => {
    const bin = Math.floor(xScaled * invBin);
    for (let b = bin - 1; b <= bin + 1; b++) {
      let rec = env.get(b);
      if (!rec) {
        env.set(b, { min: yMm, max: yMm });
      } else {
        if (yMm < rec.min) rec.min = yMm;
        if (yMm > rec.max) rec.max = yMm;
      }
    }
  };

  for (const path of cPaths) {
    const n = path.length;
    for (let i = 0; i < n; i++) {
      const a = path[i];
      const b = path[(i + 1) % n];
      const dx = Math.abs(b.X - a.X);
      const steps = Math.max(1, Math.ceil(dx * invBin));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const xS = a.X + (b.X - a.X) * t;
        const yMm = (a.Y + (b.Y - a.Y) * t) / CLIPPER_SCALE;
        recordPoint(xS, yMm);
      }
    }
  }
  return env;
}

/**
 * Finds the shortest vector FROM boundary of `movingPaths` TO boundary of `targetPaths`.
 */
function findShortestBridgeVector(targetPaths, movingPaths) {
  const sampleBoundary = (cPaths, stepMm = 0.6) => {
    const pts = [];
    const stepS = stepMm * CLIPPER_SCALE;
    for (const path of cPaths) {
      for (let i = 0; i < path.length; i++) {
        const a = path[i];
        const b = path[(i + 1) % path.length];
        const len = Math.hypot(b.X - a.X, b.Y - a.Y);
        const steps = Math.max(1, Math.ceil(len / stepS));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          pts.push({
            x: (a.X + (b.X - a.X) * t) / CLIPPER_SCALE,
            y: (a.Y + (b.Y - a.Y) * t) / CLIPPER_SCALE
          });
        }
      }
    }
    return pts;
  };

  const tPts = sampleBoundary(targetPaths);
  const mPts = sampleBoundary(movingPaths);
  let bestDistSq = Infinity;
  let bestDx = 0;
  let bestDy = 0;

  for (let i = 0; i < mPts.length; i++) {
    const mp = mPts[i];
    for (let j = 0; j < tPts.length; j++) {
      const tp = tPts[j];
      const dx = tp.x - mp.x;
      const dy = tp.y - mp.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }
  return { dx: bestDx, dy: bestDy, dist: Math.sqrt(bestDistSq) };
}

/* ============================================================================
 * Font Parsing & Per-Glyph Island Merging ('i', 'j', '!', '?', accents, etc.)
 * ============================================================================ */

function sampleQuadratic(p0, p1, p2, segs = 12, out) {
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y
    });
  }
}

function sampleCubic(p0, p1, p2, p3, segs = 16, out) {
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    out.push({
      x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
      y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y
    });
  }
}

/* ============================================================================
 * Built-In 3D-Printable Vector Emoji Shapes & Unicode Grapheme Splitter
 * ============================================================================ */

export function splitGraphemes(str) {
  if (!str) return [];
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const seg = new Intl.Segmenter('en', { granularity: 'grapheme' });
    return Array.from(seg.segment(str), (s) => s.segment);
  }
  return Array.from(str.replace(/[\uFE0E\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]/gu, ''));
}

function normalizeEmojiKey(grapheme) {
  const stripped = (grapheme || '').replace(/[\uFE0E\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]/gu, '');
  const map = {
    '❤': 'heart', '♥': 'heart', '♡': 'heart', '💖': 'heart', '💗': 'heart',
    '💓': 'heart', '💕': 'heart', '💘': 'heart', '💝': 'heart', '💞': 'heart',
    '💟': 'heart', '❣': 'heart', '🖤': 'heart', '🤍': 'heart', '💙': 'heart',
    '💚': 'heart', '💛': 'heart', '🧡': 'heart', '💜': 'heart', '🤎': 'heart',
    '🩷': 'heart', '🩵': 'heart', '🩶': 'heart', '🫶': 'heart',
    '⭐': 'star', '★': 'star', '☆': 'star', '🌟': 'star', '🌠': 'star',
    '✨': 'sparkle', '✦': 'sparkle', '✧': 'sparkle', '✴': 'sparkle',
    '😊': 'smiley', '🙂': 'smiley', '😀': 'smiley', '😃': 'smiley',
    '😄': 'smiley', '😁': 'smiley', '☺': 'smiley', '☻': 'smiley',
    '😍': 'heart_eyes', '🥰': 'heart_eyes',
    '🐾': 'paw',
    '👑': 'crown',
    '⚡': 'bolt',
    '🌸': 'flower', '✿': 'flower', '❀': 'flower', '🌼': 'flower', '🌺': 'flower', '🌻': 'flower',
    '🌙': 'moon', '☾': 'moon', '☽': 'moon',
    '☁': 'cloud', '⛅': 'cloud',
    '🍀': 'clover', '☘': 'clover',
    '🎵': 'music', '🎶': 'music', '♪': 'music', '♫': 'music',
    '🔥': 'flame',
    '💎': 'gem', '♦': 'gem', '◆': 'gem',
    '☀': 'sun', '🌞': 'sun'
  };
  return map[stripped] || null;
}

function makeEllipsePts(cx, cy, rx, ry, rotRad = 0, segs = 36) {
  const pts = [];
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    pts.push({
      x: cx + lx * cosR - ly * sinR,
      y: cy + lx * sinR + ly * cosR
    });
  }
  return pts;
}

function makeHeartPts(cx, cyBottom, height) {
  // Smooth 4-cubic-Bezier plump heart normalized to actual height = `height`, bottom tip at (cx, cyBottom)
  const rawPeak = 0.941;
  const s = height / rawPeak;
  const pt = (nx, ny) => ({ x: cx + nx * s, y: cyBottom + ny * s });

  const p0 = pt(0, 0);
  const contours = [p0];
  sampleCubic(p0, pt(0.13, 0.10), pt(0.56, 0.35), pt(0.56, 0.66), 20, contours);
  sampleCubic(pt(0.56, 0.66), pt(0.56, 0.96), pt(0.18, 1.04), pt(0, 0.77), 20, contours);
  sampleCubic(pt(0, 0.77), pt(-0.18, 1.04), pt(-0.56, 0.96), pt(-0.56, 0.66), 20, contours);
  sampleCubic(pt(-0.56, 0.66), pt(-0.56, 0.35), pt(-0.13, 0.10), p0, 20, contours);
  contours.pop();
  return contours;
}

function strokeOpenPolylineRound(pts, radiusMm) {
  const CL = window.ClipperLib;
  const co = new CL.ClipperOffset(2.0, 0.04 * CLIPPER_SCALE);
  co.AddPath(toClipperPath(pts), CL.JoinType.jtRound, CL.EndType.etOpenRound);
  const out = new CL.Paths();
  co.Execute(out, radiusMm * CLIPPER_SCALE);
  return out;
}

function roundSharpCornersCPaths(cPaths, radiusMm) {
  const CL = window.ClipperLib;
  const inset = clipperOffsetPaths(cPaths, -radiusMm, CL.JoinType.jtRound);
  if (!inset.length) return cPaths;
  return clipperOffsetPaths(inset, radiusMm, CL.JoinType.jtRound);
}

/**
 * Generates clean, bold, 3D-printer-optimized Clipper paths in mm (Y-up, resting on y = 0)
 * for supported emojis so they receive raised borders, interior textures, and auto-packing!
 */
function getBuiltinEmojiCPaths(grapheme, capHeightMm) {
  const CL = window.ClipperLib;
  const kind = normalizeEmojiKey(grapheme);
  if (!kind) return null;

  const H = capHeightMm * 0.96;

  if (kind === 'heart') {
    return toClipperPaths([makeHeartPts(0, 0, H)]);
  }

  if (kind === 'star') {
    const outerR = H * 0.54;
    const innerR = H * 0.255;
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? outerR : innerR;
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    let paths = roundSharpCornersCPaths(toClipperPaths([pts]), H * 0.028);
    const box = computeCPathsBBox(paths);
    return translateCPaths(paths, -box.cx, -box.minY);
  }

  if (kind === 'sparkle') {
    const r = H * 0.50;
    const w = H * 0.13;
    const top = { x: 0, y: r };
    const right = { x: r, y: 0 };
    const bot = { x: 0, y: -r };
    const left = { x: -r, y: 0 };
    const pts = [top];
    sampleQuadratic(top, { x: w, y: w }, right, 14, pts);
    sampleQuadratic(right, { x: w, y: -w }, bot, 14, pts);
    sampleQuadratic(bot, { x: -w, y: -w }, left, 14, pts);
    sampleQuadratic(left, { x: -w, y: w }, top, 14, pts);
    pts.pop();
    let paths = roundSharpCornersCPaths(toClipperPaths([pts]), H * 0.022);
    const box = computeCPathsBBox(paths);
    return translateCPaths(paths, -box.cx, -box.minY);
  }

  if (kind === 'smiley' || kind === 'heart_eyes') {
    const R = H * 0.50;
    const cy = R;
    const face = toClipperPaths([makeEllipsePts(0, cy, R, R, 0, 56)]);

    let eyes;
    if (kind === 'heart_eyes') {
      const eyeL = makeHeartPts(-H * 0.175, cy + H * 0.02, H * 0.21);
      const eyeR = makeHeartPts(H * 0.175, cy + H * 0.02, H * 0.21);
      eyes = toClipperPaths([eyeL, eyeR]);
    } else {
      const eyeL = makeEllipsePts(-H * 0.165, cy + H * 0.11, H * 0.068, H * 0.095, 0, 24);
      const eyeR = makeEllipsePts(H * 0.165, cy + H * 0.11, H * 0.068, H * 0.095, 0, 24);
      eyes = toClipperPaths([eyeL, eyeR]);
    }

    const smileArc = [];
    const smileR = H * 0.235;
    const smileCy = cy - H * 0.02;
    for (let i = 0; i <= 18; i++) {
      const a = THREE.MathUtils.degToRad(-148 + (116 * i) / 18);
      smileArc.push({ x: Math.cos(a) * smileR, y: smileCy + Math.sin(a) * smileR });
    }
    const mouth = strokeOpenPolylineRound(smileArc, H * 0.052);
    const cutouts = clipperExecutePaths(CL.ClipType.ctUnion, eyes, mouth);
    return clipperExecutePaths(CL.ClipType.ctDifference, face, cutouts);
  }

  if (kind === 'paw') {
    // Tri-lobed main palm pad + 4 separate oval toe beans (auto-pushed together with border differentiation!)
    const padCenter = toClipperPaths([makeEllipsePts(0, H * 0.27, H * 0.22, H * 0.20, 0, 32)]);
    const padLeft = toClipperPaths([makeEllipsePts(-H * 0.15, H * 0.17, H * 0.175, H * 0.16, 0.25, 28)]);
    const padRight = toClipperPaths([makeEllipsePts(H * 0.15, H * 0.17, H * 0.175, H * 0.16, -0.25, 28)]);
    let palm = clipperExecutePaths(CL.ClipType.ctUnion, padCenter, padLeft);
    palm = clipperExecutePaths(CL.ClipType.ctUnion, palm, padRight);

    const toes = toClipperPaths([
      makeEllipsePts(-H * 0.33, H * 0.56, H * 0.098, H * 0.145, 0.38, 28),
      makeEllipsePts(-H * 0.12, H * 0.74, H * 0.098, H * 0.152, 0.13, 28),
      makeEllipsePts(H * 0.12, H * 0.74, H * 0.098, H * 0.152, -0.13, 28),
      makeEllipsePts(H * 0.33, H * 0.56, H * 0.098, H * 0.145, -0.38, 28)
    ]);
    const all = [...palm, ...toes];
    const box = computeCPathsBBox(all);
    return translateCPaths(all, -box.cx, -box.minY);
  }

  if (kind === 'crown') {
    const body = toClipperPaths([[
      { x: -H * 0.44, y: 0 },
      { x: H * 0.44, y: 0 },
      { x: H * 0.52, y: H * 0.72 },
      { x: H * 0.23, y: H * 0.40 },
      { x: 0, y: H * 0.84 },
      { x: -H * 0.23, y: H * 0.40 },
      { x: -H * 0.52, y: H * 0.72 }
    ]]);
    const tips = toClipperPaths([
      makeEllipsePts(-H * 0.50, H * 0.75, H * 0.088, H * 0.088, 0, 24),
      makeEllipsePts(0, H * 0.88, H * 0.096, H * 0.096, 0, 24),
      makeEllipsePts(H * 0.50, H * 0.75, H * 0.088, H * 0.088, 0, 24)
    ]);
    return clipperExecutePaths(CL.ClipType.ctUnion, body, tips);
  }

  if (kind === 'bolt') {
    const pts = [
      { x: H * 0.08, y: H * 1.02 },
      { x: -H * 0.34, y: H * 0.44 },
      { x: -H * 0.04, y: H * 0.44 },
      { x: -H * 0.14, y: 0 },
      { x: H * 0.34, y: H * 0.58 },
      { x: H * 0.04, y: H * 0.58 }
    ];
    return toClipperPaths([pts]);
  }

  if (kind === 'flower') {
    const cy = H * 0.50;
    const ringR = H * 0.235;
    const petalR = H * 0.245;
    let petals = [];
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 5;
      const p = toClipperPaths([
        makeEllipsePts(Math.cos(a) * ringR, cy + Math.sin(a) * ringR, petalR, petalR, 0, 32)
      ]);
      petals = petals.length ? clipperExecutePaths(CL.ClipType.ctUnion, petals, p) : p;
    }
    const hole = toClipperPaths([makeEllipsePts(0, cy, H * 0.115, H * 0.115, 0, 28)]);
    const res = clipperExecutePaths(CL.ClipType.ctDifference, petals, hole);
    const box = computeCPathsBBox(res);
    return translateCPaths(res, -box.cx, -box.minY);
  }

  if (kind === 'moon') {
    const R = H * 0.50;
    const outer = toClipperPaths([makeEllipsePts(0, R, R, R, 0, 56)]);
    const bite = toClipperPaths([makeEllipsePts(H * 0.21, R + H * 0.06, H * 0.385, H * 0.385, 0, 48)]);
    let crescent = clipperExecutePaths(CL.ClipType.ctDifference, outer, bite);
    crescent = roundSharpCornersCPaths(crescent, H * 0.032);
    const box = computeCPathsBBox(crescent);
    return translateCPaths(crescent, -box.cx, -box.minY);
  }

  if (kind === 'cloud') {
    const base = strokeOpenPolylineRound([{ x: -H * 0.34, y: H * 0.20 }, { x: H * 0.34, y: H * 0.20 }], H * 0.20);
    const puffs = [
      makeEllipsePts(-H * 0.22, H * 0.36, H * 0.23, H * 0.23, 0, 32),
      makeEllipsePts(H * 0.04, H * 0.46, H * 0.27, H * 0.27, 0, 36),
      makeEllipsePts(H * 0.28, H * 0.32, H * 0.21, H * 0.21, 0, 32)
    ];
    let cloud = base;
    for (const pf of puffs) {
      cloud = clipperExecutePaths(CL.ClipType.ctUnion, cloud, toClipperPaths([pf]));
    }
    const box = computeCPathsBBox(cloud);
    return translateCPaths(cloud, -box.cx, -box.minY);
  }

  if (kind === 'clover') {
    const cy = H * 0.56;
    const off = H * 0.185;
    const leafR = H * 0.215;
    let leaves = [];
    for (const [dx, dy] of [[-off, off], [off, off], [-off, -off], [off, -off]]) {
      const lf = toClipperPaths([makeEllipsePts(dx, cy + dy, leafR, leafR, 0, 28)]);
      leaves = leaves.length ? clipperExecutePaths(CL.ClipType.ctUnion, leaves, lf) : lf;
    }
    const stem = strokeOpenPolylineRound([
      { x: 0, y: cy },
      { x: H * 0.03, y: H * 0.24 },
      { x: H * 0.14, y: H * 0.06 }
    ], H * 0.065);
    const clover = clipperExecutePaths(CL.ClipType.ctUnion, leaves, stem);
    const box = computeCPathsBBox(clover);
    return translateCPaths(clover, -box.cx, -box.minY);
  }

  if (kind === 'music') {
    const head1 = toClipperPaths([makeEllipsePts(-H * 0.24, H * 0.16, H * 0.165, H * 0.13, 0.32, 28)]);
    const head2 = toClipperPaths([makeEllipsePts(H * 0.22, H * 0.23, H * 0.165, H * 0.13, 0.32, 28)]);
    const stemW = H * 0.115;
    const stem1 = toClipperPaths([[
      { x: -H * 0.24 + H * 0.14 - stemW, y: H * 0.16 },
      { x: -H * 0.24 + H * 0.14, y: H * 0.16 },
      { x: -H * 0.24 + H * 0.14, y: H * 0.86 },
      { x: -H * 0.24 + H * 0.14 - stemW, y: H * 0.86 }
    ]]);
    const stem2 = toClipperPaths([[
      { x: H * 0.22 + H * 0.14 - stemW, y: H * 0.23 },
      { x: H * 0.22 + H * 0.14, y: H * 0.23 },
      { x: H * 0.22 + H * 0.14, y: H * 0.96 },
      { x: H * 0.22 + H * 0.14 - stemW, y: H * 0.96 }
    ]]);
    const beam = toClipperPaths([[
      { x: -H * 0.24 + H * 0.14 - stemW, y: H * 0.72 },
      { x: H * 0.22 + H * 0.14, y: H * 0.82 },
      { x: H * 0.22 + H * 0.14, y: H * 0.98 },
      { x: -H * 0.24 + H * 0.14 - stemW, y: H * 0.88 }
    ]]);
    let note = clipperExecutePaths(CL.ClipType.ctUnion, head1, head2);
    note = clipperExecutePaths(CL.ClipType.ctUnion, note, stem1);
    note = clipperExecutePaths(CL.ClipType.ctUnion, note, stem2);
    note = clipperExecutePaths(CL.ClipType.ctUnion, note, beam);
    const box = computeCPathsBBox(note);
    return translateCPaths(note, -box.cx, -box.minY);
  }

  if (kind === 'flame') {
    const p0 = { x: 0, y: 0 };
    const pts = [p0];
    sampleCubic(p0, { x: H * 0.28, y: 0 }, { x: H * 0.42, y: H * 0.22 }, { x: H * 0.38, y: H * 0.48 }, 18, pts);
    sampleCubic({ x: H * 0.38, y: H * 0.48 }, { x: H * 0.34, y: H * 0.72 }, { x: H * 0.10, y: H * 0.84 }, { x: H * 0.04, y: H * 1.0 }, 18, pts);
    sampleCubic({ x: H * 0.04, y: H * 1.0 }, { x: -H * 0.18, y: H * 0.86 }, { x: -H * 0.38, y: H * 0.64 }, { x: -H * 0.38, y: H * 0.40 }, 18, pts);
    sampleCubic({ x: -H * 0.38, y: H * 0.40 }, { x: -H * 0.38, y: H * 0.18 }, { x: -H * 0.24, y: 0 }, p0, 18, pts);
    pts.pop();
    const outer = toClipperPaths([pts]);
    const coreHole = toClipperPaths([makeEllipsePts(0, H * 0.25, H * 0.105, H * 0.145, 0, 24)]);
    return clipperExecutePaths(CL.ClipType.ctDifference, outer, coreHole);
  }

  if (kind === 'gem') {
    return toClipperPaths([[
      { x: -H * 0.29, y: H * 0.94 },
      { x: H * 0.29, y: H * 0.94 },
      { x: H * 0.50, y: H * 0.64 },
      { x: 0, y: 0 },
      { x: -H * 0.50, y: H * 0.64 }
    ]]);
  }

  if (kind === 'sun') {
    const outerR = H * 0.51;
    const innerR = H * 0.35;
    const pts = [];
    const rays = 8;
    for (let i = 0; i < rays * 2; i++) {
      const a = (i * Math.PI) / rays;
      const r = i % 2 === 0 ? outerR : innerR;
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    let sun = roundSharpCornersCPaths(toClipperPaths([pts]), H * 0.025);
    const hole = toClipperPaths([makeEllipsePts(0, 0, H * 0.16, H * 0.16, 0, 32)]);
    sun = clipperExecutePaths(CL.ClipType.ctDifference, sun, hole);
    const box = computeCPathsBBox(sun);
    return translateCPaths(sun, -box.cx, -box.minY);
  }

  return null;
}

/**
 * Extracts raw 2D contours in physical mm (Y-up!) for a character from either:
 * - An opentype.js Font instance (`fontSource.kind === 'opentype'`)
 * - A Three.js Font instance (`fontSource.kind === 'three'`)
 */
function getRawCharPolygonsMm(fontSource, ch, capHeightMm) {
  if (!ch || /^[\uFE0E\uFE0F\u200D]+$/u.test(ch)) return [];
  if (fontSource.kind === 'opentype') {
    const font = fontSource.font;
    const capUnits = fontSource.capHeightUnits;
    const scale = capHeightMm / capUnits;
    const glyph = font.charToGlyph(ch);
    if (!glyph || glyph.index === 0) return [];

    const otPath = glyph.getPath(0, 0, font.unitsPerEm);
    const contours = [];
    let current = [];
    let pen = { x: 0, y: 0 };

    for (const cmd of otPath.commands) {
      if (cmd.type === 'M') {
        if (current.length >= 3) contours.push(current);
        pen = { x: cmd.x * scale, y: -cmd.y * scale };
        current = [pen];
      } else if (cmd.type === 'L') {
        pen = { x: cmd.x * scale, y: -cmd.y * scale };
        current.push(pen);
      } else if (cmd.type === 'Q') {
        const c1 = { x: cmd.x1 * scale, y: -cmd.y1 * scale };
        const end = { x: cmd.x * scale, y: -cmd.y * scale };
        sampleQuadratic(pen, c1, end, 12, current);
        pen = end;
      } else if (cmd.type === 'C') {
        const c1 = { x: cmd.x1 * scale, y: -cmd.y1 * scale };
        const c2 = { x: cmd.x2 * scale, y: -cmd.y2 * scale };
        const end = { x: cmd.x * scale, y: -cmd.y * scale };
        sampleCubic(pen, c1, c2, end, 16, current);
        pen = end;
      } else if (cmd.type === 'Z') {
        if (current.length >= 3) contours.push(current);
        current = [];
      }
    }
    if (current.length >= 3) contours.push(current);
    return contours;
  }

  if (fontSource.kind === 'three') {
    const threeFont = fontSource.font;
    if (threeFont.data && threeFont.data.glyphs && !threeFont.data.glyphs[ch]) return [];
    const scale = capHeightMm / fontSource.capHeightUnits;
    const shapes = threeFont.generateShapes(ch, fontSource.capHeightUnits);
    const contours = [];
    for (const sh of shapes) {
      const pts = sh.getPoints(14).map((p) => ({ x: p.x * scale, y: p.y * scale }));
      if (pts.length >= 3) contours.push(pts);
      for (const h of sh.holes || []) {
        const hPts = h.getPoints(14).map((p) => ({ x: p.x * scale, y: p.y * scale }));
        if (hPts.length >= 3) contours.push(hPts);
      }
    }
    return contours;
  }

  return [];
}

/**
 * Measures true capital 'H' height in font units so `letterHeightMm` corresponds accurately to cap height in mm.
 */
export function prepareFontSource(rawFont, kind = 'opentype') {
  if (kind === 'opentype') {
    const hGlyph = rawFont.charToGlyph('H');
    const otPath = hGlyph.getPath(0, 0, rawFont.unitsPerEm);
    let minY = Infinity, maxY = -Infinity;
    for (const cmd of otPath.commands) {
      if (typeof cmd.y === 'number') {
        const y = -cmd.y;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const capHeightUnits = Number.isFinite(maxY - minY) && maxY > minY
      ? (maxY - minY)
      : rawFont.unitsPerEm * 0.72;
    return { kind: 'opentype', font: rawFont, capHeightUnits };
  }

  // Three.js typeface JSON
  const shapes = rawFont.generateShapes('H', 100);
  let minY = Infinity, maxY = -Infinity;
  for (const s of shapes) {
    for (const p of s.getPoints(8)) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const capHeightUnits = Number.isFinite(maxY - minY) && maxY > minY ? (maxY - minY) : 100;
  return { kind: 'three', font: rawFont, capHeightUnits: 100 * (100 / capHeightUnits) };
}

/**
 * Builds a single character's connected component list:
 * - Parses contours and optionally thickens/thins strokes (`strokeExpandMm`)
 * - Splits disconnected islands (like the dot and stem of 'i', 'j', '!', '?', ':', ';', accents)
 * - Slides disconnected islands into the primary body by `dotOverlapMm` while keeping each island
 *   as its own bordered component (with dots prioritized above stems so their raised border acts
 *   as a crisp visual differentiator!)
 */
function buildCharacterGlyph(fontSource, ch, cfg) {
  const CL = window.ClipperLib;
  const builtinEmojiPaths = getBuiltinEmojiCPaths(ch, cfg.letterHeightMm);
  let cPaths;
  if (builtinEmojiPaths && builtinEmojiPaths.length) {
    cPaths = builtinEmojiPaths;
  } else {
    const rawPolys = getRawCharPolygonsMm(fontSource, ch, cfg.letterHeightMm);
    if (!rawPolys.length) return null;
    cPaths = toClipperPaths(rawPolys);
  }
  if (!cPaths.length) return null;

  // Union with NonZero fill rule so overlapping strokes in display/script fonts weld cleanly
  let tree = clipperExecuteTree(CL.ClipType.ctUnion, cPaths, null, CL.PolyFillType.pftNonZero);
  let islands = extractIslandsFromPolyTree(tree);
  if (!islands.length) return null;

  // Optional stroke boldness adjustment before island merging
  if (Math.abs(cfg.strokeExpandMm) >= 0.02) {
    const expandedIslands = [];
    for (const isl of islands) {
      const off = clipperOffsetPaths(isl.cPaths, cfg.strokeExpandMm, CL.JoinType.jtRound);
      const subTree = clipperExecuteTree(CL.ClipType.ctUnion, off);
      expandedIslands.push(...extractIslandsFromPolyTree(subTree));
    }
    if (expandedIslands.length > 0) {
      islands = expandedIslands;
    }
  }

  // Record original glyph baseline minY so characters like '!' and '?' stay planted on the baseline
  let origMinY = Infinity;
  for (const isl of islands) {
    if (isl.bbox.minY < origMinY) origMinY = isl.bbox.minY;
  }

  // Sort islands descending by area: islands[0] is the main stem / body
  islands.sort((a, b) => b.area - a.area);

  const placedPieces = [
    {
      cPaths: islands[0].cPaths,
      bbox: computeCPathsBBox(islands[0].cPaths),
      isSecondaryIsland: false,
      subPriority: 0
    }
  ];

  const primaryPaths = islands[0].cPaths;
  let clusterCPaths = [...primaryPaths];

  // Push any secondary islands (dots on 'i', 'j', '!', '?', umlauts, paw toes, quotes) into the body
  for (let idx = 1; idx < islands.length; idx++) {
    const origMovingPaths = islands[idx].cPaths;
    let movingPaths = origMovingPaths;
    const mBox = computeCPathsBBox(movingPaths);

    // Prefer attaching directly to the primary body (e.g. all 4 paw toes -> palm pad, both umlaut dots -> letter)
    // unless another already-attached island is substantially closer (e.g. 3-dot vertical ellipsis).
    const brPrimary = findShortestBridgeVector(primaryPaths, movingPaths);
    const brCluster = idx === 1 ? brPrimary : findShortestBridgeVector(clusterCPaths, movingPaths);
    const targetPaths = brPrimary.dist <= brCluster.dist * 1.45 ? primaryPaths : clusterCPaths;
    const targetBridge = targetPaths === primaryPaths ? brPrimary : brCluster;
    const tBox = computeCPathsBBox(targetPaths);

    const effOverlap = Math.min(
      cfg.dotOverlapMm,
      Math.max(0.55, Math.min(mBox.width, mBox.height) * 0.42),
      Math.max(0.55, Math.min(tBox.width, tBox.height) * 0.42)
    );

    const xOverlap = Math.min(mBox.maxX, tBox.maxX) - Math.max(mBox.minX, tBox.minX);
    const minSubstantialXOverlap = Math.max(1.1, Math.min(mBox.width, tBox.width) * 0.42);
    const isNestedInsideBBox =
      mBox.minX > tBox.minX && mBox.maxX < tBox.maxX &&
      mBox.minY > tBox.minY && mBox.maxY < tBox.maxY;
    let shifted = false;

    if (xOverlap >= minSubstantialXOverlap && !isNestedInsideBBox) {
      // Pure vertical slide using vertical scanline envelope across overlapping X columns
      const targetEnv = buildVerticalScanEnvelope(targetPaths, 0.18);
      const movingEnv = buildVerticalScanEnvelope(movingPaths, 0.18);

      if (mBox.cy >= tBox.cy) {
        // Dot/accent/toe is ABOVE body (e.g. 'i', 'j', 'ä', 'ñ', inner paw toes) -> slide straight down
        let dyTouch = -Infinity;
        for (const [bin, mRec] of movingEnv.entries()) {
          const cRec = targetEnv.get(bin);
          if (cRec) {
            const cand = cRec.max - mRec.min;
            if (cand > dyTouch) dyTouch = cand;
          }
        }
        if (Number.isFinite(dyTouch)) {
          const candidate = translateCPaths(origMovingPaths, 0, dyTouch - effOverlap);
          const inter = clipperExecutePaths(CL.ClipType.ctIntersection, targetPaths, candidate);
          if (inter.length > 0) {
            movingPaths = candidate;
            shifted = true;
          }
        }
      } else {
        // Dot is BELOW body (e.g. '!', '?', ';') -> slide dot up to touch stem, then restore baseline below
        let dyTouch = Infinity;
        for (const [bin, mRec] of movingEnv.entries()) {
          const cRec = targetEnv.get(bin);
          if (cRec) {
            const cand = cRec.min - mRec.max;
            if (cand < dyTouch) dyTouch = cand;
          }
        }
        if (Number.isFinite(dyTouch)) {
          const candidate = translateCPaths(origMovingPaths, 0, dyTouch + effOverlap);
          const inter = clipperExecutePaths(CL.ClipType.ctIntersection, targetPaths, candidate);
          if (inter.length > 0) {
            movingPaths = candidate;
            shifted = true;
          }
        }
      }
    }

    if (!shifted) {
      // Radial / 2D shortest-bridge slide (e.g. outer paw toes, '%', '"', or 'j' with offset dot)
      if (targetBridge.dist > 1e-4) {
        const ux = targetBridge.dx / targetBridge.dist;
        const uy = targetBridge.dy / targetBridge.dist;
        const moveDist = targetBridge.dist + effOverlap;
        movingPaths = translateCPaths(origMovingPaths, ux * moveDist, uy * moveDist);
      }
    }

    placedPieces.push({
      cPaths: movingPaths,
      bbox: computeCPathsBBox(movingPaths),
      isSecondaryIsland: true,
      subPriority: idx // Higher priority so the dot's raised border stays crisp over the stem!
    });
    clusterCPaths = clipperExecutePaths(CL.ClipType.ctUnion, clusterCPaths, movingPaths);
  }

  // Restore original glyph baseline minY (critical for '!' and '?' where bottom dot met upper stem)
  const mergedBox = computeCPathsBBox(clusterCPaths);
  const baselineFixDy = origMinY - mergedBox.minY;
  const normDx = -mergedBox.minX;

  if (Math.abs(baselineFixDy) > 1e-4 || Math.abs(normDx) > 1e-4) {
    for (const p of placedPieces) {
      p.cPaths = translateCPaths(p.cPaths, normDx, baselineFixDy);
      p.bbox = computeCPathsBBox(p.cPaths);
    }
    clusterCPaths = translateCPaths(clusterCPaths, normDx, baselineFixDy);
  }

  return {
    char: ch,
    pieces: placedPieces,
    unionPaths: clusterCPaths,
    bbox: computeCPathsBBox(clusterCPaths)
  };
}

/* ============================================================================
 * Word & Multi-Word Phrase Single-Print Layout Engine
 * ============================================================================ */

function translateGlyph(glyph, dx, dy) {
  for (const p of glyph.pieces) {
    p.cPaths = translateCPaths(p.cPaths, dx, dy);
    p.bbox = computeCPathsBBox(p.cPaths);
  }
  glyph.unionPaths = translateCPaths(glyph.unionPaths, dx, dy);
  glyph.bbox = computeCPathsBBox(glyph.unionPaths);
}

function rotateGlyph(glyph, angleRad, pivotX, pivotY) {
  if (Math.abs(angleRad) < 1e-5) return;
  for (const p of glyph.pieces) {
    p.cPaths = transformCPaths(p.cPaths, angleRad, pivotX, pivotY);
    p.bbox = computeCPathsBBox(p.cPaths);
  }
  glyph.unionPaths = transformCPaths(glyph.unionPaths, angleRad, pivotX, pivotY);
  glyph.bbox = computeCPathsBBox(glyph.unionPaths);
}

/**
 * Packs an array of character glyphs left-to-right into a single connected horizontal word,
 * supporting flat, playful bounce, and curved arc arrangements.
 */
function packConnectedWordRow(glyphs, cfg, rowIndex = 0) {
  const CL = window.ClipperLib;
  if (!glyphs.length) return null;

  // Apply optional per-letter playful bounce tilt & vertical jitter before horizontal contact solving
  if (cfg.arrangement === 'bounce' && glyphs.length > 1) {
    const ampY = cfg.effectAmount * 0.45; // mm vertical bounce
    const ampDeg = cfg.effectAmount * 0.85; // degrees tilt
    for (let i = 0; i < glyphs.length; i++) {
      const phase = ((i + rowIndex) % 2 === 0 ? 1 : -1) * (0.75 + 0.25 * Math.sin(i * 1.7));
      const ang = THREE.MathUtils.degToRad(ampDeg * phase);
      const dy = ampY * ((i + rowIndex) % 2 === 0 ? 0.65 : -0.65);
      rotateGlyph(glyphs[i], ang, glyphs[i].bbox.cx, glyphs[i].bbox.cy);
      translateGlyph(glyphs[i], 0, dy);
    }
  }

  // Place first glyph at X = 0
  translateGlyph(glyphs[0], -glyphs[0].bbox.minX, 0);
  let accumUnion = [...glyphs[0].unionPaths];
  let prevCenterX = glyphs[0].bbox.cx;

  for (let i = 1; i < glyphs.length; i++) {
    const g = glyphs[i];
    // Reset g's minX to 0 before scanline contact against accumUnion
    translateGlyph(g, -g.bbox.minX, 0);

    const accumEnv = buildHorizontalScanEnvelope(accumUnion, 0.2);
    const nextEnv = buildHorizontalScanEnvelope(g.unionPaths, 0.2);

    let xTouch = -Infinity;
    for (const [bin, nRec] of nextEnv.entries()) {
      const aRec = accumEnv.get(bin);
      if (aRec) {
        const cand = aRec.max - nRec.min;
        if (cand > xTouch) xTouch = cand;
      }
    }

    const effOverlap = Math.min(
      cfg.letterOverlapMm,
      Math.max(0.45, g.bbox.width * 0.36)
    );

    if (Number.isFinite(xTouch)) {
      let targetX = xTouch - effOverlap;
      // Preserve left-to-right reading order of letter centers
      const minAllowedX = prevCenterX + Math.min(1.5, g.bbox.width * 0.18) - g.bbox.cx;
      if (targetX < minAllowedX) targetX = minAllowedX;
      translateGlyph(g, targetX, 0);
    } else {
      // No shared Y scanlines (e.g. high apostrophe "'" next to low period ".")
      const accumBox = computeCPathsBBox(accumUnion);
      translateGlyph(g, accumBox.maxX - effOverlap * 0.5, 0);
    }

    // Verify mechanical overlap; if still separated (e.g. high apostrophe), nudge along shortest bridge!
    const inter = clipperExecutePaths(CL.ClipType.ctIntersection, accumUnion, g.unionPaths);
    if (!inter.length) {
      const bridge = findShortestBridgeVector(accumUnion, g.unionPaths);
      if (bridge.dist > 1e-4) {
        const ux = bridge.dx / bridge.dist;
        const uy = bridge.dy / bridge.dist;
        const moveDist = bridge.dist + effOverlap;
        translateGlyph(g, ux * moveDist, uy * moveDist);
      }
    }

    prevCenterX = g.bbox.cx;
    accumUnion = clipperExecutePaths(CL.ClipType.ctUnion, accumUnion, g.unionPaths);
  }

  // Optional Curved Arc deformation: bend letters along circular arc & re-verify contact!
  if (cfg.arrangement === 'arc' && glyphs.length > 1 && Math.abs(cfg.effectAmount) > 0.5) {
    const rowBox = computeCPathsBBox(accumUnion);
    const totalW = Math.max(20, rowBox.width);
    // Total sweep angle in degrees (positive = rainbow arch, negative = smile curve)
    const sweepRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(cfg.effectAmount * 7.5, -135, 135));
    const radius = totalW / Math.abs(sweepRad);
    const archDown = sweepRad >= 0;

    // Transform each glyph onto the arc, then re-cinch along arc tangent if rotation opened tiny gaps
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      const u = (g.bbox.cx - rowBox.cx) / totalW; // -0.5 .. +0.5
      const theta = u * Math.abs(sweepRad);
      if (archDown) {
        const targetX = radius * Math.sin(theta);
        const targetY = radius * (Math.cos(theta) - 1);
        const rot = -theta;
        translateGlyph(g, targetX - g.bbox.cx, targetY);
        rotateGlyph(g, rot, g.bbox.cx, g.bbox.cy);
      } else {
        const targetX = radius * Math.sin(theta);
        const targetY = radius * (1 - Math.cos(theta));
        const rot = theta;
        translateGlyph(g, targetX - g.bbox.cx, targetY);
        rotateGlyph(g, rot, g.bbox.cx, g.bbox.cy);
      }
    }

    // Re-cinch consecutive arc letters along shortest bridge so outer corners never separate
    accumUnion = [...glyphs[0].unionPaths];
    for (let i = 1; i < glyphs.length; i++) {
      const g = glyphs[i];
      const effOverlap = Math.min(cfg.letterOverlapMm, Math.max(0.5, g.bbox.width * 0.35));
      const inter = clipperExecutePaths(CL.ClipType.ctIntersection, accumUnion, g.unionPaths);
      if (!inter.length) {
        const bridge = findShortestBridgeVector(accumUnion, g.unionPaths);
        if (bridge.dist > 1e-4) {
          const ux = bridge.dx / bridge.dist;
          const uy = bridge.dy / bridge.dist;
          translateGlyph(g, ux * (bridge.dist + effOverlap), uy * (bridge.dist + effOverlap));
        }
      }
      accumUnion = clipperExecutePaths(CL.ClipType.ctUnion, accumUnion, g.unionPaths);
    }
  }

  // Center row horizontally around X = 0
  const finalBox = computeCPathsBBox(accumUnion);
  for (const g of glyphs) {
    translateGlyph(g, -finalBox.cx, 0);
  }
  accumUnion = translateCPaths(accumUnion, -finalBox.cx, 0);

  return {
    glyphs,
    unionPaths: accumUnion,
    bbox: computeCPathsBBox(accumUnion)
  };
}

/**
 * Parses input phrase into word tokens/lines and arranges ALL words into ONE single connected flat print.
 */
function buildLayoutComponents(fontSource, rawText, cfg) {
  const CL = window.ClipperLib;
  let text = (rawText || '').replace(/\r/g, '').trim();
  if (!text) text = 'print';

  if (cfg.textCase === 'lower') text = text.toLowerCase();
  else if (cfg.textCase === 'upper') text = text.toUpperCase();

  // Tokenize into rows depending on arrangement mode:
  // - 'single_line': explicit newlines split rows, spaces stay on one line bridged by tie-bars
  // - 'auto' / 'stacked' / 'arc' / 'bounce': spaces OR newlines split into stacked connected rows
  //   (except in 'arc'/'bounce' if user typed spaces we still stack multiple words cleanly so nothing disconnects!)
  const explicitLines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  let rowStrings = [];

  if (cfg.arrangement === 'single_line') {
    rowStrings = explicitLines;
  } else {
    for (const line of explicitLines) {
      const words = line.split(/\s+/).filter(Boolean);
      rowStrings.push(...words);
    }
  }
  if (!rowStrings.length) rowStrings = ['print'];

  const builtRows = [];
  const tieBars = []; // Base-height connector bars for 'single_line' multi-word spaces

  for (let rIdx = 0; rIdx < rowStrings.length; rIdx++) {
    const rowStr = rowStrings[rIdx];

    if (cfg.arrangement === 'single_line' && /\s/.test(rowStr)) {
      // Build each space-separated word, place side-by-side with word gap + sleek baseline tie-bar
      const words = rowStr.split(/\s+/).filter(Boolean);
      const wordClusters = [];
      for (const w of words) {
        const wGlyphs = [];
        for (const ch of splitGraphemes(w)) {
          const g = buildCharacterGlyph(fontSource, ch, cfg);
          if (g) wGlyphs.push(g);
        }
        if (wGlyphs.length) {
          const packed = packConnectedWordRow(wGlyphs, cfg, rIdx);
          if (packed) wordClusters.push(packed);
        }
      }

      if (wordClusters.length > 0) {
        const wordGap = Math.max(4.5, cfg.letterHeightMm * 0.24);
        let cursorX = 0;
        const combinedGlyphs = [];
        let rowUnion = [];

        for (let wIdx = 0; wIdx < wordClusters.length; wIdx++) {
          const wc = wordClusters[wIdx];
          const shiftX = cursorX - wc.bbox.minX;
          for (const g of wc.glyphs) {
            translateGlyph(g, shiftX, 0);
            combinedGlyphs.push(g);
          }
          wc.unionPaths = translateCPaths(wc.unionPaths, shiftX, 0);
          wc.bbox = computeCPathsBBox(wc.unionPaths);
          rowUnion = rowUnion.length
            ? clipperExecutePaths(CL.ClipType.ctUnion, rowUnion, wc.unionPaths)
            : [...wc.unionPaths];

          if (wIdx > 0) {
            const prevWc = wordClusters[wIdx - 1];
            const barH = Math.max(2.6, cfg.letterHeightMm * 0.095);
            const prevRightGlyph = prevWc.glyphs[prevWc.glyphs.length - 1];
            const currLeftGlyph = wc.glyphs[0];
            const yBandMin = Math.max(prevRightGlyph.bbox.minY, currLeftGlyph.bbox.minY);
            const yBandMax = Math.min(prevRightGlyph.bbox.maxY, currLeftGlyph.bbox.maxY);
            const barY0 = yBandMax > yBandMin + 1.2 ? yBandMin + 0.25 : Math.max(0, yBandMin);
            const barY1 = barY0 + barH;

            // Anchor tie-bar 1.5mm inside the outer walls (without poking into inner letter holes like 'o')
            const prevEnv = buildHorizontalScanEnvelope(prevRightGlyph.unionPaths, 0.25);
            const currEnv = buildHorizontalScanEnvelope(currLeftGlyph.unionPaths, 0.25);
            const midBin = Math.floor(((barY0 + barY1) * 0.5) / 0.25);
            const prevRightEdge = prevEnv.get(midBin)?.max ?? prevRightGlyph.bbox.maxX;
            const currLeftEdge = currEnv.get(midBin)?.min ?? currLeftGlyph.bbox.minX;
            const barX0 = Math.max(prevRightGlyph.bbox.minX + 0.4, prevRightEdge - 1.6);
            const barX1 = Math.min(currLeftGlyph.bbox.maxX - 0.4, currLeftEdge + 1.6);

            const barPoly = toClipperPath([
              { x: barX0, y: barY0 },
              { x: barX1, y: barY0 },
              { x: barX1, y: barY1 },
              { x: barX0, y: barY1 }
            ]);
            tieBars.push(barPoly);
            rowUnion = clipperExecutePaths(CL.ClipType.ctUnion, rowUnion, [barPoly]);
          }
          cursorX = wc.bbox.maxX + wordGap;
        }

        const rBox = computeCPathsBBox(rowUnion);
        for (const g of combinedGlyphs) translateGlyph(g, -rBox.cx, 0);
        rowUnion = translateCPaths(rowUnion, -rBox.cx, 0);
        for (let t = 0; t < tieBars.length; t++) {
          tieBars[t] = translateCPaths([tieBars[t]], -rBox.cx, 0)[0];
        }
        builtRows.push({
          glyphs: combinedGlyphs,
          unionPaths: rowUnion,
          bbox: computeCPathsBBox(rowUnion)
        });
      }
    } else {
      const rowGlyphs = [];
      for (const ch of splitGraphemes(rowStr)) {
        const g = buildCharacterGlyph(fontSource, ch, cfg);
        if (g) rowGlyphs.push(g);
      }
      if (rowGlyphs.length) {
        const packed = packConnectedWordRow(rowGlyphs, cfg, rIdx);
        if (packed) builtRows.push(packed);
      }
    }
  }

  if (!builtRows.length) return null;

  // Stack multiple rows top-to-bottom so every row welds into the row above!
  let globalUnion = [...builtRows[0].unionPaths];
  const rowOverlap = Math.max(0.6, cfg.rowOverlapMm);

  for (let r = 1; r < builtRows.length; r++) {
    const row = builtRows[r];
    const aboveBox = computeCPathsBBox(globalUnion);

    // Apply horizontal row alignment ('center' | 'left' | 'right' | 'stagger')
    let alignDx = 0;
    if (cfg.rowAlign === 'left') {
      alignDx = aboveBox.minX - row.bbox.minX;
    } else if (cfg.rowAlign === 'right') {
      alignDx = aboveBox.maxX - row.bbox.maxX;
    } else if (cfg.rowAlign === 'stagger') {
      const staggerOff = (r % 2 === 1 ? 1 : -1) * Math.min(12, cfg.letterHeightMm * 0.25);
      alignDx = staggerOff;
    }

    if (Math.abs(alignDx) > 1e-4) {
      for (const g of row.glyphs) translateGlyph(g, alignDx, 0);
      row.unionPaths = translateCPaths(row.unionPaths, alignDx, 0);
      row.bbox = computeCPathsBBox(row.unionPaths);
    }

    // Vertical scanline contact solver: pull row upward until its top kisses globalUnion's bottom, plus rowOverlap
    const aboveEnv = buildVerticalScanEnvelope(globalUnion, 0.22);
    const belowEnv = buildVerticalScanEnvelope(row.unionPaths, 0.22);

    let dyTouch = Infinity;
    for (const [bin, bRec] of belowEnv.entries()) {
      const aRec = aboveEnv.get(bin);
      if (aRec) {
        const cand = aRec.min - bRec.max;
        if (cand < dyTouch) dyTouch = cand;
      }
    }

    if (Number.isFinite(dyTouch)) {
      const dy = dyTouch + rowOverlap;
      for (const g of row.glyphs) translateGlyph(g, 0, dy);
      row.unionPaths = translateCPaths(row.unionPaths, 0, dy);
      row.bbox = computeCPathsBBox(row.unionPaths);
    } else {
      // Align beneath and bridge along shortest vector
      const startDy = aboveBox.minY - row.bbox.maxY;
      for (const g of row.glyphs) translateGlyph(g, 0, startDy);
      row.unionPaths = translateCPaths(row.unionPaths, 0, startDy);
      const bridge = findShortestBridgeVector(globalUnion, row.unionPaths);
      if (bridge.dist > 1e-4) {
        const ux = bridge.dx / bridge.dist;
        const uy = bridge.dy / bridge.dist;
        const md = bridge.dist + rowOverlap;
        for (const g of row.glyphs) translateGlyph(g, ux * md, uy * md);
        row.unionPaths = translateCPaths(row.unionPaths, ux * md, uy * md);
      }
      row.bbox = computeCPathsBBox(row.unionPaths);
    }

    globalUnion = clipperExecutePaths(CL.ClipType.ctUnion, globalUnion, row.unionPaths);
  }

  // Recenter entire phrase around (0, 0) in 2D build-plate coordinates
  const totalBox = computeCPathsBBox(globalUnion);
  const cx = totalBox.cx;
  const cy = totalBox.cy;

  const components = [];
  let letterOrder = 0;
  for (let r = 0; r < builtRows.length; r++) {
    const row = builtRows[r];
    for (let gIdx = 0; gIdx < row.glyphs.length; gIdx++) {
      const g = row.glyphs[gIdx];
      translateGlyph(g, -cx, -cy);
      const baseRank = cfg.borderOverlapMode === 'right_over_left'
        ? (1000 - letterOrder) * 10
        : (1000 + letterOrder) * 10;
      for (const p of g.pieces) {
        components.push({
          char: g.char,
          cPaths: p.cPaths,
          bbox: p.bbox,
          isSecondaryIsland: p.isSecondaryIsland,
          // Secondary islands (like the dot of 'i') always sit on top of their own stem (+5),
          // while adjacent letters follow the user's border overlap preference!
          priority: baseRank + p.subPriority
        });
      }
      letterOrder++;
    }
  }

  globalUnion = translateCPaths(globalUnion, -cx, -cy);
  const shiftedTieBars = tieBars.map((tb) => translateCPaths([tb], -cx, -cy)[0]);

  return {
    components,
    globalUnion,
    tieBars: shiftedTieBars,
    bbox: computeCPathsBBox(globalUnion),
    rowCount: builtRows.length,
    letterCount: letterOrder
  };
}

/* ============================================================================
 * Optional Hanging / Keychain Eyelet Loop Builder
 * ============================================================================ */

function buildHangingLoopPaths(globalUnion, bbox, loopMode) {
  const CL = window.ClipperLib;
  if (!loopMode || loopMode === 'none') return null;

  const makeCircle = (cx, cy, r, segs = 32) => {
    const pts = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    return toClipperPath(pts);
  };

  const outerR = 4.6; // 9.2mm outer diameter
  const holeR = 2.25; // 4.5mm inner screw/keyring hole (2.35mm sturdy wall)

  const placeTabAt = (targetX, targetY, dirX, dirY) => {
    // Start slightly outside bbox along (dirX, dirY), then pull straight into nearest solid point on globalUnion!
    let cx = targetX;
    let cy = targetY;
    const probe = [makeCircle(cx, cy, outerR)];
    const bridge = findShortestBridgeVector(globalUnion, probe);
    if (bridge.dist > 1e-4) {
      const ux = bridge.dx / bridge.dist;
      const uy = bridge.dy / bridge.dist;
      // Overlap outer ring 1.8mm into letter body while keeping inner hole clear
      const shift = bridge.dist + 1.8;
      cx += ux * shift;
      cy += uy * shift;
    }
    const outer = [makeCircle(cx, cy, outerR)];
    const hole = [makeCircle(cx, cy, holeR)];
    const ring = clipperExecutePaths(CL.ClipType.ctDifference, outer, hole);
    return { outer, hole, ring };
  };

  if (loopMode === 'left_tab') {
    return placeTabAt(bbox.minX - outerR - 2, bbox.cy, 1, 0);
  }
  if (loopMode === 'top_left') {
    return placeTabAt(bbox.minX + Math.min(10, bbox.width * 0.14), bbox.maxY + outerR + 2, 0, -1);
  }
  if (loopMode === 'top_center') {
    return placeTabAt(bbox.cx, bbox.maxY + outerR + 2, 0, -1);
  }
  if (loopMode === 'dual_top') {
    const xOff = Math.max(8, bbox.width * 0.32);
    const left = placeTabAt(bbox.cx - xOff, bbox.maxY + outerR + 2, 0, -1);
    const right = placeTabAt(bbox.cx + xOff, bbox.maxY + outerR + 2, 0, -1);
    return {
      outer: clipperExecutePaths(CL.ClipType.ctUnion, left.outer, right.outer),
      hole: clipperExecutePaths(CL.ClipType.ctUnion, left.hole, right.hole),
      ring: clipperExecutePaths(CL.ClipType.ctUnion, left.ring, right.ring)
    };
  }
  return null;
}

/* ============================================================================
 * 2D Subtle Interior Texture / Pattern Generators
 * ============================================================================ */

function makeRotatedBasis(angleDeg) {
  const rad = THREE.MathUtils.degToRad(angleDeg);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    toWorld(u, v, cx, cy) {
      return {
        x: cx + u * cos - v * sin,
        y: cy + u * sin + v * cos
      };
    }
  };
}

/**
 * Generates Clipper paths for the subtle interior pattern across a given 2D bounding box
 * (or per-pocket concentric contour ripples when `pattern === 'concentric'`).
 */
function generatePatternFieldCPaths(pattern, bbox, pitchMm, angleDeg) {
  if (!pattern || pattern === 'none' || pattern === 'concentric') return [];

  const cx = bbox.cx;
  const cy = bbox.cy;
  const span = Math.hypot(bbox.width, bbox.height) * 0.56 + pitchMm * 2;
  const basis = makeRotatedBasis(angleDeg);
  const polys = [];

  if (pattern === 'stripes') {
    // Crisp parallel raised ribs (46% duty cycle -> >= 0.9mm wide at default 3.0mm pitch)
    const step = Math.max(1.5, pitchMm * 0.85);
    const ribHalf = Math.max(0.42, step * 0.23);
    for (let v = -span; v <= span; v += step) {
      polys.push([
        basis.toWorld(-span, v - ribHalf, cx, cy),
        basis.toWorld(span, v - ribHalf, cx, cy),
        basis.toWorld(span, v + ribHalf, cx, cy),
        basis.toWorld(-span, v + ribHalf, cx, cy)
      ]);
    }
    return toClipperPaths(polys);
  }

  if (pattern === 'grid') {
    // Woven orthogonal micro-grid lattice
    const CL = window.ClipperLib;
    const step = Math.max(1.8, pitchMm);
    const ribHalf = Math.max(0.42, step * 0.16);
    const barsA = [];
    const barsB = [];
    for (let v = -span; v <= span; v += step) {
      barsA.push([
        basis.toWorld(-span, v - ribHalf, cx, cy),
        basis.toWorld(span, v - ribHalf, cx, cy),
        basis.toWorld(span, v + ribHalf, cx, cy),
        basis.toWorld(-span, v + ribHalf, cx, cy)
      ]);
      barsB.push([
        basis.toWorld(v - ribHalf, -span, cx, cy),
        basis.toWorld(v + ribHalf, -span, cx, cy),
        basis.toWorld(v + ribHalf, span, cx, cy),
        basis.toWorld(v - ribHalf, span, cx, cy)
      ]);
    }
    return clipperExecutePaths(CL.ClipType.ctUnion, toClipperPaths(barsA), toClipperPaths(barsB));
  }

  if (pattern === 'diamonds') {
    // Raised diamond knurl tiles separated by clean V-channels
    const step = Math.max(2.0, pitchMm * 1.05);
    const halfTile = Math.max(0.55, step * 0.34);
    for (let u = -span; u <= span; u += step) {
      for (let v = -span; v <= span; v += step) {
        polys.push([
          basis.toWorld(u, v - halfTile, cx, cy),
          basis.toWorld(u + halfTile, v, cx, cy),
          basis.toWorld(u, v + halfTile, cx, cy),
          basis.toWorld(u - halfTile, v, cx, cy)
        ]);
      }
    }
    return toClipperPaths(polys);
  }

  if (pattern === 'dots') {
    // Staggered hexagonal micro-studs
    const stepX = Math.max(1.8, pitchMm * 0.95);
    const stepY = stepX * 0.8660254;
    const dotR = Math.max(0.5, stepX * 0.27);
    const segs = 12;
    let row = 0;
    for (let v = -span; v <= span; v += stepY) {
      const uOff = (row % 2) * (stepX * 0.5);
      for (let u = -span; u <= span; u += stepX) {
        const ring = [];
        for (let s = 0; s < segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          ring.push(basis.toWorld(u + uOff + Math.cos(a) * dotR, v + Math.sin(a) * dotR, cx, cy));
        }
        polys.push(ring);
      }
      row++;
    }
    return toClipperPaths(polys);
  }

  if (pattern === 'honeycomb') {
    // Honeycomb lattice: solid field minus hexagonal cell cavities -> continuous raised hex walls!
    const CL = window.ClipperLib;
    const cellPitch = Math.max(2.4, pitchMm * 1.25); // flat-to-flat hex center spacing
    const wallWidth = Math.max(0.8, cellPitch * 0.26);
    const innerFlatR = Math.max(0.55, (cellPitch - wallWidth) * 0.5);
    const hexR = innerFlatR / 0.8660254; // circumradius of hex cavity

    const colStep = cellPitch;
    const rowStep = cellPitch * 0.8660254;

    const fieldQuad = toClipperPaths([[
      basis.toWorld(-span, -span, cx, cy),
      basis.toWorld(span, -span, cx, cy),
      basis.toWorld(span, span, cx, cy),
      basis.toWorld(-span, span, cx, cy)
    ]]);

    const hexHoles = [];
    let row = 0;
    for (let v = -span; v <= span; v += rowStep) {
      const uOff = (row % 2) * (colStep * 0.5);
      for (let u = -span; u <= span; u += colStep) {
        const hex = [];
        for (let s = 0; s < 6; s++) {
          const a = (s / 6) * Math.PI * 2 + Math.PI / 6;
          hex.push(basis.toWorld(u + uOff + Math.cos(a) * hexR, v + Math.sin(a) * hexR, cx, cy));
        }
        hexHoles.push(hex);
      }
      row++;
    }
    return clipperExecutePaths(CL.ClipType.ctDifference, fieldQuad, toClipperPaths(hexHoles));
  }

  if (pattern === 'chevron') {
    // Herringbone / chevron zig-zag raised waves
    const zigW = Math.max(2.2, pitchMm * 1.15);
    const zigAmp = zigW * 0.42;
    const rowStep = Math.max(1.8, pitchMm * 0.9);
    const ribHalf = Math.max(0.45, rowStep * 0.23);
    const cols = Math.ceil((span * 2) / zigW) + 2;

    for (let v = -span; v <= span; v += rowStep) {
      const topEdge = [];
      const botEdge = [];
      for (let c = -cols; c <= cols; c++) {
        const u = c * zigW;
        const peak = (Math.abs(c) % 2 === 1) ? zigAmp : 0;
        topEdge.push(basis.toWorld(u, v + peak + ribHalf, cx, cy));
        botEdge.push(basis.toWorld(u, v + peak - ribHalf, cx, cy));
      }
      botEdge.reverse();
      polys.push([...topEdge, ...botEdge]);
    }
    return toClipperPaths(polys);
  }

  return [];
}

/**
 * Generates concentric contour-echo rings inside an individual letter's interior pocket.
 * Offsets directly from the normalized pocket at exact cumulative depths and strictly clips
 * to the pocket boundary so inner holes ('o', 'e', 'a') never invert outward.
 */
function buildConcentricRipplesForPocket(pocketCPaths, pitchMm) {
  const CL = window.ClipperLib;
  if (!pocketCPaths || !pocketCPaths.length) return [];

  const basePocket = clipperExecutePaths(CL.ClipType.ctUnion, pocketCPaths, null, CL.PolyFillType.pftNonZero);
  if (!basePocket.length) return [];

  const step = Math.max(1.5, pitchMm * 0.75);
  const ringWidth = Math.max(0.7, step * 0.46);
  const gapWidth = Math.max(0.55, step - ringWidth);

  let rings = [];
  let depth = gapWidth * 0.55;

  for (let guard = 0; guard < 20; guard++) {
    const outer = clipperOffsetPaths(basePocket, -depth, CL.JoinType.jtRound);
    if (!outer.length) break;

    const inner = clipperOffsetPaths(basePocket, -(depth + ringWidth), CL.JoinType.jtRound);
    const band = inner.length > 0
      ? clipperExecutePaths(CL.ClipType.ctDifference, outer, inner, CL.PolyFillType.pftNonZero)
      : outer;

    if (band.length > 0) {
      rings = rings.length
        ? clipperExecutePaths(CL.ClipType.ctUnion, rings, band, CL.PolyFillType.pftNonZero)
        : band;
    }

    if (!inner.length) break;
    depth += ringWidth + gapWidth;
  }

  if (!rings.length) return [];
  const clipped = clipperExecutePaths(CL.ClipType.ctIntersection, basePocket, rings, CL.PolyFillType.pftNonZero);
  return filterTinyPatternShards(clipped, 0.18);
}

/**
 * Filters out microscopic clipped pattern crumbs (< minAreaMm2) so slicers never emit tiny stray dots.
 */
function filterTinyPatternShards(cPaths, minAreaMm2 = 0.24) {
  const CL = window.ClipperLib;
  if (!cPaths || !cPaths.length) return [];
  const tree = clipperExecuteTree(CL.ClipType.ctUnion, cPaths);
  const islands = extractIslandsFromPolyTree(tree);
  const kept = [];
  for (const isl of islands) {
    if (isl.area >= minAreaMm2) {
      kept.push(...isl.cPaths);
    }
  }
  return kept;
}

/* ============================================================================
 * Watertight 3D Extrusion from Clipper PolyTree (Three.js Y-up Space)
 * ============================================================================ */

/**
 * Extrudes a Clipper PolyTree vertically between `yBottom` and `yTop` (in mm)
 * into a 100% closed, watertight, outward-normal Three.js BufferGeometry!
 * Mapping: 2D (x, y) -> Three.js (X = x, Y = height, Z = -y)
 * so looking from front-above shows the word right-side-up, and STL export (x, -z, y) = (x, y_2d, height)!
 */
function extrudePolyTreeToGeometry(polyTree, yBottom, yTop) {
  if (!polyTree || yTop - yBottom < 1e-4) return null;
  const islands = extractIslandsFromPolyTree(polyTree);
  if (!islands.length) return null;

  // Estimate vertex count so we allocate typed arrays cleanly
  const positions = [];

  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };

  for (const isl of islands) {
    const outer = [...isl.outerPts];
    if (outer.length < 3) continue;
    // Enforce CCW orientation in 2D (x, y) for outer contour
    if (signedArea2D(outer) < 0) outer.reverse();

    const holes = [];
    for (const h of isl.holesPts) {
      if (h.length < 3) continue;
      const holeCopy = [...h];
      // Enforce CW orientation in 2D (x, y) for hole contour
      if (signedArea2D(holeCopy) > 0) holeCopy.reverse();
      holes.push(holeCopy);
    }

    const contourV2 = outer.map((p) => new THREE.Vector2(p.x, p.y));
    const holesV2 = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.y)));

    const tris = THREE.ShapeUtils.triangulateShape(contourV2, holesV2);
    if (!tris || !tris.length) continue;

    // Flatten vertex table matching triangulateShape indexing: [outer..., hole0..., hole1...]
    const allPts = [...outer];
    for (const h of holes) allPts.push(...h);

    for (let t = 0; t < tris.length; t++) {
      const [i0, i1, i2] = tris[t];
      const p0 = allPts[i0];
      const p1 = allPts[i1];
      const p2 = allPts[i2];

      // Ensure 2D triangle (p0, p1, p2) is CCW so top face normal is strictly +Y
      const cross2D = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
      const a = p0;
      const b = cross2D >= 0 ? p1 : p2;
      const c = cross2D >= 0 ? p2 : p1;

      // Top face at y = yTop (+Y normal)
      pushTri(a.x, yTop, -a.y, b.x, yTop, -b.y, c.x, yTop, -c.y);
      // Bottom face at y = yBottom (-Y normal)
      pushTri(a.x, yBottom, -a.y, c.x, yBottom, -c.y, b.x, yBottom, -b.y);
    }

    // Extrude vertical walls around outer loop (CCW) and every hole loop (CW)
    const loops = [outer, ...holes];
    for (const loop of loops) {
      const n = loop.length;
      for (let i = 0; i < n; i++) {
        const p0 = loop[i];
        const p1 = loop[(i + 1) % n];
        const x0 = p0.x, z0 = -p0.y;
        const x1 = p1.x, z1 = -p1.y;

        pushTri(x0, yBottom, z0, x1, yBottom, z1, x1, yTop, z1);
        pushTri(x0, yBottom, z0, x1, yTop, z1, x0, yTop, z0);
      }
    }
  }

  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

/* ============================================================================
 * Master Word 3D Model Builder
 * ============================================================================ */

export function buildWordPrintModel(fontSource, rawText, cfg) {
  const CL = window.ClipperLib;
  if (!fontSource || !CL) return null;

  const layout = buildLayoutComponents(fontSource, rawText, cfg);
  if (!layout || !layout.components.length) return null;

  const baseH = Math.max(0.8, cfg.baseHeightMm);
  const borderRaise = Math.max(0.2, cfg.borderRaiseMm);
  const texRaise = cfg.pattern === 'none'
    ? 0
    : Math.min(Math.max(0.15, cfg.textureRaiseMm), Math.max(0.15, borderRaise - 0.25));
  const borderW = Math.max(0.45, cfg.borderWidthMm);

  let baseUnion = [...layout.globalUnion];

  // Optional Hanging / Keychain Loop attached seamlessly to the word silhouette
  const hangLoop = buildHangingLoopPaths(baseUnion, layout.bbox, cfg.hangingLoop);
  if (hangLoop) {
    baseUnion = clipperExecutePaths(CL.ClipType.ctUnion, baseUnion, hangLoop.ring);
    if (hangLoop.hole && hangLoop.hole.length) {
      baseUnion = clipperExecutePaths(CL.ClipType.ctDifference, baseUnion, hangLoop.hole);
    }
  }

  // Sort components descending by priority so higher-priority items (like 'i' dots, or leading letters)
  // mask lower-priority items cleanly when `borderOverlapMode !== 'both'`.
  const sortedComps = [...layout.components].sort((a, b) => b.priority - a.priority);

  let borderTotalPaths = [];
  const pocketList = []; // Individual visible interior pockets for texture clipping
  let occluderMask = [];

  // Pre-exclude hanging loop hole from borders/textures if loop penetrates slightly
  if (hangLoop && hangLoop.outer) {
    // Add the hanging loop's raised ring directly to the raised border layer!
    borderTotalPaths = clipperExecutePaths(CL.ClipType.ctUnion, borderTotalPaths, hangLoop.ring);
    occluderMask = clipperExecutePaths(CL.ClipType.ctUnion, occluderMask, hangLoop.outer);
  }

  const useLayeredMasking = cfg.borderOverlapMode !== 'both';

  for (const comp of sortedComps) {
    const compFull = comp.cPaths;
    // True constant-width 2D inward offset creates the interior pocket (and preserves hole borders!)
    const insetPocket = clipperOffsetPaths(compFull, -borderW, CL.JoinType.jtMiter, 2.3);
    const compBorder = insetPocket.length
      ? clipperExecutePaths(CL.ClipType.ctDifference, compFull, insetPocket)
      : compFull;

    let visibleBorder = compBorder;
    let visiblePocket = insetPocket;

    if (useLayeredMasking && occluderMask.length) {
      visibleBorder = clipperExecutePaths(CL.ClipType.ctDifference, compBorder, occluderMask);
      if (visiblePocket.length) {
        visiblePocket = clipperExecutePaths(CL.ClipType.ctDifference, insetPocket, occluderMask);
      }
    }

    if (visibleBorder.length) {
      borderTotalPaths = borderTotalPaths.length
        ? clipperExecutePaths(CL.ClipType.ctUnion, borderTotalPaths, visibleBorder)
        : visibleBorder;
    }

    if (visiblePocket.length) {
      pocketList.push(visiblePocket);
    }

    if (useLayeredMasking) {
      occluderMask = occluderMask.length
        ? clipperExecutePaths(CL.ClipType.ctUnion, occluderMask, compFull)
        : [...compFull];
    } else if (comp.isSecondaryIsland) {
      // Even in 'both' symmetric Venn mode, keep a dot's interior clean from its own stem's border
      occluderMask = occluderMask.length
        ? clipperExecutePaths(CL.ClipType.ctUnion, occluderMask, compFull)
        : [...compFull];
    }
  }

  // In 'both' mode, ensure borders always win over pockets where adjacent letters intersect
  let allPocketsUnion = [];
  for (let p = 0; p < pocketList.length; p++) {
    if (!useLayeredMasking && borderTotalPaths.length) {
      pocketList[p] = clipperExecutePaths(CL.ClipType.ctDifference, pocketList[p], borderTotalPaths);
    }
    if (pocketList[p].length) {
      // Leave a crisp 0.20mm micro-moat inside the raised border so the border edge reads razor-sharp
      const moatPocket = clipperOffsetPaths(pocketList[p], -0.20, CL.JoinType.jtMiter, 2.2);
      pocketList[p] = moatPocket;
      if (moatPocket.length) {
        allPocketsUnion = allPocketsUnion.length
          ? clipperExecutePaths(CL.ClipType.ctUnion, allPocketsUnion, moatPocket)
          : moatPocket;
      }
    }
  }

  // Generate subtle interior texture polygons clipped inside the letter pockets
  let textureTotalPaths = [];
  if (cfg.pattern !== 'none' && texRaise > 0.05 && allPocketsUnion.length > 0) {
    if (cfg.pattern === 'concentric') {
      for (const pocket of pocketList) {
        if (!pocket.length) continue;
        const ripples = buildConcentricRipplesForPocket(pocket, cfg.patternPitchMm);
        if (ripples.length) {
          textureTotalPaths = textureTotalPaths.length
            ? clipperExecutePaths(CL.ClipType.ctUnion, textureTotalPaths, ripples)
            : ripples;
        }
      }
    } else {
      const pocketBBox = computeCPathsBBox(allPocketsUnion);
      const patternField = generatePatternFieldCPaths(
        cfg.pattern,
        pocketBBox,
        cfg.patternPitchMm,
        cfg.patternAngleDeg
      );
      if (patternField.length) {
        const clipped = clipperExecutePaths(CL.ClipType.ctIntersection, allPocketsUnion, patternField);
        textureTotalPaths = filterTinyPatternShards(clipped, 0.22);
      }
    }
  }

  // Extrude 3 clean watertight 3D meshes:
  // Slight 0.06mm sink of texture & border into base eliminates WebGL coplanar Z-fighting
  // and guarantees clean positive-volume slicing across every slicer layer plane!
  const sink = 0.06;
  const baseTree = clipperExecuteTree(CL.ClipType.ctUnion, baseUnion);
  const borderTree = borderTotalPaths.length
    ? clipperExecuteTree(CL.ClipType.ctUnion, borderTotalPaths)
    : null;
  const textureTree = textureTotalPaths.length
    ? clipperExecuteTree(CL.ClipType.ctUnion, textureTotalPaths)
    : null;

  const baseGeo = extrudePolyTreeToGeometry(baseTree, 0, baseH);
  const textureGeo = textureTree
    ? extrudePolyTreeToGeometry(textureTree, Math.max(0.02, baseH - sink), baseH + texRaise)
    : null;
  const borderGeo = borderTree
    ? extrudePolyTreeToGeometry(borderTree, Math.max(0.02, baseH - sink), baseH + borderRaise)
    : null;

  const finalBBox = computeCPathsBBox(baseUnion);
  const totalHeightMm = baseH + borderRaise;
  const textureTopMm = texRaise > 0 ? baseH + texRaise : baseH;

  let triCount = 0;
  for (const g of [baseGeo, textureGeo, borderGeo]) {
    if (g) triCount += g.attributes.position.count / 3;
  }

  // Check if entire print is 1 single connected island (or report island count)
  const islandCount = extractIslandsFromPolyTree(baseTree).length;

  return {
    baseGeo,
    textureGeo,
    borderGeo,
    stats: {
      widthMm: finalBBox.width,
      depthMm: finalBBox.height,
      totalHeightMm,
      baseTopMm: baseH,
      textureTopMm,
      borderTopMm: totalHeightMm,
      triangles: Math.round(triCount),
      islandCount,
      letterCount: layout.letterCount,
      rowCount: layout.rowCount
    }
  };
}

/* ============================================================================
 * Binary STL Exporter (Three.js Y-up -> Standard Slicer Z-up mm)
 * ============================================================================ */

export function exportGeometriesToBinarySTL(geometries) {
  const valid = geometries.filter(Boolean);
  let totalTris = 0;
  for (const g of valid) {
    totalTris += g.attributes.position.count / 3;
  }

  const buffer = new ArrayBuffer(84 + totalTris * 50);
  const view = new DataView(buffer);

  const headerStr = 'Printable Words Studio Binary STL (Units: mm, Z-up, Single Flat Print)';
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < headerStr.length ? headerStr.charCodeAt(i) : 0);
  }
  view.setUint32(80, totalTris, true);

  let offset = 84;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  for (const g of valid) {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      // Transform Three (x, y, z) -> Slicer Z-up (x, -z, y)
      vA.set(pos.getX(i), -pos.getZ(i), pos.getY(i));
      vB.set(pos.getX(i + 1), -pos.getZ(i + 1), pos.getY(i + 1));
      vC.set(pos.getX(i + 2), -pos.getZ(i + 2), pos.getY(i + 2));

      ab.subVectors(vB, vA);
      cb.subVectors(vC, vA);
      ab.cross(cb).normalize();

      view.setFloat32(offset, ab.x, true);
      view.setFloat32(offset + 4, ab.y, true);
      view.setFloat32(offset + 8, ab.z, true);

      view.setFloat32(offset + 12, vA.x, true);
      view.setFloat32(offset + 16, vA.y, true);
      view.setFloat32(offset + 20, vA.z, true);

      view.setFloat32(offset + 24, vB.x, true);
      view.setFloat32(offset + 28, vB.y, true);
      view.setFloat32(offset + 32, vB.z, true);

      view.setFloat32(offset + 36, vC.x, true);
      view.setFloat32(offset + 40, vC.y, true);
      view.setFloat32(offset + 44, vC.z, true);

      view.setUint16(offset + 48, 0, true);
      offset += 50;
    }
  }

  return buffer;
}
