import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { getCachedEmojiSvg, graphemeToTwemojiHexCandidates } from './emojiResolver.js?v=9';

const CLIPPER_SCALE = 1000;
const parsedUnitCache = new Map();
const svgLoader = new SVGLoader();
const tmpColor = new THREE.Color();

function parseSvgColorToRgb(colorStr) {
  if (!colorStr || colorStr === 'none') return { r: 30, g: 30, b: 30 };
  try {
    tmpColor.setStyle(colorStr);
    return {
      r: Math.round(tmpColor.r * 255),
      g: Math.round(tmpColor.g * 255),
      b: Math.round(tmpColor.b * 255)
    };
  } catch (_) {
    return { r: 30, g: 30, b: 30 };
  }
}

function rgbDistance(a, b) {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function getParsedSvgUnitLayers(grapheme, svgText) {
  const cacheKey = graphemeToTwemojiHexCandidates(grapheme)[0] || grapheme;
  if (parsedUnitCache.has(cacheKey)) return parsedUnitCache.get(cacheKey);

  const svgData = svgLoader.parse(svgText);
  const layers = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  for (const shapePath of svgData.paths || []) {
    const style = shapePath.userData?.style || {};
    const hasFill = style.fill && style.fill !== 'none' && Number(style.fillOpacity ?? 1) > 0.05;
    const hasStroke =
      style.stroke &&
      style.stroke !== 'none' &&
      Number(style.strokeOpacity ?? 1) > 0.05 &&
      Number(style.strokeWidth || 0) > 0;
    if (!hasFill && !hasStroke) continue;

    const subPolys = [];
    for (const subPath of shapePath.subPaths || []) {
      const rawPts = subPath.getPoints(16);
      if (!rawPts || rawPts.length < 2) continue;
      const pts = [];
      for (let i = 0; i < rawPts.length; i++) {
        const x = rawPts[i].x;
        const y = -rawPts[i].y; // Flip SVG Y-down to Cartesian Y-up
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        pts.push({ x, y });
      }
      if (pts.length >= 2) subPolys.push(pts);
    }

    if (subPolys.length > 0) {
      layers.push({
        subPolys,
        hasFill,
        fill: style.fill,
        fillRule: style.fillRule,
        hasStroke,
        stroke: style.stroke,
        strokeWidth: Number(style.strokeWidth || 0)
      });
    }
  }

  if (!layers.length || !Number.isFinite(minX)) {
    parsedUnitCache.set(cacheKey, null);
    return null;
  }

  const unit = {
    layers,
    minX,
    maxX,
    minY,
    maxY,
    svgH: Math.max(1e-3, maxY - minY),
    svgCx: (minX + maxX) * 0.5
  };
  parsedUnitCache.set(cacheKey, unit);
  return unit;
}

/**
 * Converts a cached Twemoji SVG into normalized Clipper polygons `{ outerCPaths, detailCPaths }`
 * in physical mm coordinates (scaled by CLIPPER_SCALE = 1000, resting on y = 0).
 */
export function buildEmojiClipperData(
  grapheme,
  capHeightMm,
  emojiStyle = 'detailed',
  borderWidthMm = 1.25
) {
  const CL = window.ClipperLib;
  if (!CL) return null;

  const svgText = getCachedEmojiSvg(grapheme);
  if (!svgText) return null;

  const unit = getParsedSvgUnitLayers(grapheme, svgText);
  if (!unit) return null;

  const targetH = capHeightMm * 0.96;
  const scale = targetH / unit.svgH;

  const clipExec = (clipType, subj, clip = null, ft = CL.PolyFillType.pftNonZero) => {
    if (!subj || !subj.length) {
      if (clipType === CL.ClipType.ctUnion && clip && clip.length) {
        return clipExec(CL.ClipType.ctUnion, clip, null, ft);
      }
      return [];
    }
    if (clipType === CL.ClipType.ctDifference && (!clip || !clip.length)) return subj;
    if (clipType === CL.ClipType.ctIntersection && (!clip || !clip.length)) return [];

    const c = new CL.Clipper();
    c.AddPaths(subj, CL.PolyType.ptSubject, true);
    if (clip && clip.length) c.AddPaths(clip, CL.PolyType.ptClip, true);
    const out = new CL.Paths();
    c.Execute(clipType, out, ft, ft);
    return out;
  };

  const clipOffsetClosed = (paths, deltaMm, jt = CL.JoinType.jtRound) => {
    if (!paths || !paths.length) return [];
    if (Math.abs(deltaMm) < 1e-4) return paths;
    const normIn = clipExec(CL.ClipType.ctUnion, paths, null, CL.PolyFillType.pftNonZero);
    if (!normIn.length) return [];
    const co = new CL.ClipperOffset(2.2, 0.04 * CLIPPER_SCALE);
    co.AddPaths(normIn, jt, CL.EndType.etClosedPolygon);
    const res = new CL.Paths();
    co.Execute(res, deltaMm * CLIPPER_SCALE);
    return res.length
      ? clipExec(CL.ClipType.ctUnion, res, null, CL.PolyFillType.pftPositive)
      : [];
  };

  const clipStrokeOpen = (paths, halfWidthMm) => {
    if (!paths || !paths.length) return [];
    const co = new CL.ClipperOffset(2.0, 0.04 * CLIPPER_SCALE);
    co.AddPaths(paths, CL.JoinType.jtRound, CL.EndType.etOpenRound);
    const res = new CL.Paths();
    co.Execute(res, Math.max(0.32, halfWidthMm) * CLIPPER_SCALE);
    return res.length
      ? clipExec(CL.ClipType.ctUnion, res, null, CL.PolyFillType.pftPositive)
      : [];
  };

  const pathsAreaMm2 = (paths) => {
    let area = 0;
    for (const p of paths) {
      area += CL.Clipper.Area(p) / (CLIPPER_SCALE * CLIPPER_SCALE);
    }
    return area;
  };

  const toScaledPath = (pts, closeDedup = true) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const X = Math.round((pts[i].x - unit.svgCx) * scale * CLIPPER_SCALE);
      const Y = Math.round((pts[i].y - unit.minY) * scale * CLIPPER_SCALE);
      if (!out.length || out[out.length - 1].X !== X || out[out.length - 1].Y !== Y) {
        out.push({ X, Y });
      }
    }
    if (closeDedup && out.length > 1 && out[0].X === out[out.length - 1].X && out[0].Y === out[out.length - 1].Y) {
      out.pop();
    }
    return out;
  };

  const layerEntries = [];
  for (const layer of unit.layers) {
    let layerCPaths = [];

    if (layer.hasFill) {
      const fillPaths = [];
      for (const sp of layer.subPolys) {
        const cp = toScaledPath(sp, true);
        if (cp.length >= 3) fillPaths.push(cp);
      }
      if (fillPaths.length) {
        const ft = layer.fillRule === 'evenodd'
          ? CL.PolyFillType.pftEvenOdd
          : CL.PolyFillType.pftNonZero;
        layerCPaths = clipExec(CL.ClipType.ctUnion, fillPaths, null, ft);
      }
    }

    if (layer.hasStroke) {
      const strokeSubPaths = [];
      for (const sp of layer.subPolys) {
        const cp = toScaledPath(sp, false);
        if (cp.length >= 2) strokeSubPaths.push(cp);
      }
      if (strokeSubPaths.length) {
        const halfW = Math.max(0.36, layer.strokeWidth * scale * 0.5);
        const stroked = clipStrokeOpen(strokeSubPaths, halfW);
        if (stroked.length) {
          layerCPaths = layerCPaths.length
            ? clipExec(CL.ClipType.ctUnion, layerCPaths, stroked)
            : stroked;
        }
      }
    }

    if (layerCPaths.length > 0) {
      layerEntries.push({
        rgb: parseSvgColorToRgb(layer.hasFill ? layer.fill : layer.stroke),
        cPaths: layerCPaths
      });
    }
  }

  if (!layerEntries.length) return null;

  let outerCPaths = [];
  for (const entry of layerEntries) {
    outerCPaths = outerCPaths.length
      ? clipExec(CL.ClipType.ctUnion, outerCPaths, entry.cPaths)
      : entry.cPaths;
  }
  if (!outerCPaths.length) return null;

  if (emojiStyle === 'silhouette' || layerEntries.length <= 1) {
    return { outerCPaths, detailCPaths: [] };
  }

  // Compute front-to-back visible color regions so covered base layers don't bleed through
  let coveredMask = [];
  const colorBuckets = [];

  for (let i = layerEntries.length - 1; i >= 0; i--) {
    const entry = layerEntries[i];
    const vis = coveredMask.length
      ? clipExec(CL.ClipType.ctDifference, entry.cPaths, coveredMask)
      : entry.cPaths;
    coveredMask = coveredMask.length
      ? clipExec(CL.ClipType.ctUnion, coveredMask, entry.cPaths)
      : entry.cPaths;

    if (!vis.length) continue;

    let merged = false;
    for (const bucket of colorBuckets) {
      if (rgbDistance(entry.rgb, bucket.rgb) < 42) {
        bucket.cPaths = clipExec(CL.ClipType.ctUnion, bucket.cPaths, vis);
        merged = true;
        break;
      }
    }
    if (!merged) {
      colorBuckets.push({ rgb: entry.rgb, cPaths: vis, areaMm2: 0 });
    }
  }

  if (colorBuckets.length <= 1) {
    return { outerCPaths, detailCPaths: [] };
  }

  for (const b of colorBuckets) {
    b.areaMm2 = Math.max(0, pathsAreaMm2(b.cPaths));
  }
  colorBuckets.sort((a, b) => b.areaMm2 - a.areaMm2);

  const totalArea = Math.max(1, pathsAreaMm2(outerCPaths));
  const safeCore = clipOffsetClosed(outerCPaths, -(borderWidthMm + 0.42));
  if (!safeCore.length) {
    return { outerCPaths, detailCPaths: [] };
  }

  let details = [];

  // 1. Small high-contrast foreground features (eyes, mouth, sunglasses, pepperoni, rocket window)
  for (const bucket of colorBuckets) {
    if (bucket.areaMm2 >= 0.12 && bucket.areaMm2 < totalArea * 0.32) {
      const inside = clipExec(CL.ClipType.ctIntersection, bucket.cPaths, safeCore);
      if (inside.length && pathsAreaMm2(inside) >= bucket.areaMm2 * 0.42) {
        // Slight +0.10mm thickening ensures thin SVG eyelashes/mouth lines print cleanly on 0.4mm nozzles
        const printSafe = clipExec(
          CL.ClipType.ctIntersection,
          clipOffsetClosed(inside, 0.10),
          safeCore
        );
        if (printSafe.length) {
          details = details.length
            ? clipExec(CL.ClipType.ctUnion, details, printSafe)
            : printSafe;
        }
      }
    }
  }

  // 2. Crisp 0.84mm raised boundary seams between major color blocks (rocket nosecone/fins, pizza crust, flags)
  const majorBuckets = colorBuckets.filter((b) => b.areaMm2 >= totalArea * 0.10).slice(0, 6);
  if (majorBuckets.length >= 2) {
    const expanded = majorBuckets.map((b) => clipOffsetClosed(b.cPaths, 0.42));
    for (let i = 0; i < expanded.length; i++) {
      for (let j = i + 1; j < expanded.length; j++) {
        const overlap = clipExec(CL.ClipType.ctIntersection, expanded[i], expanded[j]);
        if (overlap.length) {
          const seam = clipExec(CL.ClipType.ctIntersection, overlap, safeCore);
          if (seam.length) {
            details = details.length
              ? clipExec(CL.ClipType.ctUnion, details, seam)
              : seam;
          }
        }
      }
    }
  }

  if (!details.length) {
    return { outerCPaths, detailCPaths: [] };
  }

  // Filter out microscopic crumbs (< 0.24 mm²)
  const cTree = new CL.Clipper();
  cTree.AddPaths(details, CL.PolyType.ptSubject, true);
  const polyTree = new CL.PolyTree();
  cTree.Execute(CL.ClipType.ctUnion, polyTree, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);

  const cleanDetails = [];
  const visitNode = (outerNode) => {
    const contour = outerNode.Contour();
    if (!contour || contour.length < 3) return;
    let netArea = Math.abs(CL.Clipper.Area(contour)) / (CLIPPER_SCALE * CLIPPER_SCALE);
    const holes = [];
    for (const hNode of outerNode.Childs()) {
      const hc = hNode.Contour();
      if (hc && hc.length >= 3) {
        netArea -= Math.abs(CL.Clipper.Area(hc)) / (CLIPPER_SCALE * CLIPPER_SCALE);
        holes.push(hc);
      }
      for (const nested of hNode.Childs()) visitNode(nested);
    }
    if (netArea >= 0.24) {
      cleanDetails.push(contour, ...holes);
    }
  };
  for (const top of polyTree.Childs()) visitNode(top);

  return { outerCPaths, detailCPaths: cleanDetails };
}
