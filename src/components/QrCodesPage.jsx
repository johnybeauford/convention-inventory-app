import React, { useState } from "react";
import QRCode from "qrcode";
import { QRBox } from "./QRBox";
import { Icon } from "./Icon";
import { S, NAVY } from "../styles";

// Change this one value if you get the exact official jw.org blue hex —
// it controls the color of every QR code on this page.
const BRAND_BLUE = "#0072CE";
// A lighter tint of the brand blue, used for the department "ribbon"
// section headers in the browsing list.
const RIBBON_BLUE = "#4DA6E0";

// Turns a department name into a safe DOM id for the "jump to group" nav.
function deptSlug(name) {
  return "qr-dept-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

// Same "how many codes does this item get" logic used on-screen, kept as
// its own helper so the bare print-all grid can compute it for every
// item in the catalog, not just whichever ones happen to be expanded
// or match the current search box.
function codesForItem(item) {
  const stored = item.qrCount != null ? item.qrCount : item.perUnitQr ? Math.max(Number(item.total) || 0, 1) : 1;
  const n = Math.max(parseInt(stored, 10) || 1, 1);
  if (n > 1) {
    return Array.from({ length: n }, (_, i) => ({
      key: `${item.id}-${i + 1}`,
      payload: JSON.stringify({ name: item.name, unit: i + 1 }),
      label: `${item.name} #${i + 1} of ${n}`,
    }));
  }
  return [{ key: item.id, payload: JSON.stringify({ name: item.name }), label: item.name }];
}

// ---------------------------------------------------------------
// "Print on Label Sheets" — builds a real PDF laid out for pre-cut
// adhesive label stock (the 2in x 2in, 20-per-sheet square label
// sheets, 4 across x 5 down on an 8.5x11 sheet — the same standard
// template family most vendors, including Premium Label Supply, use
// for this size) and hands it to the OS share sheet, the same
// Web-Share-API-first pattern already proven out for printing orders
// in OrdersPage.jsx. No new npm dependency is added for this — the
// PDF is hand-written raw PDF syntax, and the QR codes are rendered
// with the same QRCode.toCanvas() already used on-screen by QRBox,
// then re-used as a JPEG image embedded directly in the PDF.
// ---------------------------------------------------------------
const LABEL_PAGE_W = 612; // 8.5in @ 72pt/in
const LABEL_PAGE_H = 792; // 11in
const LABEL_QR_PIXELS = 300; // canvas render resolution, for a crisp scan at print size
const LABEL_QR_SIZE_PT = 98; // QR footprint inside each 144x144pt (2in) cell
const PDF_BRAND_COLOR_RGB = [0, 0.447, 0.808]; // ~#0072CE, same blue used everywhere else

// Shared text content for every branding-sticker style below, so the
// four designs stay in sync if the wordmark or tagline ever changes.
const BRAND_WORDMARK_TEXT = "CEPC-LUBBOCK";
const BRAND_WORDMARK_LS = 0.05;
const BRAND_TAGLINE_TEXT = "CONVENTION EQUIPMENT";
const BRAND_TAGLINE_LS = 0.12;
// Shared "please return to" tagline used by both sticker styles
// below, each of which places it differently (in the gap band for
// Rings, in the thick band for Final).
const BRAND_RETURN_TAGLINE = "PLEASE RETURN TO";

const BRAND_STICKER_STYLES = [
  { id: "final", label: "Final", hint: "Thick solid band, \"please return to\" + wordmark + \"convention equipment\"." },
  { id: "outlineRings", label: "Rings", hint: "Double thin ring, same wordmark + caption layout — low ink." },
];
const BRAND_STICKER_STYLE_LABELS = Object.fromEntries(BRAND_STICKER_STYLES.map((s) => [s.id, s.label]));

// Label-sheet format — Letter (8.5x11), 2"x2" square cells. Avery
// 22806 ("Print-to-the-Edge Square Labels") is the only stock this
// prints to now: 12 per sheet, 3 across x 4 down.
//
// gapX/gapY/marginX/marginY below come from Avery's own blank
// template for this stock (a Word .doc table with bookmarks named
// "Blank_MP1_panelN" — Avery's internal template-panel naming),
// cross-checked against where its borders actually land when that
// template is rendered to a page (not just the stated page-margin
// value in its XML, which turned out NOT to match: the doc's section
// properties say a 1025-twip left margin, but rendering the real
// template at 600dpi and measuring the border pixels directly shows
// the grid actually starting 900 twips from the left edge — so the
// measured, rendered position is what's used here, not the stated
// XML margin). Cell size, gaps and top margin all matched their
// stated XML values exactly: column gutter 900 twips, row gutter 839
// twips, top margin 900 twips (twips are 1/20 pt, so /20 gives the
// point values below). Net result is a grid centered on the page both
// ways (45pt margin on all four sides), with horizontal pitch 189pt
// (2.625") and vertical pitch 185.95pt (2.5826") — both standard Avery
// label pitches. Still worth a "Print Alignment Test" page against a
// real sheet before trusting a full batch, since manufacturing
// tolerances on die-cut labels vary — but this is measured from the
// manufacturer's own template, not a guess. QR codes print here too —
// a QR code is itself square, so this die-cut shape never clips one.
const LABEL_FORMATS = {
  avery22806: {
    id: "avery22806",
    label: 'Avery 22806 (2"x2", 12/sheet)',
    shape: "square",
    allowQr: true,
    cols: 3,
    rows: 4,
    cellW: 144,
    cellH: 144,
    gapX: 45, // 900 twips / 20 — column gutter between labels
    gapY: 41.95, // 839 twips / 20 — row gutter between labels
    marginX: 45, // measured left edge of column 1 (not the stale 1025-twip XML value — see above)
    marginY: 45, // 900 twips / 20 — top edge of row 1 (measured from page top)
  },
};
// Derives pitch from cell size + gap; marginX/marginY are used as
// given above when the format states them (as avery22806 now does,
// from the real template), and only auto-centered as a fallback for a
// format that doesn't supply its own.
for (const fmt of Object.values(LABEL_FORMATS)) {
  const gapX = fmt.gapX || 0;
  const gapY = fmt.gapY || 0;
  fmt.pitchX = fmt.cellW + gapX;
  fmt.pitchY = fmt.cellH + gapY;
  if (fmt.marginX == null) {
    fmt.marginX = (LABEL_PAGE_W - (fmt.cols * fmt.cellW + (fmt.cols - 1) * gapX)) / 2;
  }
  if (fmt.marginY == null) {
    fmt.marginY = (LABEL_PAGE_H - (fmt.rows * fmt.cellH + (fmt.rows - 1) * gapY)) / 2;
  }
  fmt.perSheet = fmt.cols * fmt.rows;
}

// PDF's base-14 fonts only reliably cover plain ASCII, so "smart"
// punctuation is normalized and anything else outside ASCII is
// dropped to "?" rather than risk a corrupted file. (Duplicated here,
// rather than imported, so this file keeps generating its PDF the
// same way OrdersPage.jsx does without the two files needing to share
// a module — small helpers, cheap to keep in sync by inspection.)
function labelPdfText(value) {
  const normalized = String(value ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[·•]/g, "-")
    .replace(/…/g, "...");
  let out = "";
  for (const ch of normalized) {
    out += ch.codePointAt(0) <= 127 ? ch : "?";
  }
  return out.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

// How wide one character renders relative to the flat average used by
// labelPdfTextWidth — only consulted by the curved-text renderer
// below, where each character gets its own reserved arc slot and a
// uniform average (fine for a whole straight line, where it's the
// total that matters) leaves a visible gap after any narrow letter.
// Not exhaustive — just the common outliers in this file's all-caps
// wordmark/captions — everything else uses the flat average (1).
function pdfCharRelativeWidth(ch) {
  if ("IJL1!'.|".includes(ch)) return 0.42;
  if (ch === " ") return 0.62;
  if ("MW".includes(ch)) return 1.25;
  return 1;
}

// Real per-character width (as a fraction of the font's own em size,
// i.e. matching the /Widths entries the PDF itself declares) for the
// two embedded fonts (F4 = Anton, F5 = Gelasio Italic) — used in place
// of labelPdfTextWidth's flat 0.56/0.66 guess wherever the real glyph
// metrics are known, since we have them for these two fonts. Falls
// back to 0.5 em for any character the subset doesn't include (there
// shouldn't be any in practice — the subsets cover A-Z, space, hyphen,
// and digits, which is everything these stickers ever draw).
function pdfEmbeddedFontCharWidth(font, ch) {
  const table = font === "F4" ? ANTON_WIDTHS : GELASIO_ITALIC_WIDTHS;
  const idx = ch.charCodeAt(0) - 32;
  const w = idx >= 0 && idx < table.length ? table[idx] : 0;
  return (w || 500) / 1000;
}

// Standard Adobe AFM character widths (1000-unit em space) for the
// built-in, non-embedded PDF fonts F1 (Helvetica) and F2
// (Helvetica-Bold) — used instead of a flat per-character average so
// a string's measured width (and therefore its centering) is actually
// correct for THAT string. A flat average is close enough for
// wrapping (slightly early/late line breaks don't show), but for
// centering two different short captions against the same point (e.g.
// "Folding" above "Table (6ft)") it's exactly where a flat average
// falls apart — narrow characters like "(", ")", "i", "l", "t" vs wide
// ones like "m", "w", "M", "W" pull the real centered position
// noticeably off from the flat-average guess, in different directions
// for different strings, which is what made two wrapped lines of the
// same label look misaligned with each other instead of both
// centered on the same axis.
const HELVETICA_WIDTHS_1000 = {
  32: 278, 33: 278, 34: 355, 35: 556, 36: 556, 37: 889, 38: 667, 39: 191, 40: 333, 41: 333,
  42: 389, 43: 584, 44: 278, 45: 333, 46: 278, 47: 278, 48: 556, 49: 556, 50: 556, 51: 556,
  52: 556, 53: 556, 54: 556, 55: 556, 56: 556, 57: 556, 58: 278, 59: 278, 60: 584, 61: 584,
  62: 584, 63: 556, 64: 1015, 65: 667, 66: 667, 67: 722, 68: 722, 69: 667, 70: 611, 71: 778,
  72: 722, 73: 278, 74: 500, 75: 667, 76: 556, 77: 833, 78: 722, 79: 778, 80: 667, 81: 778,
  82: 722, 83: 667, 84: 611, 85: 722, 86: 667, 87: 944, 88: 667, 89: 667, 90: 611, 91: 278,
  92: 278, 93: 278, 94: 469, 95: 556, 96: 333, 97: 556, 98: 556, 99: 500, 100: 556, 101: 556,
  102: 278, 103: 556, 104: 556, 105: 222, 106: 222, 107: 500, 108: 222, 109: 833, 110: 556,
  111: 556, 112: 556, 113: 556, 114: 333, 115: 500, 116: 278, 117: 556, 118: 500, 119: 722,
  120: 500, 121: 500, 122: 500, 123: 334, 124: 260, 125: 334, 126: 584,
};
const HELVETICA_BOLD_WIDTHS_1000 = {
  32: 278, 33: 333, 34: 474, 35: 556, 36: 556, 37: 889, 38: 722, 39: 238, 40: 333, 41: 333,
  42: 389, 43: 584, 44: 278, 45: 333, 46: 278, 47: 278, 48: 556, 49: 556, 50: 556, 51: 556,
  52: 556, 53: 556, 54: 556, 55: 556, 56: 556, 57: 556, 58: 333, 59: 333, 60: 584, 61: 584,
  62: 584, 63: 611, 64: 975, 65: 722, 66: 722, 67: 722, 68: 722, 69: 667, 70: 611, 71: 778,
  72: 722, 73: 278, 74: 556, 75: 722, 76: 611, 77: 833, 78: 722, 79: 778, 80: 667, 81: 778,
  82: 722, 83: 667, 84: 611, 85: 722, 86: 667, 87: 944, 88: 667, 89: 667, 90: 611, 91: 333,
  92: 278, 93: 333, 94: 584, 95: 556, 96: 333, 97: 556, 98: 611, 99: 556, 100: 611, 101: 556,
  102: 333, 103: 611, 104: 611, 105: 278, 106: 278, 107: 556, 108: 278, 109: 889, 110: 611,
  111: 611, 112: 611, 113: 611, 114: 389, 115: 556, 116: 333, 117: 611, 118: 556, 119: 778,
  120: 556, 121: 556, 122: 500, 123: 389, 124: 280, 125: 389, 126: 584,
};
function labelPdfTextWidth(text, size, bold) {
  const table = bold ? HELVETICA_BOLD_WIDTHS_1000 : HELVETICA_WIDTHS_1000;
  const str = String(text);
  let total = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    total += (table[code] ?? 556) / 1000;
  }
  return total * size;
}

// Solves for the largest font size at which a fixed string (with
// optional letter-spacing) fits within targetWidth — used for the
// brand sticker's single-line wordmark, where a fixed scale-off-cell-
// size formula let the text overflow the inner ring on the smaller
// label formats (a hardcoded size that happened to fit one string
// length is the wrong approach for text that never changes but has
// to fit very differently sized circles/rectangles).
function labelPdfFitFontSize(text, targetWidth, bold, letterSpacingFactor) {
  const str = String(text);
  const perUnitWidth = labelPdfTextWidth(str, 1, bold) + (letterSpacingFactor || 0) * str.length;
  return perUnitWidth > 0 ? targetWidth / perUnitWidth : 12;
}

// Same idea as labelPdfFitFontSize, but for text curving around a
// circle of the given radius: solves for the font size whose total
// arc length (characters + letter-spacing) fits within maxAngleDeg of
// that circle, instead of fitting a straight-line width.
function labelPdfFitCurvedFontSize(text, radius, maxAngleDeg, bold, letterSpacingFactor) {
  const str = String(text);
  const n = str.length;
  if (n === 0) return 12;
  const perCharFactor = (bold ? 0.66 : 0.56) + (letterSpacingFactor || 0);
  const arcBudget = radius * ((maxAngleDeg * Math.PI) / 180);
  return arcBudget / (n * perCharFactor);
}

// Builds the repeating ring inscription for the retro badge's outer
// ring (e.g. "CEPC * CEPC * ..."), picking how many repeats of `unit`
// tile the full circumference at a target size, then solving the
// exact font size so that many repeats close the loop with no gap or
// overlap — same fit-to-arc idea as labelPdfFitCurvedFontSize, but for
// a whole repeating ring instead of one pass of a single string.
function labelPdfFitRingText(unit, radius, targetSize, bold, letterSpacingFactor, maxSize) {
  const perCharFactor = (bold ? 0.66 : 0.56) + (letterSpacingFactor || 0);
  const circumference = radius * 2 * Math.PI;
  const unitArcAtTarget = unit.length * perCharFactor * targetSize;
  let n = Math.max(3, Math.round(circumference / unitArcAtTarget));
  let size = circumference / (n * unit.length * perCharFactor);
  if (size > maxSize) {
    n += 1;
    size = circumference / (n * unit.length * perCharFactor);
  }
  return { text: unit.repeat(n), size };
}

// Same idea as labelPdfFitRingText, but tiling a straight line instead
// of a full circle (the square/rect formats' top ring edge) — picks
// at least `minRepeats` whole copies of `unit` and solves the size so
// they fill maxWidth, instead of a naive floor at a fixed size (which
// could land on just one repeat and look sparse/off-center).
function labelPdfFitRepeatingLineText(unit, maxWidth, targetSize, bold, letterSpacingFactor, minRepeats, maxSize) {
  const perCharFactor = (bold ? 0.66 : 0.56) + (letterSpacingFactor || 0);
  const unitWidthAtTarget = unit.length * perCharFactor * targetSize;
  const n = Math.max(minRepeats, Math.floor(maxWidth / unitWidthAtTarget));
  const size = Math.min(maxWidth / (n * unit.length * perCharFactor), maxSize);
  return { text: unit.repeat(n).trim(), size };
}

// Wraps by actually measuring each candidate line against
// labelPdfTextWidth (the same estimate used to size/center the text),
// rather than an independent character-count heuristic — the two
// previously used different width factors, which let long bold lines
// (especially at the 4x5 format's larger font size) overflow past
// their cell's edge instead of wrapping.
function labelPdfWrapText(text, maxWidthPt, fontSize, bold) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (labelPdfTextWidth(candidate, fontSize, bold) > maxWidthPt && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

// Renders a QR payload to a small square JPEG and resolves with its
// raw bytes as a "binary string" (one JS character per byte, value
// 0-255) — exactly what atob() produces, and exactly what the PDF
// byte-offset trick below needs: every character used while building
// the PDF is guaranteed to be a single byte, so string length can be
// used directly as a byte offset, image bytes included.
function renderQrJpegBinary(payload) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    QRCode.toCanvas(
      canvas,
      payload,
      { width: LABEL_QR_PIXELS, margin: 1, color: { dark: BRAND_BLUE, light: "#ffffff" } },
      (err) => {
        if (err) return reject(err);
        try {
          const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
          const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
          resolve({ binary: atob(base64), width: canvas.width, height: canvas.height });
        } catch (e) {
          reject(e);
        }
      }
    );
  });
}

// Bottom-left-origin (PDF coordinate space) box for a slot within one
// sheet of the given format, reading left-to-right, top-to-bottom —
// matching how the labels are physically die-cut on the sheet.
function labelCellBox(slot, fmt) {
  const col = slot % fmt.cols;
  const row = Math.floor(slot / fmt.cols);
  // Step by each cell's pitch (cell size + any gap), not just its raw
  // size — for formats with no gap (gapX/gapY unset) pitch equals
  // cellW/cellH and this is unchanged from before.
  const x0 = fmt.marginX + col * fmt.pitchX;
  const y1 = LABEL_PAGE_H - fmt.marginY - row * fmt.pitchY;
  const y0 = y1 - fmt.cellH;
  return { x0, y0, x1: x0 + fmt.cellW, y1, cx: x0 + fmt.cellW / 2, cy: y0 + fmt.cellH / 2 };
}

// A rounded rectangle's path, corners as cubic-bezier quarter-arcs
// (same kappa approximation as pdfCirclePathD) — used for the
// alignment-test outline on square-die formats, so the printed guide
// matches the label's own rounded die-cut corner instead of a sharp
// one. A radius of 0 (or omitted) falls back to a plain sharp-cornered
// rectangle.
function pdfRoundedRectPathD(x, y, w, h, r) {
  if (!r) {
    return `${x.toFixed(2)} ${y.toFixed(2)} m ${(x + w).toFixed(2)} ${y.toFixed(2)} l ${(x + w).toFixed(2)} ${(y + h).toFixed(2)} l ${x.toFixed(2)} ${(y + h).toFixed(2)} l h`;
  }
  const k = r * 0.5523;
  const x1 = x + r;
  const x2 = x + w - r;
  const y1 = y + r;
  const y2 = y + h - r;
  return (
    `${x1.toFixed(2)} ${y.toFixed(2)} m ` +
    `${x2.toFixed(2)} ${y.toFixed(2)} l ` +
    `${(x2 + k).toFixed(2)} ${y.toFixed(2)} ${(x + w).toFixed(2)} ${(y1 - k).toFixed(2)} ${(x + w).toFixed(2)} ${y1.toFixed(2)} c ` +
    `${(x + w).toFixed(2)} ${y2.toFixed(2)} l ` +
    `${(x + w).toFixed(2)} ${(y2 + k).toFixed(2)} ${(x2 + k).toFixed(2)} ${(y + h).toFixed(2)} ${x2.toFixed(2)} ${(y + h).toFixed(2)} c ` +
    `${x1.toFixed(2)} ${(y + h).toFixed(2)} l ` +
    `${(x1 - k).toFixed(2)} ${(y + h).toFixed(2)} ${x.toFixed(2)} ${(y2 + k).toFixed(2)} ${x.toFixed(2)} ${y2.toFixed(2)} c ` +
    `${x.toFixed(2)} ${y1.toFixed(2)} l ` +
    `${x.toFixed(2)} ${(y1 - k).toFixed(2)} ${(x1 - k).toFixed(2)} ${y.toFixed(2)} ${x1.toFixed(2)} ${y.toFixed(2)} c h`
  );
}

function pdfRoundedRectStrokeOps(x, y, w, h, r, color, lineWidth) {
  return { type: "strokepath", color, lineWidth, d: `${pdfRoundedRectPathD(x, y, w, h, r)} S` };
}

// A circle's path, built from 4 cubic-bezier quarter-arcs (the
// standard kappa ~= 0.5523 approximation) — raw PDF has no built-in
// circle primitive. Shared by the filled badge background and the
// thin stroked ring drawn on top of it.
function pdfCirclePathD(cx, cy, r) {
  const k = r * 0.5523;
  return (
    `${(cx + r).toFixed(2)} ${cy.toFixed(2)} m ` +
    `${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c ` +
    `${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c ` +
    `${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c ` +
    `${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c h`
  );
}

function pdfCircleFillOps(cx, cy, r, color) {
  return { type: "path", color, d: `${pdfCirclePathD(cx, cy, r)} f` };
}

function pdfCircleStrokeOps(cx, cy, r, color, lineWidth) {
  return { type: "strokepath", color, lineWidth, d: `${pdfCirclePathD(cx, cy, r)} S` };
}

// A filled rectangle as a "path" op (rather than the simpler "rect"
// op type) so it lands in the same fills pass as circle/path fills —
// needed wherever a rectangle has to layer correctly against other
// fills (e.g. a white cutout on top of a solid band, or a divider bar
// drawn after one), since all "rect" ops are drawn before any "path"
// ops regardless of array order.
function pdfRectFillOps(x, y, w, h, color) {
  const d = `${x.toFixed(2)} ${y.toFixed(2)} m ${(x + w).toFixed(2)} ${y.toFixed(2)} l ${(x + w).toFixed(2)} ${(y + h).toFixed(2)} l ${x.toFixed(2)} ${(y + h).toFixed(2)} l h f`;
  return { type: "path", color, d };
}

// Strokes a rectangle's 4 edges as plain lines instead of one
// "strokerect" op, with the two vertical sides interrupted across
// [gapY0, gapY1] — used for a ring/box whose sides would otherwise
// run behind the edge-to-edge wordmark strip. The content-stream
// builder draws every "strokerect" op (and every other stroke) AFTER
// all fills, no matter what order the ops were pushed in, so a strip
// drawn as a fill can never cover a strokerect crossing through it —
// the only way to keep that stroke from showing through the open
// counters of the wordmark letters (the "C", the "K") is to not draw
// it there at all.
function pdfRectStrokeOpsWithBandGap(x, y, w, h, color, lineWidth, gapY0, gapY1) {
  const ops = [];
  const top = y + h;
  // Top/bottom edges: only drawn where they actually fall outside the
  // gap (they normally do, for how this is used today, but this stays
  // correct even if that ever changes).
  if (top <= gapY0 || top >= gapY1) {
    ops.push({ type: "line", x1: x, y1: top, x2: x + w, y2: top, color, lineWidth });
  }
  if (y <= gapY0 || y >= gapY1) {
    ops.push({ type: "line", x1: x, y1: y, x2: x + w, y2: y, color, lineWidth });
  }
  // Left/right edges: split around the gap instead of skipped outright,
  // since (unlike the top/bottom edges) they normally span straight
  // through it.
  for (const side of [x, x + w]) {
    if (top > gapY1) ops.push({ type: "line", x1: side, y1: Math.max(gapY1, y), x2: side, y2: top, color, lineWidth });
    if (y < gapY0) ops.push({ type: "line", x1: side, y1: y, x2: side, y2: Math.min(gapY0, top), color, lineWidth });
  }
  return ops;
}

// A circular arc's path, approximated as a short polyline (standard
// math angle convention: 0deg = right, 90deg = up, matching PDF's
// y-up space directly) — enough segments at these label sizes to look
// like a smooth curve once stroked, without needing a true bezier arc.
function pdfArcPathD(cx, cy, r, startDeg, endDeg, segments) {
  const n = segments || 24;
  const toRad = (d) => (d * Math.PI) / 180;
  let d = "";
  for (let i = 0; i <= n; i++) {
    const t = startDeg + ((endDeg - startDeg) * i) / n;
    const x = cx + r * Math.cos(toRad(t));
    const y = cy + r * Math.sin(toRad(t));
    d += `${x.toFixed(2)} ${y.toFixed(2)} ${i === 0 ? "m" : "l"} `;
  }
  return d.trim();
}

function pdfArcStrokeOps(cx, cy, r, startDeg, endDeg, color, lineWidth, segments) {
  return { type: "strokepath", color, lineWidth, d: `${pdfArcPathD(cx, cy, r, startDeg, endDeg, segments)} S` };
}

// The shape of a horizontal rectangular band (from pdfY=yTop down to
// pdfY=yBottom) intersected with a circle of radius r centered at
// (cx,cy) — i.e. what's left of a full-bleed horizontal rectangle
// once it's clipped to a round die cut. Both sticker styles' edge-to-
// edge "CEPC-LUBBOCK" strip (and its two divider bars) are drawn with
// this on a circle-shaped label, so the strip's ends follow the
// sticker's own curve instead of square corners poking out past it.
// The top and bottom edges stay straight chords; the left and right
// edges follow the circle's own arc between those chords.
function pdfCircleClippedBandPathD(cx, cy, r, yTop, yBottom, segments) {
  const hw = (y) => Math.sqrt(Math.max(0, r * r - (y - cy) * (y - cy)));
  const hwTop = hw(yTop);
  const hwBottom = hw(yBottom);
  const angAt = (x, y) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  const topLeft = { x: cx - hwTop, y: yTop };
  const topRight = { x: cx + hwTop, y: yTop };
  const bottomLeft = { x: cx - hwBottom, y: yBottom };
  const bottomRight = { x: cx + hwBottom, y: yBottom };
  const rightArc = pdfArcPathD(cx, cy, r, angAt(topRight.x, topRight.y), angAt(bottomRight.x, bottomRight.y), segments).replace(
    /^(\S+ \S+) m/,
    "$1 l"
  );
  // The left side's start/end angles (from atan2) sit just past +-180
  // deg, straddling the wraparound point — interpolating from one
  // straight to the other the naive way sweeps the LONG way around
  // (through the bottom, right, and top, ~335deg) instead of the short
  // hop through the left pole (~25deg) that mirrors the right arc
  // above. That's not just a cosmetic miss: the resulting self-
  // intersecting, nearly-doubled-up circle outline is what caused the
  // outer ring's stroke (drawn later, from the exact same circle) to
  // silently blank out this fill in both tested PDF renderers. Un-
  // wrapping the end angle by +-360 so the two angles are within
  // 180deg of each other forces pdfArcPathD's linear interpolation to
  // take that same short way.
  let leftStartDeg = angAt(bottomLeft.x, bottomLeft.y);
  let leftEndDeg = angAt(topLeft.x, topLeft.y);
  if (leftEndDeg - leftStartDeg > 180) leftEndDeg -= 360;
  else if (leftEndDeg - leftStartDeg < -180) leftEndDeg += 360;
  const leftArc = pdfArcPathD(cx, cy, r, leftStartDeg, leftEndDeg, segments).replace(/^(\S+ \S+) m/, "$1 l");
  return (
    `${topLeft.x.toFixed(2)} ${topLeft.y.toFixed(2)} m ` +
    `${topRight.x.toFixed(2)} ${topRight.y.toFixed(2)} l ${rightArc} ` +
    `${bottomLeft.x.toFixed(2)} ${bottomLeft.y.toFixed(2)} l ${leftArc} h`
  );
}

// A simple 5-point star path (outer/inner radius alternating points),
// rotationDeg=90 puts the first point straight up. Used for the small
// star accents flanking the retro badge's wordmark band.
function pdfStarPathD(cx, cy, outerR, innerR, rotationDeg) {
  const points = 5;
  const rot = ((rotationDeg || 90) * Math.PI) / 180;
  let d = "";
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = rot + (Math.PI * i) / points;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    d += `${x.toFixed(2)} ${y.toFixed(2)} ${i === 0 ? "m" : "l"} `;
  }
  return `${d.trim()} h`;
}

function pdfStarFillOps(cx, cy, outerR, innerR, color) {
  return { type: "path", color, d: `${pdfStarPathD(cx, cy, outerR, innerR)} f` };
}

// The "cap" of a circle above or below a horizontal chord at distance
// `h` from center — an arc from one chord intersection to the other,
// closed with a straight line back across the chord. Filling the
// whole inner circle, then painting the two caps a different color,
// is how the retro badge's middle band meets the ring with no gap
// anywhere along its height (a plain rectangle inscribed in a circle
// always leaves a sliver at the corners; this doesn't).
function pdfCircleCapPathD(cx, cy, r, h, isUpper, segments) {
  const ratio = Math.max(-1, Math.min(1, h / r));
  const theta0 = (Math.asin(ratio) * 180) / Math.PI;
  const startDeg = isUpper ? theta0 : -theta0;
  const endDeg = isUpper ? 180 - theta0 : -(180 - theta0);
  return `${pdfArcPathD(cx, cy, r, startDeg, endDeg, segments)} h`;
}

function pdfCircleCapFillOps(cx, cy, r, h, isUpper, color, segments) {
  return { type: "path", color, d: pdfCircleCapPathD(cx, cy, r, h, isUpper, segments) };
}

// ---- Embedded fonts: Anton (wordmark/caption) and Gelasio Italic
// weight 550 ("please return to" tagline), subsetted to just the
// glyphs these stickers use (A-Z, space, hyphen, 0-9). Ported from
// the user-supplied reference fonts (fonts/Anton-Regular.ttf,
// fonts/Gelasio-Italic[wght].ttf) because a literal port of the SVG's
// Anton font-size numbers onto a standard PDF font (Helvetica-Bold)
// overflowed badly -- Anton's glyphs run roughly 40-60% narrower per
// character than Helvetica-Bold's at the same nominal size, since
// it's a condensed display face. Embedding the real fonts (rather
// than fudging the font size against a wrong-shaped substitute) is
// the only way to both fit the text and match the reference look.
const ANTON_FONT_B64 =
  "AAEAAAARAQAABAAQR0RFRgArACUAAChAAAAAHEdQT1NEdkx1AAAoXAAAACBHU1VCuPq49AAAKHwAAAAqT1MvMpy7jHMAABWMAAAAYGNtYXABswGEAAAV7AAAAGBjdnQgPPN8qQAAJTwAAAC+ZnBnbWIvBYAAABZMAAAODGdhc3AAAAAQAAAoOAAAAAhnbHlmDJqqYwAAARwAABMKaGVhZCBt6rIAABSYAAAANmhoZWESrgXNAAAVaAAAACRobXR4iWcH0gAAFNAAAACYbG9jYVXnWl4AABRIAAAAUG1heHABjA8nAAAUKAAAACBuYW1lJ1Q9igAAJfwAAAHKcG9zdAHmA2EAACfIAAAAcHByZXBVwLKwAAAkWAAAAOEAAgAeAAADxAbgAAcACwAsQCkKAQQAAUwABAACAQQCaAAAAD1NBQMCAQE+AU4AAAkIAAcABxEREQYKGSszEyETIQMjAxMzAyMeqgJVp/6zGdQWL6BNEAbg+SABHP7kAjUDfwADAE4AAAOuBuAAEAAZACMAQkA/CQEFAiIBBAUCTAACAAUEAgVpAAMDAF8AAAA9TQcBBAQBXwYBAQE+AU4bGgAAIR8aIxsjGRcTEQAQAA8hCAoXKzMRITIWFRUUBgcWFhUUAgYjAzMyNjU1NCMjEzI1NTQmIyMRFk4B3cCvWVt3UUCom4VIMRxLSiOJLT5BFgbgu9dNfJoYHt2fq/8AjgRJTDWxVftmgtxLV/4CAgABAED/8AOkBvAAIAA7QDgAAgMFAwIFgAAFBAMFBH4AAwMBYQABAUNNAAQEAGIGAQAARABOAQAdHBkXEhANDAgGACABIAcKFisFIiY1ERASMzIWFhURIRE0JiMiBhURFBYzMjY1ESERFAYB6L/py+V9w3D+oigqMSIrKC0lAWLqEO7WAywBAAEQXLeL/tABBE83Rzv8j0k8SjsBPf6z6NEAAgBOAAADsAbgAAkAEgAnQCQAAwMAXwAAAD1NAAICAV8EAQEBPgFOAAASEAwKAAkACCEFChcrMxEhMhYVERQCIwMzMjURNCYjI04B5L7Ar9t2PWEvSCcG4NPL/Mj6/vABN14DjFgzAAABAE4AAAMlBuAACwAvQCwAAgADBAIDZwABAQBfAAAAPU0ABAQFXwYBBQU+BU4AAAALAAsREREREQcKGyszESERIREhESERIRFOAsD+pgFM/rQBcQbg/qz+qf61/m3+qQABAE4AAAMOBuAACQApQCYAAgADBAIDZwABAQBfAAAAPU0FAQQEPgROAAAACQAJEREREQYKGiszESERIREhESERTgLA/qIBTP60BuD+qf7o/q384gABAED/8AOoBvAAIAC7S7AfUFi1HwEABAFMG7UfAQcEAUxZS7AJUFhAJgACAwYDAnIABgAFBAYFZwADAwFhAAEBQ00ABAQAYQcIAgAARABOG0uwH1BYQCcAAgMGAwIGgAAGAAUEBgVnAAMDAWEAAQFDTQAEBABhBwgCAABEAE4bQCsAAgMGAwIGgAAGAAUEBgVnAAMDAWEAAQFDTQAHBz5NAAQEAGEIAQAARABOWVlAFwEAHh0cGxoZFhQPDQoJBgQAIAEgCQoWKwUgEREQITIWEhUhNTQmIyIGFREUFjMyNjU1IxEhESMnBgG5/ocBsLK+SP6oHzE9JyU2OCVeAa6NPFwQAhwC9wHtj/7uxZw5TVIx/KtHWVlJ+wEw+/+UpAABAE4AAAOwBuAACwAnQCQAAQAEAwEEZwIBAAA9TQYFAgMDPgNOAAAACwALEREREREHChsrMxEhETMRIREhESMRTgFepgFe/qKmBuD9iwJ1+SADHvziAAEAPgAAAZIG4AADABlAFgAAAD1NAgEBAT4BTgAAAAMAAxEDChcrMxEhET4BVAbg+SAAAQAm//ADggbgABIAK0AoAAEDAgMBAoAAAwM9TQACAgBiBAEAAEQATgEADg0LCQYFABIBEgUKFisFIiYmNREhERQWMzI1ESERFAYGAdR3xHMBXCUpTwFjbsIQXLWEAbn+XC44YQVL+tiMzW8AAQBOAAAD2QbgAAoAJUAiCQYDAwIAAUwBAQAAPU0EAwICAj4CTgAAAAoAChISEQUKGSszESEREyEDEyEDEU4BXKQBYsXu/pPABuD9PwLB/Nr8RgNU/KwAAAEATgAAAxgG4AAFAB9AHAAAAD1NAAEBAmADAQICPgJOAAAABQAFEREEChgrMxEhESERTgFgAWoG4PpM/tQAAQBOAAAFqgbgAAwAJ0AkCwgDAwIAAUwBAQAAPU0FBAMDAgI+Ak4AAAAMAAwSERIRBgoaKzMRIRMTIREhEQMhAxFOAhiUkwId/r7K/sTWBuD7zwQx+SAE9PsMBPT7DAAAAQBOAAADrgbgAAkAJEAhCAMCAgABTAEBAAA9TQQDAgICPgJOAAAACQAJERIRBQoZKzMRIRMRIREhAxFOAWqiAVT+qLAG4Py1A0v5IANw/JAAAAIAQP/wA6QG8AANABgALUAqAAMDAWEAAQFDTQUBAgIAYQQBAABEAE4PDgEAFBIOGA8YCAYADQENBgoWKwUiJjURNDYzMhYVERQGAzI1ETQjIhURFBYB8tPf3dXV3d/QUE5YKBD/8QNE4urq4vy88f8BRJsDW4KF/KZSRwACAE4AAAOmBuAADAAVACtAKAADAAECAwFpAAQEAF8AAAA9TQUBAgI+Ak4AABUTDw0ADAAMJiEGChgrMxEhMhYWFRQGBiMjEREzMjY1NCYjI04B0ZKrSj6fko8UYiwrUCcG4ILwpqDtgv1HA/Vua2RtAAACADb/RQPPBvAAEQAhAC1AKhEQAgACAUwAAwMBYQABAUNNBAECAgBhAAAARABOExIbGRIhEyElIgUKGCsFJQYjIiY1ETQ2MzIWFREUBxcBMjY2NRE0JiMiBhURFBYWA1j+6DAzztnf09PfYpf+GSYhCR8zNCAJJLu4DfTqA1Pj7Ozj/K3afWABHThSJgM3OFlXOfzBI083AAIATgAAA6oG4AATABsAM0AwCQECBAFMAAQAAgEEAmkABQUAXwAAAD1NBgMCAQE+AU4AABsZFhQAEwATExohBwoZKzMRITIWFhUUBgcWFhURIRE0JiMREzMyNTQmIyNOAhyHii9JZVND/qU/RgJVSSAsUgbge92VkKwhEYNo/WYCsU0l/N0EVJ9nQAAAAQAq//ADigbwACsAakuwDVBYQCQABAUBBQRyAAECBQECfgAFBQNhAAMDQ00AAgIAYgYBAABEAE4bQCUABAUBBQQBgAABAgUBAn4ABQUDYQADA0NNAAICAGIGAQAARABOWUATAQAfHRoZFxUKCAUEACsBKwcKFisFIiYRNSEVFBYzMjY1NCYmJycmNTQ2MzISESE1NCYjIgYVFBYXFx4CFRQCAfDx1QFcJS4wJSBPRp6x0cbyy/6aKSMqJyg7yz1mPrcQ8AEGrNw9RThAUW1jQpan1+Hs/v7++XkkKC8lJVY4wzqBq3v4/ucAAQAUAAADFgbgAAcAIUAeAgEAAAFfAAEBPU0EAQMDPgNOAAAABwAHERERBQoZKzMRIxEhESMR5dEDAtEFjgFS/q76cgABADn/8AORBuAAEwAkQCEDAQEBPU0AAgIAYgQBAABEAE4BABAPCwkFBAATARMFChYrBSImNREhERQWFjMyNjY1ESERFAYB5dzQAVYKJCgpJAkBVtAQ9/AFCfsFLFE0M1IsBPv69/D3AAEAFwAAA6kG4QAGACFAHgMBAgABTAEBAAA9TQMBAgI+Ak4AAAAGAAYSEQQKGCszAyETEyED8NkBT4FzAU/ZBuH7UgSu+R8AAAEAGwAABZcG4AAMACdAJAsGAwMDAAFMAgECAAA9TQUEAgMDPgNOAAAADAAMERISEQYKGiszAyETEyETEyEDIQMD2L0BWGFjAUheXgFcwP5aWFQG4PupBFf7qQRX+SADT/yxAAABABsAAAPFBuEACwAmQCMKBwQBBAIAAUwBAQAAPU0EAwICAj4CTgAAAAsACxISEgUKGSszEwMhExMhAxMhAwMbvZYBWFtRAVmWvP6cb3IDpQM8/aMCXfzE/FsCsP1QAAABAAoAAAOHBuAACAAjQCAHBAEDAgABTAEBAAA9TQMBAgI+Ak4AAAAIAAgSEgQKGCshEQEhExMhAREBI/7nAV1iYgFc/ugCQwSd/awCVPtj/b0AAQAgAAADJgbgAAkAL0AsBgEAAQEBAwICTAAAAAFfAAEBPU0AAgIDXwQBAwM+A04AAAAJAAkSERIFChkrMxEBIREhEQEhESABk/6UAt/+ZgGJAUAEXAFE/sz7mP68AAMALv/tA8YG9gAaACQAMACathQHAgUCAUxLsAxQWEAgBwECAAUEAgVpAAMDAWEAAQFFTQgBBAQAYQYBAABEAE4bS7ANUFhAIAcBAgAFBAIFaQADAwFhAAEBQ00IAQQEAGEGAQAARABOG0AgBwECAAUEAgVpAAMDAWEAAQFFTQgBBAQAYQYBAABEAE5ZWUAbJiUcGwEALColMCYwIR8bJBwkDw0AGgEaCQoWKwUiAhE1NDY3JiY1NTQ2MzIWFRQGBxYWFRUQAgMyNTQmIyIGFRQTMjU1NCYjIgYVFRQB+vjUQFZRROvg5uQ8WV841PhdJzY2J11gKzU3KBMBHAEEdYamLCGbcy7q1dvyf6wmMZ+Gdf78/uQEgag4ZGQ4qPzbm6FQWlpQoZsAAQAu/+cD0QbhACYATUBKGgEDBwFMAAQDAQMEAYAAAQIDAQJ+AAcAAwQHA2kABgYFXwAFBT1NAAICAGIIAQAARABOAQAeHBkYFxYVFBMRCwkFBAAmASYJChYrBSIkNREhFRQWFjMyNjURNCYmIyIVIREhESEVNjYzMh4CFRQOAgH6y/7/AW4LKCs5JAsmKmT+vQNH/gcaWTx4l1EfIWG7GcnQAQaXL1g4TTwBWitUOJEDqP62+CAxXKTYfJ//tmEAAgAS//8D4QbhAAoADQAyQC8NAQIBAwEAAgJMBQECAwEABAIAaAABAT1NBgEEBD4ETgAADAsACgAKERESEQcKGisFESERASERMxEjEQEzEQIc/fYBTQIkXl79ydABARcBEwS4+1v+2v7pAj0DdwABADwB/QJAAuUAAwAeQBsAAAEBAFcAAAABXwIBAQABTwAAAAMAAxEDChcrEzUhFTwCBAH96OgAAAIANv/wA9wG8AAjAC4Ae7UPAQMFAUxLsAxQWEAmAAEDAgIBcggBBQADAQUDaQAGBgRhAAQEQ00AAgIAYgcBAABEAE4bQCcAAQMCAwECgAgBBQADAQUDaQAGBgRhAAQEQ00AAgIAYgcBAABEAE5ZQBklJAEAKigkLiUuGxkTEQwKBgUAIwEjCQoWKwUiJiY1NSEVFBYWMzI2NREGBiMiJiY1NBI2MzIWFhURFAIGBgMyNTU0IyIGFRUUAfdvwHYBUwklKjsuGWRIkZ48VsmsuM5VH2LCkF1YPhgQTZpyviQsWDpBPQFhLjp16K6wAQeSffu9/iS3/ui+YgPjfdqCaVKOkAAAAQAZAAACaAbhAAsAKUAmBQECAAEBTAAAAQIBAAKAAAEBPU0DAQICPgJOAAAACwALFRMEChgrMxEGBiMRPgI3IRHzJH44NXppHAEbBUwrNQEZCDVdQvkfAAEARgABA74G4QAPAB9AHAAAAAFfAAEBPU0DAQICPgJOAAAADwAPERUEChgrNzYSEjc3IREhFRQGBwICA5EQaopAYv4PA3hGOXyTEQH2AawBcZrtAUbAatiC/ub90f7tAAIANv/wA9wG8AAjAC4Ae7UZAQYEAUxLsAxQWEAmAAIDBAMCcgAEAAYFBAZpAAMDAWEAAQFDTQgBBQUAYQcBAABEAE4bQCcAAgMEAwIEgAAEAAYFBAZpAAMDAWEAAQFDTQgBBQUAYQcBAABEAE5ZQBklJAEAKykkLiUuHRsWFBAPCwkAIwEjCQoWKwUiJiY1ETQSNjYzMhYWFRUhNTQmJiMiBhURNjYzMhYWFRQCBgMyNjU1NCMiFRUUAhG3z1UfYsKib8B2/q0JJCs7LhlkSJKdPFbJuT4YUV0Qffy8Ady3ARi+Yk2Zc74kLFg6QT3+ny85deiusP75kgFEaVKOkH3aggAAAQAn/+wDwQbjAC8Ah7UpAQMEAUxLsA1QWEAtAAYFBAUGcgABAwIDAQKAAAQAAwEEA2kABQUHYQAHBz1NAAICAGIIAQAARABOG0AuAAYFBAUGBIAAAQMCAwECgAAEAAMBBANpAAUFB2EABwc9TQACAgBiCAEAAEQATllAFwEAJSMeHRoYFRQSDwoIBQQALwEvCQoWKwUiJjU1IRUUFjMyNjU1NCYjIgYHETI2NTQjIgYVFSEmJjU0NjMgERQGBx4CFRACAeTp1AFpIz0+Ij1ZCxEGW2BWOCf+lAEB4ukBwkZfS0gW3RT2+Li5RmFpdyxbiAEBATxRX5VXQzUMIhDy4v4sgqkiJHCmdv74/uIAAQA6AAAD2wbnACMALkArAAEAAwABA4AAAAACYQACAj1NAAMDBF8FAQQEPgROAAAAIwAjGSYSKwYKGiszNTQ2Njc+AjU0JiMiFRUhJiY1NBI2MzIWFRQGBgcGBgchET5RgEdFfU8lOlj+jgEDUMu42/NQhE84aSgB4FSD0bNWVLHPgT5ZndcXOhu+AQmL9uSb6b9fQ4xQ/rQAAAIAKP/wA8wG8AANABsALUAqAAMDAWEAAQFDTQUBAgIAYQQBAABEAE4PDgEAFhQOGw8bCAYADQENBgoWKwUiJjURNBIzMhIVERQGAzI2NRE0JiMiBhURFBYB+t/z5+vs5vLgKS4bPDwbLxD66wMa+AEJ/vf4/Obr+gFESi4DZT5dXT78my5KAAAAAAEAAAAnAFgABwBgAAUAAgAwAGAAjQAAAJcODAAEAAEAAAAAADEAiADYAQwBPAFmAfYCIQI6AnACnAK7AusDFANSA4sD1wQdBJIEtAToBQwFPgVuBZcFxgZaBroG8QcNB48HuwfrCG0IbQj0CUEJhQABAAAAAh2yeHnZCF8PPPUADwgAAAAAANv/0roAAAAA3AesrP2V/WULrQs6AAAABgACAAAAAAAAA/4ATgPiAB4D1ABOA8sAQAPyAE4DSwBOAzEATgPhAEAD/gBOAdAAPgO7ACYDxwBOAy4ATgX4AE4D/ABOA+QAQAPHAE4D8wA2A9AATgOxACoDKgAUA8oAOQPBABcFsgAbA98AGwOSAAoDSAAgA/QALgP0AC4D9AASAn0APAP0ADYCpQAZA/QARgP0ADYB4AAAA/QAJwA6ACgAAQAACWn9XgAAC9f9lfxyC60AAQAAAAAAAAAAAAAAAAAAACUABAOqAZAABQAABTMEzQAAAJoFMwTNAAACzQBmA4QAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAbmV3dADAACAAWglp/V4AAAs8AqIAAAABAAAAAAXcBuAAAAAgAAMAAAACAAAAAwAAABQAAwABAAAAFAAEAEwAAAAKAAgAAgACACAALQA5AFr//wAAACAALQAwAEH//wAD//EAAP/AAAEAAAAAAAYAAAAAACYAIAAlACQAHQAcACIAIQAbAB+wACwgsABVWEVZICBLuAAOUUuwBlNaWLA0G7AoWWBmIIpVWLACJWG5CAAIAGNjI2IbISGwAFmwAEMjRLIAAQBDYEItsAEssCBgZi2wAiwjISMhLbADLCBkswMUFQBCQ7ATQyBgYEKxAhRDQrElA0OwAkNUeCCwDCOwAkNDYWSwBFB4sgICAkNgQrAhZRwhsAJDQ7IOFQFCHCCwAkMjQrITARNDYEIjsABQWGVZshYBAkNgQi2wBCywAyuwFUNYIyEjIbAWQ0MjsABQWGVZGyBkILDAULAEJlqyKAENQ0VjRbAGRVghsAMlWVJbWCEjIRuKWCCwUFBYIbBAWRsgsDhQWCGwOFlZILEBDUNFY0VhZLAoUFghsQENQ0VjRSCwMFBYIbAwWRsgsMBQWCBmIIqKYSCwClBYYBsgsCBQWCGwCmAbILA2UFghsDZgG2BZWVkbsAIlsAxDY7AAUliwAEuwClBYIbAMQxtLsB5QWCGwHkthuBAAY7AMQ2O4BQBiWVlkYVmwAStZWSOwAFBYZVlZIGSwFkMjQlktsAUsIEUgsAQlYWQgsAdDUFiwByNCsAgjQhshIVmwAWAtsAYsIyEjIbADKyBksQdiQiCwCCNCsAZFWBuxAQ1DRWOxAQ1DsAZgRWOwBSohILAIQyCKIIqwASuxMAUlsAQmUVhgUBthUllYI1khWSCwQFNYsAErGyGwQFkjsABQWGVZLbAHLLAJQyuyAAIAQ2BCLbAILLAJI0IjILAAI0JhsAJiZrABY7ABYLAHKi2wCSwgIEUgsA5DY7gEAGIgsABQWLBAYFlmsAFjYESwAWAtsAossgkOAENFQiohsgABAENgQi2wCyywAEMjRLIAAQBDYEItsAwsICBFILABKyOwAEOwBCVgIEWKI2EgZCCwIFBYIbAAG7AwUFiwIBuwQFlZI7AAUFhlWbADJSNhRESwAWAtsA0sICBFILABKyOwAEOwBCVgIEWKI2EgZLAkUFiwABuwQFkjsABQWGVZsAMlI2FERLABYC2wDiwgsAAjQrMNDAADRVBYIRsjIVkqIS2wDyyxAgJFsGRhRC2wECywAWAgILAPQ0qwAFBYILAPI0JZsBBDSrAAUlggsBAjQlktsBEsILAQYmawAWMguAQAY4ojYbARQ2AgimAgsBEjQiMtsBIsS1RYsQRkRFkksA1lI3gtsBMsS1FYS1NYsQRkRFkbIVkksBNlI3gtsBQssQASQ1VYsRISQ7ABYUKwEStZsABDsAIlQrEPAiVCsRACJUKwARYjILADJVBYsQEAQ2CwBCVCioogiiNhsBAqISOwAWEgiiNhsBAqIRuxAQBDYLACJUKwAiVhsBAqIVmwD0NHsBBDR2CwAmIgsABQWLBAYFlmsAFjILAOQ2O4BABiILAAUFiwQGBZZrABY2CxAAATI0SwAUOwAD6yAQEBQ2BCLbAVLACxAAJFVFiwEiNCIEWwDiNCsA0jsAZgQiBgtxgYAQARABMAQkJCimAgsBQjQrABYbEUCCuwiysbIlktsBYssQAVKy2wFyyxARUrLbAYLLECFSstsBkssQMVKy2wGiyxBBUrLbAbLLEFFSstsBwssQYVKy2wHSyxBxUrLbAeLLEIFSstsB8ssQkVKy2wKywjILAQYmawAWOwBmBLVFgjIC6wAV0bISFZLbAsLCMgsBBiZrABY7AWYEtUWCMgLrABcRshIVktsC0sIyCwEGJmsAFjsCZgS1RYIyAusAFyGyEhWS2wICwAsA8rsQACRVRYsBIjQiBFsA4jQrANI7AGYEIgYLABYbUYGAEAEQBCQopgsRQIK7CLKxsiWS2wISyxACArLbAiLLEBICstsCMssQIgKy2wJCyxAyArLbAlLLEEICstsCYssQUgKy2wJyyxBiArLbAoLLEHICstsCkssQggKy2wKiyxCSArLbAuLCA8sAFgLbAvLCBgsBhgIEMjsAFgQ7ACJWGwAWCwLiohLbAwLLAvK7AvKi2wMSwgIEcgILAOQ2O4BABiILAAUFiwQGBZZrABY2AjYTgjIIpVWCBHICCwDkNjuAQAYiCwAFBYsEBgWWawAWNgI2E4GyFZLbAyLACxAAJFVFixDgZFQrABFrAxKrEFARVFWDBZGyJZLbAzLACwDyuxAAJFVFixDgZFQrABFrAxKrEFARVFWDBZGyJZLbA0LCA1sAFgLbA1LACxDgZFQrABRWO4BABiILAAUFiwQGBZZrABY7ABK7AOQ2O4BABiILAAUFiwQGBZZrABY7ABK7AAFrQAAAAAAEQ+IzixNAEVKiEtsDYsIDwgRyCwDkNjuAQAYiCwAFBYsEBgWWawAWNgsABDYTgtsDcsLhc8LbA4LCA8IEcgsA5DY7gEAGIgsABQWLBAYFlmsAFjYLAAQ2GwAUNjOC2wOSyxAgAWJSAuIEewACNCsAIlSYqKRyNHI2EgWGIbIVmwASNCsjgBARUUKi2wOiywABawFyNCsAQlsAQlRyNHI2GxDABCsAtDK2WKLiMgIDyKOC2wOyywABawFyNCsAQlsAQlIC5HI0cjYSCwBiNCsQwAQrALQysgsGBQWCCwQFFYswQgBSAbswQmBRpZQkIjILAKQyCKI0cjRyNhI0ZgsAZDsAJiILAAUFiwQGBZZrABY2AgsAErIIqKYSCwBENgZCOwBUNhZFBYsARDYRuwBUNgWbADJbACYiCwAFBYsEBgWWawAWNhIyAgsAQmI0ZhOBsjsApDRrACJbAKQ0cjRyNhYCCwBkOwAmIgsABQWLBAYFlmsAFjYCMgsAErI7AGQ2CwASuwBSVhsAUlsAJiILAAUFiwQGBZZrABY7AEJmEgsAQlYGQjsAMlYGRQWCEbIyFZIyAgsAQmI0ZhOFktsDwssAAWsBcjQiAgILAFJiAuRyNHI2EjPDgtsD0ssAAWsBcjQiCwCiNCICAgRiNHsAErI2E4LbA+LLAAFrAXI0KwAyWwAiVHI0cjYbAAVFguIDwjIRuwAiWwAiVHI0cjYSCwBSWwBCVHI0cjYbAGJbAFJUmwAiVhuQgACABjYyMgWGIbIVljuAQAYiCwAFBYsEBgWWawAWNgIy4jICA8ijgjIVktsD8ssAAWsBcjQiCwCkMgLkcjRyNhIGCwIGBmsAJiILAAUFiwQGBZZrABYyMgIDyKOC2wQCwjIC5GsAIlRrAXQ1hQG1JZWCA8WS6xMAEUKy2wQSwjIC5GsAIlRrAXQ1hSG1BZWCA8WS6xMAEUKy2wQiwjIC5GsAIlRrAXQ1hQG1JZWCA8WSMgLkawAiVGsBdDWFIbUFlYIDxZLrEwARQrLbBDLLA6KyMgLkawAiVGsBdDWFAbUllYIDxZLrEwARQrLbBELLA7K4ogIDywBiNCijgjIC5GsAIlRrAXQ1hQG1JZWCA8WS6xMAEUK7AGQy6wMCstsEUssAAWsAQlsAQmICAgRiNHYbAMI0IuRyNHI2GwC0MrIyA8IC4jOLEwARQrLbBGLLEKBCVCsAAWsAQlsAQlIC5HI0cjYSCwBiNCsQwAQrALQysgsGBQWCCwQFFYswQgBSAbswQmBRpZQkIjIEewBkOwAmIgsABQWLBAYFlmsAFjYCCwASsgiophILAEQ2BkI7AFQ2FkUFiwBENhG7AFQ2BZsAMlsAJiILAAUFiwQGBZZrABY2GwAiVGYTgjIDwjOBshICBGI0ewASsjYTghWbEwARQrLbBHLLEAOisusTABFCstsEgssQA7KyEjICA8sAYjQiM4sTABFCuwBkMusDArLbBJLLAAFSBHsAAjQrIAAQEVFBMusDYqLbBKLLAAFSBHsAAjQrIAAQEVFBMusDYqLbBLLLEAARQTsDcqLbBMLLA5Ki2wTSywABZFIyAuIEaKI2E4sTABFCstsE4ssAojQrBNKy2wTyyyAABGKy2wUCyyAAFGKy2wUSyyAQBGKy2wUiyyAQFGKy2wUyyyAABHKy2wVCyyAAFHKy2wVSyyAQBHKy2wViyyAQFHKy2wVyyzAAAAQystsFgsswABAEMrLbBZLLMBAABDKy2wWiyzAQEAQystsFssswAAAUMrLbBcLLMAAQFDKy2wXSyzAQABQystsF4sswEBAUMrLbBfLLIAAEUrLbBgLLIAAUUrLbBhLLIBAEUrLbBiLLIBAUUrLbBjLLIAAEgrLbBkLLIAAUgrLbBlLLIBAEgrLbBmLLIBAUgrLbBnLLMAAABEKy2waCyzAAEARCstsGksswEAAEQrLbBqLLMBAQBEKy2wayyzAAABRCstsGwsswABAUQrLbBtLLMBAAFEKy2wbiyzAQEBRCstsG8ssQA8Ky6xMAEUKy2wcCyxADwrsEArLbBxLLEAPCuwQSstsHIssAAWsQA8K7BCKy2wcyyxATwrsEArLbB0LLEBPCuwQSstsHUssAAWsQE8K7BCKy2wdiyxAD0rLrEwARQrLbB3LLEAPSuwQCstsHgssQA9K7BBKy2weSyxAD0rsEIrLbB6LLEBPSuwQCstsHsssQE9K7BBKy2wfCyxAT0rsEIrLbB9LLEAPisusTABFCstsH4ssQA+K7BAKy2wfyyxAD4rsEErLbCALLEAPiuwQistsIEssQE+K7BAKy2wgiyxAT4rsEErLbCDLLEBPiuwQistsIQssQA/Ky6xMAEUKy2whSyxAD8rsEArLbCGLLEAPyuwQSstsIcssQA/K7BCKy2wiCyxAT8rsEArLbCJLLEBPyuwQSstsIossQE/K7BCKy2wiyyyCwADRVBYsAYbsgQCA0VYIyEbIVlZQiuwCGWwAyRQeLEFARVFWDBZLQBLuADIUlixAQGOWbABuQgACABjcLEAB0K3XQBGNgAjBgAqsQAHQkAOUwdLBDsILwYnBBsGBgoqsQAHQkAOWgVPAkMGNQQrAiEEBgoqsQANQr8VABMADwAMAAoABwAABgALKrEAE0K/AEAAQABAAEAAQABAAAYACyq5AAMAAESxJAGIUViwQIhYuQADAGREsSgBiFFYuAgAiFi5AAMAAERZG7EnAYhRWLoIgAABBECIY1RYuQADAABEWVlZWVlADlUFTQI9BjEEKQIdBAYOKrgB/4WwBI2xAgBEswVkBgBERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADIAMgAyADIG6gAABdwAAAbqAAAF3AAAAV8BXwE6AToGGAAABij/8AFfAV8BOgE6BhgGGAAAAAAGGAYo//D/8AFsAWwBFAEUBuAAAAbgBdwAAP8GBvD/8AbyBez/8P78AN8A3wC+AL4DyP++A9L/tADfAN8AvgC+ByYDHAfQBx8DHgcsAw4H0AcfAx4AAAAAAAcAWgADAAEECQAAAK4AAAADAAEECQABAAoArgADAAEECQACAA4AuAADAAEECQADADAAxgADAAEECQAEABoA9gADAAEECQAFAEYBEAADAAEECQAGABoBVgBDAG8AcAB5AHIAaQBnAGgAdAAgADIAMAAyADAAIABUAGgAZQAgAEEAbgB0AG8AbgAgAFAAcgBvAGoAZQBjAHQAIABBAHUAdABoAG8AcgBzACAAKABoAHQAdABwAHMAOgAvAC8AZwBpAHQAaAB1AGIALgBjAG8AbQAvAGcAbwBvAGcAbABlAGYAbwBuAHQAcwAvAEEAbgB0AG8AbgBGAG8AbgB0AC4AZwBpAHQAKQBBAG4AdABvAG4AUgBlAGcAdQBsAGEAcgAyAC4AMQAxADYAOwBuAGUAdwB0ADsAQQBuAHQAbwBuAC0AUgBlAGcAdQBsAGEAcgBBAG4AdABvAG4AIABSAGUAZwB1AGwAYQByAFYAZQByAHMAaQBvAG4AIAAyAC4AMQAxADYAOwAgAHQAdABmAGEAdQB0AG8AaABpAG4AdAAgACgAdgAxAC4AOAAuADMAKQBBAG4AdABvAG4ALQBSAGUAZwB1AGwAYQByAAAAAgAAAAAAAP7NAGYAAAAAAAAAAAAAAAAAAAAAAAAAAAAnAAAAJAAlACYAJwAoACkAKgArACwALQAuAC8AMAAxADIAMwA0ADUANgA3ADgAOQA6ADsAPAA9ABsAGAAXABAAHAAUABoAGQADABYAFQATAAEAAf//AA8AAQAAAAwAAAAAAAAAAgACAAEAEAABABIAGgABAAEAAAAKABwAHgABREZMVAAIAAQAAAAA//8AAAAAAAAAAQAAAAoAJgAoAAJERkxUAA5sYXRuABgABAAAAAD//wAAAAAAAAAAAAAAAA==";
const GELASIO_ITALIC_FONT_B64 =
  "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";
// Widths (1/1000 em), index 0 = char code 32 (space) through index 58 = char code 90 ('Z').
const ANTON_WIDTHS = [234, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 311, 0, 0, 494, 331, 494, 494, 494, 494, 494, 494, 494, 494, 0, 0, 0, 0, 0, 0, 0, 485, 479, 474, 493, 412, 399, 485, 499, 227, 466, 472, 397, 746, 498, 486, 472, 494, 477, 461, 396, 474, 469, 712, 484, 446, 410];
const GELASIO_ITALIC_WIDTHS = [247, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 376, 0, 0, 652, 456, 588, 584, 602, 560, 602, 527, 631, 602, 0, 0, 0, 0, 0, 0, 0, 709, 700, 674, 787, 683, 631, 761, 858, 417, 552, 749, 640, 974, 795, 770, 652, 770, 744, 602, 647, 791, 709, 1042, 751, 667, 640];
const ANTON_FONT_METRICS = {"flags": 32, "bbox": [-303, -326, 1459, 1403], "italicAngle": 0, "ascent": 1176, "descent": -329, "capHeight": 859};
const GELASIO_ITALIC_FONT_METRICS = {"flags": 96, "bbox": [-233, -316, 1446, 1178], "italicAngle": -8, "ascent": 928, "descent": -342, "capHeight": 693};

// Builds the three PDF objects a simple embedded TrueType font needs
// (a FontFile2 stream holding the raw sfnt binary, a FontDescriptor
// carrying its metrics, and the Font dict itself with a /Widths array
// for codes 32-90) and returns them as an array of object-number ->
// object-text entries, same shape buildLabelSheetPdfBytes already
// assembles its other objects from.
function pdfEmbeddedTrueTypeFontObjects(fontFileObjNum, descriptorObjNum, fontObjNum, baseFontName, binaryB64, widths, metrics) {
  const binary = atob(binaryB64);
  const fontFileObj =
    `${fontFileObjNum} 0 obj\n<< /Length ${binary.length} /Length1 ${binary.length} >>\nstream\n${binary}\nendstream\nendobj\n`;
  const descriptorObj =
    `${descriptorObjNum} 0 obj\n<< /Type /FontDescriptor /FontName /${baseFontName} /Flags ${metrics.flags} ` +
    `/FontBBox [${metrics.bbox.join(" ")}] /ItalicAngle ${metrics.italicAngle} /Ascent ${metrics.ascent} ` +
    `/Descent ${metrics.descent} /CapHeight ${metrics.capHeight} /StemV 80 /FontFile2 ${fontFileObjNum} 0 R >>\nendobj\n`;
  const fontObj =
    `${fontObjNum} 0 obj\n<< /Type /Font /Subtype /TrueType /BaseFont /${baseFontName} /FirstChar 32 /LastChar 90 ` +
    `/Widths [${widths.join(" ")}] /FontDescriptor ${descriptorObjNum} 0 R /Encoding /WinAnsiEncoding >>\nendobj\n`;
  return [fontFileObj, descriptorObj, fontObj];
}

// ---- Branding sticker designs (fixed — no free-text customization) -
// Four consistent designs to choose from — not a different ad-hoc
// message per sticker, which is what the old free-text generator
// produced. "Solid" is the original full-ink badge; "Outline",
// "Banner", and "Mark" are lower-ink alternatives for when a user
// wants to save toner on a big batch of prints.
// The physical die-cut shape of the chosen format wins over an
// entry's own chosen shape — a round label only ever shows a
// circular badge. Pulled out on its own so buildLabelSheetPdfBytes
// can also use it, to decide which "final" sticker image (square or
// circle) a sheet actually needs before embedding either one.
function brandDieShape(fmt, entryShape) {
  return fmt.shape === "circle" ? "circle" : entryShape || "square";
}

// The approved "Final" badge — ported directly from the user-supplied
// final_round.svg/final_square.svg reference artwork (200x200 design
// space, scaled to this cell's actual size): a solid brand-blue fill
// with a black-stroked outer edge, an inset white disc/square (also
// black-stroked) which "PLEASE RETURN TO" and "CONVENTION EQUIPMENT"
// sit inside near its top/bottom, and an edge-to-edge horizontal
// strip — two black bars sandwiching the blue "CEPC-LUBBOCK" wordmark
// — that spans the *entire* die, cutting straight across the blue
// fill on both sides, not just the white center. All positions/sizes
// below are the exact SVG numbers times `scale` (cell size / 200).
function pdfBrandStickerOpsFinal(box, fmt, dieShape) {
  const ops = [];
  const scale = Math.min(fmt.cellW, fmt.cellH) / 200;

  // The edge-to-edge strip (white background + two black bars + blue
  // wordmark) is identical for both die shapes, except a circle die
  // clips it to the sticker's own round outline.
  const stripTop = box.cy + (100 - 78) * scale;
  const stripBottom = box.cy - (122 - 100) * scale;
  const barTopY0 = box.cy + (100 - 83.5) * scale;
  const barBottomY1 = box.cy - (116.5 - 100) * scale;

  function pushEdgeToEdgeStrip(clipRadius) {
    if (clipRadius != null) {
      ops.push({ type: "path", color: [1, 1, 1], d: `${pdfCircleClippedBandPathD(box.cx, box.cy, clipRadius, stripTop, stripBottom)} f` });
      ops.push({ type: "path", color: [0, 0, 0], d: `${pdfCircleClippedBandPathD(box.cx, box.cy, clipRadius, stripTop, barTopY0)} f` });
      ops.push({ type: "path", color: [0, 0, 0], d: `${pdfCircleClippedBandPathD(box.cx, box.cy, clipRadius, barBottomY1, stripBottom)} f` });
    } else {
      ops.push(pdfRectFillOps(box.x0, stripBottom, fmt.cellW, stripTop - stripBottom, [1, 1, 1]));
      ops.push(pdfRectFillOps(box.x0, barTopY0, fmt.cellW, stripTop - barTopY0, [0, 0, 0]));
      ops.push(pdfRectFillOps(box.x0, stripBottom, fmt.cellW, barBottomY1 - stripBottom, [0, 0, 0]));
    }
  }

  if (dieShape === "circle") {
    const outerRadius = 100 * scale;
    const outerStrokeWidth = 2.6 * scale;
    const innerRadius = 74 * scale;
    const innerStrokeWidth = 3.2 * scale;
    ops.push(pdfCircleFillOps(box.cx, box.cy, outerRadius, PDF_BRAND_COLOR_RGB));
    ops.push(pdfCircleFillOps(box.cx, box.cy, innerRadius, [1, 1, 1]));
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, outerRadius, [0, 0, 0], outerStrokeWidth));
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, innerRadius, [0, 0, 0], innerStrokeWidth));
    // Strip goes on top of the border strokes (not before them) so the
    // opaque white/black band fully covers wherever a stroke crosses
    // through it, instead of leaving a sliver of stroke visible through
    // the open counters of the wordmark letters (the "C", the "K").
    pushEdgeToEdgeStrip(outerRadius);

    ops.push({
      type: "text",
      x: box.cx,
      y: box.cy + (100 - 113.2) * scale,
      text: BRAND_WORDMARK_TEXT,
      font: "F4",
      size: 30 * scale,
      blue: true,
      center: true,
    });
    ops.push({
      type: "curvedtext",
      cx: box.cx,
      cy: box.cy,
      radius: 61 * scale,
      text: BRAND_RETURN_TAGLINE,
      font: "F5",
      size: 11 * scale,
      letterSpacing: 1.2 * scale,
      side: "top",
    });
    ops.push({
      type: "curvedtext",
      cx: box.cx,
      cy: box.cy,
      radius: 67 * scale,
      text: BRAND_TAGLINE_TEXT,
      font: "F4",
      size: 10.5 * scale,
      letterSpacing: 1.1 * scale,
      side: "bottom",
    });
  } else {
    const outerX = box.x0 + 1 * scale;
    const outerY = box.y0 + 1 * scale;
    const outerSide = 198 * scale;
    const innerX = box.x0 + 24 * scale;
    const innerY = box.y0 + 24 * scale;
    const innerSide = 152 * scale;
    ops.push(pdfRectFillOps(box.x0, box.y0, fmt.cellW, fmt.cellH, PDF_BRAND_COLOR_RGB));
    ops.push(pdfRectFillOps(innerX, innerY, innerSide, innerSide, [1, 1, 1]));
    ops.push({ type: "strokerect", x: outerX, y: outerY, w: outerSide, h: outerSide, color: [0, 0, 0], lineWidth: 1.6 * scale });
    // The inner box border is stroked with a gap across the wordmark
    // band instead of a plain strokerect, so its sides don't show
    // through the open counters of the wordmark letters (the "C", the
    // "K") — a fill drawn after a strokerect can never cover it, since
    // every stroke renders after every fill regardless of push order.
    ops.push(...pdfRectStrokeOpsWithBandGap(innerX, innerY, innerSide, innerSide, [0, 0, 0], 2 * scale, stripBottom, stripTop));
    pushEdgeToEdgeStrip(null);

    ops.push({
      type: "text",
      x: box.cx,
      y: box.cy + (100 - 113.2) * scale,
      text: BRAND_WORDMARK_TEXT,
      font: "F4",
      size: 30 * scale,
      blue: true,
      center: true,
    });
    ops.push({
      type: "text",
      x: box.cx,
      y: box.cy + (100 - 56) * scale,
      text: BRAND_RETURN_TAGLINE,
      font: "F5",
      size: 10.5 * scale,
      center: true,
      letterSpacing: 1.2 * scale,
    });
    ops.push({
      type: "text",
      x: box.cx,
      y: box.cy + (100 - 153) * scale,
      text: BRAND_TAGLINE_TEXT,
      font: "F4",
      size: 12 * scale,
      center: true,
      letterSpacing: 1.1 * scale,
    });
  }
  return ops;
}

function pdfBrandStickerOps(box, fmt, entryShape, style) {
  // The physical die-cut shape of the chosen format wins, same
  // reasoning as the QR codes and the old text stickers — a round
  // label only ever shows a circular badge.
  const dieShape = brandDieShape(fmt, entryShape);
  switch (style) {
    case "final":
      return pdfBrandStickerOpsFinal(box, fmt, dieShape);
    case "outline":
      return pdfBrandStickerOpsOutline(box, fmt, dieShape);
    case "outlineRings":
      return pdfBrandStickerOpsOutlineRings(box, fmt, dieShape);
    case "outlineArc":
      return pdfBrandStickerOpsOutlineArc(box, fmt, dieShape);
    case "outlineFlourish":
      return pdfBrandStickerOpsOutlineFlourish(box, fmt, dieShape);
    case "retroBadge":
      return pdfBrandStickerOpsRetroBadge(box, fmt, dieShape);
    case "stripe":
      return pdfBrandStickerOpsStripe(box, fmt, dieShape);
    case "mark":
      return pdfBrandStickerOpsMark(box, fmt, dieShape);
    case "solid":
    default:
      return pdfBrandStickerOpsSolid(box, fmt, dieShape);
  }
}

// Original design: a solid brand-blue fill, a thin inset white ring
// for a bit of polish, the wordmark, a thin divider, and the tagline
// underneath. The most ink-heavy of the four.
function pdfBrandStickerOpsSolid(box, fmt, dieShape) {
  const ops = [];
  const cellW = fmt.cellW;
  const cellH = fmt.cellH;
  const minDim = Math.min(cellW, cellH);
  const pad = Math.max(3, Math.round(minDim * 0.035));
  const ringWidth = Math.max(1, minDim * 0.012);
  const ringInset = pad + Math.max(4, Math.round(minDim * 0.055));

  if (dieShape === "circle") {
    ops.push(pdfCircleFillOps(box.cx, box.cy, minDim / 2 - pad, PDF_BRAND_COLOR_RGB));
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, minDim / 2 - ringInset, [1, 1, 1], ringWidth));
  } else {
    ops.push({
      type: "rect",
      x: box.x0 + pad,
      y: box.y0 + pad,
      w: cellW - pad * 2,
      h: cellH - pad * 2,
      color: PDF_BRAND_COLOR_RGB,
    });
    ops.push({
      type: "strokerect",
      x: box.x0 + ringInset,
      y: box.y0 + ringInset,
      w: cellW - ringInset * 2,
      h: cellH - ringInset * 2,
      color: [1, 1, 1],
      lineWidth: ringWidth,
    });
  }

  // A circle only offers its full chord width right at vertical
  // center, so the text has to stay well inside that to avoid
  // brushing the curve on either side; a rectangle can use more of
  // its actual width. Solving for the fitting size directly (rather
  // than a fixed scale-with-cell-size formula) is what keeps this
  // working correctly across four very differently sized formats for
  // the same fixed string.
  const innerDiameter = dieShape === "circle" ? minDim - 2 * ringInset : cellW - 2 * ringInset;
  const widthBudgetFactor = dieShape === "circle" ? 0.78 : 0.88;
  const fitSize = labelPdfFitFontSize(
    BRAND_WORDMARK_TEXT,
    innerDiameter * widthBudgetFactor,
    true,
    BRAND_WORDMARK_LS
  );
  // Also capped relative to the cell itself, so a very large format
  // (the 4x5) doesn't blow the wordmark up just because the width
  // budget allows it — it should look like the same badge, scaled up,
  // not a different, oversized design.
  const wordmarkSize = Math.max(8, Math.min(fitSize, minDim * 0.13));

  // The tagline sits further from center than the wordmark, and on a
  // circle the chord available at that height is narrower than the
  // ring's full diameter — so it gets its own, more conservative
  // width budget rather than just scaling off the wordmark size.
  const taglineWidthBudgetFactor = dieShape === "circle" ? 0.52 : 0.82;
  const taglineFitSize = labelPdfFitFontSize(
    BRAND_TAGLINE_TEXT,
    innerDiameter * taglineWidthBudgetFactor,
    false,
    BRAND_TAGLINE_LS
  );
  // No lower floor here beyond what the fit calculation itself
  // allows — unlike the wordmark, forcing a minimum size previously
  // overrode the fit calculation on the smallest format and let the
  // tagline overflow its ring again. A slightly smaller tagline reads
  // fine; clipped text printed past the label's edge does not.
  const taglineSize = Math.min(taglineFitSize, wordmarkSize * 0.55);
  const dividerHalfWidth = minDim * 0.16;
  const dividerY = box.cy - wordmarkSize * 0.15;

  ops.push({
    type: "text",
    x: box.cx,
    y: box.cy + wordmarkSize * 0.35,
    text: BRAND_WORDMARK_TEXT,
    font: "F2",
    size: wordmarkSize,
    white: true,
    center: true,
    letterSpacing: wordmarkSize * BRAND_WORDMARK_LS,
  });
  ops.push({
    type: "line",
    x1: box.cx - dividerHalfWidth,
    y1: dividerY,
    x2: box.cx + dividerHalfWidth,
    y2: dividerY,
    color: [1, 1, 1],
    lineWidth: Math.max(0.6, minDim * 0.006),
  });
  ops.push({
    type: "text",
    x: box.cx,
    y: box.cy - wordmarkSize * 0.65 - taglineSize,
    text: BRAND_TAGLINE_TEXT,
    font: "F1",
    size: taglineSize,
    white: true,
    center: true,
    letterSpacing: taglineSize * BRAND_TAGLINE_LS,
  });
  return ops;
}

// Shared sizing for every outline-family design below (plain Outline,
// plus the Rings/Arc/Flourish variants) — the wordmark and tagline are
// sized against the usable space inside whatever ring sits at `pad`
// from the cell edge, same fit-to-width approach used everywhere else
// in this file.
function brandOutlineTextMetrics(box, fmt, dieShape, pad) {
  const cellW = fmt.cellW;
  const cellH = fmt.cellH;
  const minDim = Math.min(cellW, cellH);
  const innerDiameter = dieShape === "circle" ? minDim - 2 * pad : cellW - 2 * pad;
  const widthBudgetFactor = dieShape === "circle" ? 0.74 : 0.86;
  const fitSize = labelPdfFitFontSize(BRAND_WORDMARK_TEXT, innerDiameter * widthBudgetFactor, true, BRAND_WORDMARK_LS);
  const wordmarkSize = Math.max(8, Math.min(fitSize, minDim * 0.13));
  const taglineWidthBudgetFactor = dieShape === "circle" ? 0.5 : 0.8;
  const taglineFitSize = labelPdfFitFontSize(
    BRAND_TAGLINE_TEXT,
    innerDiameter * taglineWidthBudgetFactor,
    false,
    BRAND_TAGLINE_LS
  );
  const taglineSize = Math.min(taglineFitSize, wordmarkSize * 0.55);
  return { minDim, wordmarkSize, taglineSize };
}

// Wordmark (blue), divider (in `dividerColor`), and tagline (always
// plain black, not blue — the tagline reads as a caption under the
// mark rather than part of the ink-heavy brand color).
function brandOutlineTextOps(box, metrics, dividerColor) {
  const { minDim, wordmarkSize, taglineSize } = metrics;
  const dividerHalfWidth = minDim * 0.15;
  const dividerY = box.cy - wordmarkSize * 0.15;
  return [
    {
      type: "text",
      x: box.cx,
      y: box.cy + wordmarkSize * 0.35,
      text: BRAND_WORDMARK_TEXT,
      font: "F2",
      size: wordmarkSize,
      blue: true,
      center: true,
      letterSpacing: wordmarkSize * BRAND_WORDMARK_LS,
    },
    {
      type: "line",
      x1: box.cx - dividerHalfWidth,
      y1: dividerY,
      x2: box.cx + dividerHalfWidth,
      y2: dividerY,
      color: dividerColor,
      lineWidth: Math.max(0.6, minDim * 0.006),
    },
    {
      type: "text",
      x: box.cx,
      y: box.cy - wordmarkSize * 0.65 - taglineSize,
      text: BRAND_TAGLINE_TEXT,
      font: "F1",
      size: taglineSize,
      center: true,
      letterSpacing: taglineSize * BRAND_TAGLINE_LS,
    },
  ];
}

// Low-ink design 1: no fill at all — just a blue stroked ring, a blue
// wordmark, a thin blue divider, and a black tagline caption. Only a
// thin ring and some text ever get inked.
function pdfBrandStickerOpsOutline(box, fmt, dieShape) {
  const ops = [];
  const cellW = fmt.cellW;
  const cellH = fmt.cellH;
  const minDim = Math.min(cellW, cellH);
  const pad = Math.max(3, Math.round(minDim * 0.045));
  const ringWidth = Math.max(1.2, minDim * 0.016);

  if (dieShape === "circle") {
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, minDim / 2 - pad, PDF_BRAND_COLOR_RGB, ringWidth));
  } else {
    ops.push({
      type: "strokerect",
      x: box.x0 + pad,
      y: box.y0 + pad,
      w: cellW - pad * 2,
      h: cellH - pad * 2,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: ringWidth,
    });
  }

  const metrics = brandOutlineTextMetrics(box, fmt, dieShape, pad);
  ops.push(...brandOutlineTextOps(box, metrics, PDF_BRAND_COLOR_RGB));
  return ops;
}

// The approved "Rings" badge — ported directly from the user-supplied
// rings_round.svg/rings_square.svg reference artwork (same 200x200
// design space and `scale` convention as pdfBrandStickerOpsFinal
// above): a thin outer ring and a bolder inner ring (stroked only, no
// fill), "PLEASE RETURN TO" and "CONVENTION EQUIPMENT" riding in the
// gap between them (curved on the circle die, flat above/below the
// inner square on the square die), and the same edge-to-edge
// "CEPC-LUBBOCK" strip as the Final style, clipped to the OUTER ring
// only (not the inner one) so it crosses straight through it.
function pdfBrandStickerOpsOutlineRings(box, fmt, dieShape) {
  const ops = [];
  const scale = Math.min(fmt.cellW, fmt.cellH) / 200;

  const stripTop = box.cy + (100 - 78) * scale;
  const stripBottom = box.cy - (122 - 100) * scale;
  const barTopY0 = box.cy + (100 - 83.5) * scale;
  const barBottomY1 = box.cy - (116.5 - 100) * scale;

  function pushEdgeToEdgeStrip(clipRadius) {
    if (clipRadius != null) {
      ops.push({ type: "path", color: [1, 1, 1], d: `${pdfCircleClippedBandPathD(box.cx, box.cy, clipRadius, stripTop, stripBottom)} f` });
      ops.push({ type: "path", color: [0, 0, 0], d: `${pdfCircleClippedBandPathD(box.cx, box.cy, clipRadius, stripTop, barTopY0)} f` });
      ops.push({ type: "path", color: [0, 0, 0], d: `${pdfCircleClippedBandPathD(box.cx, box.cy, clipRadius, barBottomY1, stripBottom)} f` });
    } else {
      ops.push(pdfRectFillOps(box.x0, stripBottom, fmt.cellW, stripTop - stripBottom, [1, 1, 1]));
      ops.push(pdfRectFillOps(box.x0, barTopY0, fmt.cellW, stripTop - barTopY0, [0, 0, 0]));
      ops.push(pdfRectFillOps(box.x0, stripBottom, fmt.cellW, barBottomY1 - stripBottom, [0, 0, 0]));
    }
  }

  if (dieShape === "circle") {
    const outerRadius = 98 * scale;
    const outerWidth = 1.5 * scale;
    const innerRadius = 69 * scale;
    const innerWidth = 4 * scale;
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, outerRadius, PDF_BRAND_COLOR_RGB, outerWidth));
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, innerRadius, PDF_BRAND_COLOR_RGB, innerWidth));
    // Strip goes on top of the ring strokes (not before them) so the
    // opaque white/black band fully covers wherever the blue ring
    // crosses through it, instead of leaving a sliver of blue visible
    // through the open counters of the wordmark letters (the "C", the
    // "K").
    pushEdgeToEdgeStrip(outerRadius);

    ops.push({
      type: "curvedtext",
      cx: box.cx,
      cy: box.cy,
      radius: 79 * scale,
      text: BRAND_RETURN_TAGLINE,
      font: "F5",
      size: 13.5 * scale,
      letterSpacing: 1.6 * scale,
      side: "top",
    });
    ops.push({
      type: "curvedtext",
      cx: box.cx,
      cy: box.cy,
      radius: 91 * scale,
      text: BRAND_TAGLINE_TEXT,
      font: "F4",
      size: 15.5 * scale,
      letterSpacing: 2 * scale,
      side: "bottom",
    });
  } else {
    const outerX = box.x0 + 0.75 * scale;
    const outerY = box.y0 + 0.75 * scale;
    const outerSide = 198.5 * scale;
    const innerX = box.x0 + 30 * scale;
    const innerY = box.y0 + 30 * scale;
    const innerSide = 140 * scale;
    ops.push({ type: "strokerect", x: outerX, y: outerY, w: outerSide, h: outerSide, color: PDF_BRAND_COLOR_RGB, lineWidth: 1.5 * scale });
    // The inner ring is stroked with a gap across the wordmark band
    // instead of a plain strokerect, so its sides don't show through
    // the open counters of the wordmark letters (the "C", the "K") — a
    // fill drawn after a strokerect can never cover it, since every
    // stroke renders after every fill regardless of push order.
    ops.push(...pdfRectStrokeOpsWithBandGap(innerX, innerY, innerSide, innerSide, PDF_BRAND_COLOR_RGB, 4 * scale, stripBottom, stripTop));
    pushEdgeToEdgeStrip(null);

    ops.push({
      type: "text",
      x: box.cx,
      y: box.cy + (100 - 19.8) * scale,
      text: BRAND_RETURN_TAGLINE,
      font: "F5",
      size: 14 * scale,
      center: true,
      letterSpacing: 1.6 * scale,
    });
    ops.push({
      type: "text",
      x: box.cx,
      y: box.cy + (100 - 192) * scale,
      text: BRAND_TAGLINE_TEXT,
      font: "F4",
      size: 15.5 * scale,
      center: true,
      letterSpacing: 2 * scale,
    });
  }

  ops.push({
    type: "text",
    x: box.cx,
    y: box.cy + (100 - 114) * scale,
    text: BRAND_WORDMARK_TEXT,
    font: "F4",
    size: 32 * scale,
    blue: true,
    center: true,
  });
  return ops;
}

// Low-ink design 1c: a thin ring all the way around, plus a bold
// sweep of extra line weight across the bottom third — a little
// asymmetry and visual "movement" rather than a uniform line.
function pdfBrandStickerOpsOutlineArc(box, fmt, dieShape) {
  const ops = [];
  const cellW = fmt.cellW;
  const cellH = fmt.cellH;
  const minDim = Math.min(cellW, cellH);
  const pad = Math.max(3, Math.round(minDim * 0.045));
  const thinWidth = Math.max(1, minDim * 0.012);
  const boldWidth = Math.max(2.4, minDim * 0.05);

  if (dieShape === "circle") {
    const r = minDim / 2 - pad;
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, r, PDF_BRAND_COLOR_RGB, thinWidth));
    // Standard math angles in PDF's y-up space: 270deg is straight
    // down, so this sweeps across the bottom of the ring.
    ops.push(pdfArcStrokeOps(box.cx, box.cy, r, 200, 340, PDF_BRAND_COLOR_RGB, boldWidth));
  } else {
    ops.push({
      type: "strokerect",
      x: box.x0 + pad,
      y: box.y0 + pad,
      w: cellW - pad * 2,
      h: cellH - pad * 2,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: thinWidth,
    });
    // The analogous accent on a square/rect format: extra weight
    // along the bottom edge only.
    ops.push({
      type: "line",
      x1: box.x0 + pad,
      y1: box.y0 + pad,
      x2: box.x1 - pad,
      y2: box.y0 + pad,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: boldWidth,
    });
  }

  const metrics = brandOutlineTextMetrics(box, fmt, dieShape, pad);
  ops.push(...brandOutlineTextOps(box, metrics, PDF_BRAND_COLOR_RGB));
  return ops;
}

// Low-ink design 1d: a thin ring with small seal-like ticks crossing
// it at the four compass points — a bit of ornamental flair without
// adding any real ink (four short strokes).
function pdfBrandStickerOpsOutlineFlourish(box, fmt, dieShape) {
  const ops = [];
  const cellW = fmt.cellW;
  const cellH = fmt.cellH;
  const minDim = Math.min(cellW, cellH);
  const pad = Math.max(3, Math.round(minDim * 0.045));
  const ringWidth = Math.max(1, minDim * 0.013);
  const tickLen = minDim * 0.05;
  const tickWidth = Math.max(1, minDim * 0.016);

  if (dieShape === "circle") {
    const r = minDim / 2 - pad;
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, r, PDF_BRAND_COLOR_RGB, ringWidth));
    for (const deg of [0, 90, 180, 270]) {
      const rad = (deg * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      ops.push({
        type: "line",
        x1: box.cx + (r - tickLen / 2) * cosA,
        y1: box.cy + (r - tickLen / 2) * sinA,
        x2: box.cx + (r + tickLen / 2) * cosA,
        y2: box.cy + (r + tickLen / 2) * sinA,
        color: PDF_BRAND_COLOR_RGB,
        lineWidth: tickWidth,
      });
    }
  } else {
    ops.push({
      type: "strokerect",
      x: box.x0 + pad,
      y: box.y0 + pad,
      w: cellW - pad * 2,
      h: cellH - pad * 2,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: ringWidth,
    });
    const left = box.x0 + pad;
    const right = box.x1 - pad;
    const top = box.y1 - pad;
    const bottom = box.y0 + pad;
    ops.push({
      type: "line",
      x1: box.cx,
      y1: top - tickLen / 2,
      x2: box.cx,
      y2: top + tickLen / 2,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: tickWidth,
    });
    ops.push({
      type: "line",
      x1: box.cx,
      y1: bottom - tickLen / 2,
      x2: box.cx,
      y2: bottom + tickLen / 2,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: tickWidth,
    });
    ops.push({
      type: "line",
      x1: left - tickLen / 2,
      y1: box.cy,
      x2: left + tickLen / 2,
      y2: box.cy,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: tickWidth,
    });
    ops.push({
      type: "line",
      x1: right - tickLen / 2,
      y1: box.cy,
      x2: right + tickLen / 2,
      y2: box.cy,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: tickWidth,
    });
  }

  const metrics = brandOutlineTextMetrics(box, fmt, dieShape, pad);
  ops.push(...brandOutlineTextOps(box, metrics, PDF_BRAND_COLOR_RGB));
  return ops;
}

// Retro badge: a thick ring with "CEPC" inscribed all the way around
// it, a slim wordmark band across the middle, and a flat "please
// return" caption on the white — styled after a classic varsity/seal
// badge, kept clean rather than busy (no stars or other ornament).
// More ink than the outline-family designs (the ring and band are
// both solid-filled), but still a single, consistent, pre-designed
// mark rather than free text.
const BRAND_RETURN_TEXT = "PLEASE RETURN";
const BRAND_RETURN_TO_TEXT = "TO";
const BRAND_RING_UNIT = "CEPC  -  ";

function pdfBrandStickerOpsRetroBadge(box, fmt, dieShape) {
  const ops = [];
  const cellW = fmt.cellW;
  const cellH = fmt.cellH;
  const minDim = Math.min(cellW, cellH);

  if (dieShape === "circle") {
    const outerPad = Math.max(3, minDim * 0.025);
    const ringOuterR = minDim / 2 - outerPad;
    const ringWidth = minDim * 0.12;
    const innerR = ringOuterR - ringWidth;
    const ringCenterR = ringOuterR - ringWidth / 2;
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, ringCenterR, PDF_BRAND_COLOR_RGB, ringWidth));

    // "CEPC" repeats all the way around the ring itself (not just a
    // caption to one side), white against the blue ring — sized off
    // the ring's own thickness and solved so N whole repeats close
    // the loop with no gap or overlap.
    const ring = labelPdfFitRingText(BRAND_RING_UNIT, ringCenterR, ringWidth * 0.46, true, 0.15, ringWidth * 0.58);
    ops.push({
      type: "curvedtext",
      cx: box.cx,
      cy: box.cy,
      radius: ringCenterR,
      text: ring.text,
      font: "F2",
      size: ring.size,
      letterSpacing: ring.size * 0.15,
      white: true,
      side: "full",
      startAngleDeg: 90,
    });

    // The middle band used to be a flat rectangle inscribed in the
    // circle, which always leaves a thin white sliver at its corners
    // where the circle curves away from the rectangle's straight
    // ends. Filling the whole inner disc blue, then carving the top
    // and bottom caps white, makes the band meet the ring with no
    // gap anywhere along its height instead. Kept slim (a ribbon, not
    // a slab) for a cleaner, more elegant proportion.
    const bandHalfH = innerR * 0.185;
    ops.push(pdfCircleFillOps(box.cx, box.cy, innerR, PDF_BRAND_COLOR_RGB));
    ops.push(pdfCircleCapFillOps(box.cx, box.cy, innerR, bandHalfH, true, [1, 1, 1]));
    ops.push(pdfCircleCapFillOps(box.cx, box.cy, innerR, bandHalfH, false, [1, 1, 1]));

    // No stars flanking it — just the wordmark, with a little letter-
    // spacing for a cleaner, less cramped look now that it has the
    // whole band to itself.
    const wordmarkLS = 0.04;
    const wordmarkFitSize = labelPdfFitFontSize(BRAND_WORDMARK_TEXT, innerR * 2 * 0.72, true, wordmarkLS);
    const wordmarkSize = Math.max(8, Math.min(wordmarkFitSize, bandHalfH * 2 * 0.62));
    ops.push({
      type: "text",
      x: box.cx,
      y: box.cy - wordmarkSize * 0.32,
      text: BRAND_WORDMARK_TEXT,
      font: "F2",
      size: wordmarkSize,
      white: true,
      center: true,
      letterSpacing: wordmarkSize * wordmarkLS,
    });

    // "Please return" / "to" sit flat (not curved) on the white,
    // stacked in the upper cap — each sized against the chord at its
    // own height so it clears the circle's curve on both sides.
    const returnY = box.cy + bandHalfH + (innerR - bandHalfH) * 0.62;
    const chordAtReturn = 2 * Math.sqrt(Math.max(0, innerR * innerR - (returnY - box.cy) * (returnY - box.cy)));
    const returnFitSize = labelPdfFitFontSize(BRAND_RETURN_TEXT, chordAtReturn * 0.78, true, 0.08);
    const returnSize = Math.min(returnFitSize, innerR * 0.145);
    ops.push({
      type: "text",
      x: box.cx,
      y: returnY - returnSize * 0.35,
      text: BRAND_RETURN_TEXT,
      font: "F2",
      size: returnSize,
      center: true,
      letterSpacing: returnSize * 0.08,
    });

    const toY = box.cy + bandHalfH + (innerR - bandHalfH) * 0.2;
    const chordAtTo = 2 * Math.sqrt(Math.max(0, innerR * innerR - (toY - box.cy) * (toY - box.cy)));
    const toFitSize = labelPdfFitFontSize(BRAND_RETURN_TO_TEXT, chordAtTo * 0.4, true, 0.1);
    const toSize = Math.min(toFitSize, returnSize * 0.85);
    ops.push({
      type: "text",
      x: box.cx,
      y: toY - toSize * 0.35,
      text: BRAND_RETURN_TO_TEXT,
      font: "F2",
      size: toSize,
      center: true,
      letterSpacing: toSize * 0.1,
    });
  } else {
    const pad = Math.max(3, minDim * 0.025);
    const ringWidth = minDim * 0.1;
    ops.push({
      type: "strokerect",
      x: box.x0 + pad + ringWidth / 2,
      y: box.y0 + pad + ringWidth / 2,
      w: cellW - (pad + ringWidth / 2) * 2,
      h: cellH - (pad + ringWidth / 2) * 2,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: ringWidth,
    });

    const innerLeft = box.x0 + pad + ringWidth;
    const innerRight = box.x1 - pad - ringWidth;
    const innerW = innerRight - innerLeft;

    // "CEPC" repeated along the top edge of the ring, white on blue —
    // a straight-edge stand-in for the full wraparound ring text used
    // on round stock (wrapping text around a rectangle's corners
    // isn't a natural fit for this per-character approach).
    const topRingY = box.y1 - pad - ringWidth / 2;
    const ring = labelPdfFitRepeatingLineText(
      BRAND_RING_UNIT,
      innerW * 0.92,
      ringWidth * 0.46,
      true,
      0.15,
      2,
      ringWidth * 0.58
    );
    ops.push({
      type: "text",
      x: box.cx,
      y: topRingY - ring.size * 0.32,
      text: ring.text,
      font: "F2",
      size: ring.size,
      white: true,
      center: true,
      letterSpacing: ring.size * 0.15,
    });

    // Kept slim for the same reason as the circle branch above — a
    // ribbon, not a slab.
    const bandHalfH = cellH * 0.095;
    ops.push({ type: "rect", x: innerLeft, y: box.cy - bandHalfH, w: innerW, h: bandHalfH * 2, color: PDF_BRAND_COLOR_RGB });

    // No stars — just the wordmark, with a little letter-spacing for
    // a cleaner look now that it has the whole band to itself.
    const wordmarkLS = 0.04;
    const wordmarkFitSize = labelPdfFitFontSize(BRAND_WORDMARK_TEXT, innerW * 0.72, true, wordmarkLS);
    const wordmarkSize = Math.max(8, Math.min(wordmarkFitSize, bandHalfH * 2 * 0.62));
    ops.push({
      type: "text",
      x: box.cx,
      y: box.cy - wordmarkSize * 0.32,
      text: BRAND_WORDMARK_TEXT,
      font: "F2",
      size: wordmarkSize,
      white: true,
      center: true,
      letterSpacing: wordmarkSize * wordmarkLS,
    });

    // "Please return" / "to" stacked above the band, in black,
    // centered in the white cap between the band and the ring's top
    // edge (rather than anchored to the band alone, which left the
    // block floating low with dead space above it on taller formats).
    const whiteCapTop = box.y1 - pad - ringWidth;
    const whiteCapBottom = box.cy + bandHalfH;
    const whiteCapH = whiteCapTop - whiteCapBottom;
    const captionWidthBudget = innerW * 0.78;
    const returnFitSize = labelPdfFitFontSize(BRAND_RETURN_TEXT, captionWidthBudget, true, 0.08);
    const returnSize = Math.min(returnFitSize, whiteCapH * 0.42);
    const toFitSize = labelPdfFitFontSize(BRAND_RETURN_TO_TEXT, innerW * 0.3, true, 0.1);
    const toSize = Math.min(toFitSize, returnSize * 0.85);
    const returnY = whiteCapBottom + whiteCapH * 0.62;
    const toY = whiteCapBottom + whiteCapH * 0.22;
    ops.push({
      type: "text",
      x: box.cx,
      y: returnY,
      text: BRAND_RETURN_TEXT,
      font: "F2",
      size: returnSize,
      center: true,
      letterSpacing: returnSize * 0.08,
    });
    ops.push({
      type: "text",
      x: box.cx,
      y: toY,
      text: BRAND_RETURN_TO_TEXT,
      font: "F2",
      size: toSize,
      center: true,
      letterSpacing: toSize * 0.1,
    });
  }

  return ops;
}

// Low-ink design 2: a solid blue band across the lower part of the
// label with the wordmark reversed out in white on it, and the
// tagline sitting above the band in plain blue text on the unprinted
// label. Only the band itself is solid ink. On round stock, the
// band's width is solved against the circle's chord at its two edges
// so it never draws past the die-cut edge.
function pdfBrandStickerOpsStripe(box, fmt, dieShape) {
  const ops = [];
  const cellW = fmt.cellW;
  const cellH = fmt.cellH;
  const minDim = Math.min(cellW, cellH);
  const pad = Math.max(3, Math.round(minDim * 0.04));
  const r = minDim / 2 - pad; // only meaningful for a circular die shape

  const bandHeight = cellH * 0.26;
  const gap = cellH * 0.05;

  // Tagline size is estimated first off a conservative width budget,
  // then re-checked below against the actual chord at its y-position
  // once the whole block's layout is known (for circles only).
  let taglineSize = Math.min(
    labelPdfFitFontSize(
      BRAND_TAGLINE_TEXT,
      (dieShape === "circle" ? minDim * 0.62 : cellW - pad * 2) * 0.82,
      false,
      BRAND_TAGLINE_LS
    ),
    minDim * 0.075
  );
  const taglineLineH = taglineSize * 1.3;

  const totalH = taglineLineH + gap + bandHeight;
  const topY = box.cy + totalH / 2;
  const taglineBaselineY = topY - taglineSize * 0.95;
  const bandTopY = topY - taglineLineH - gap;
  const bandBottomY = bandTopY - bandHeight;
  const bandCenterY = (bandTopY + bandBottomY) / 2;

  let bandW;
  if (dieShape === "circle") {
    const dyTop = Math.abs(box.cy - bandTopY);
    const dyBottom = Math.abs(box.cy - bandBottomY);
    const limitingDy = Math.max(dyTop, dyBottom);
    bandW = 2 * Math.sqrt(Math.max(0, r * r - limitingDy * limitingDy));
  } else {
    bandW = cellW - pad * 2;
  }
  const bandX0 = box.cx - bandW / 2;

  ops.push({ type: "rect", x: bandX0, y: bandBottomY, w: bandW, h: bandHeight, color: PDF_BRAND_COLOR_RGB });

  const wordmarkFitSize = labelPdfFitFontSize(BRAND_WORDMARK_TEXT, bandW * 0.84, true, BRAND_WORDMARK_LS);
  const wordmarkSize = Math.max(8, Math.min(wordmarkFitSize, bandHeight * 0.5));
  ops.push({
    type: "text",
    x: box.cx,
    y: bandCenterY - wordmarkSize * 0.32,
    text: BRAND_WORDMARK_TEXT,
    font: "F2",
    size: wordmarkSize,
    white: true,
    center: true,
    letterSpacing: wordmarkSize * BRAND_WORDMARK_LS,
  });

  // Re-check the tagline against the chord at its real y-position for
  // circles — the earlier estimate used a fixed, conservative budget.
  if (dieShape === "circle") {
    const dyTagline = Math.abs(box.cy - taglineBaselineY);
    const chordAtTagline = 2 * Math.sqrt(Math.max(0, r * r - dyTagline * dyTagline));
    taglineSize = Math.min(
      taglineSize,
      labelPdfFitFontSize(BRAND_TAGLINE_TEXT, chordAtTagline * 0.82, false, BRAND_TAGLINE_LS)
    );
  }
  ops.push({
    type: "text",
    x: box.cx,
    y: taglineBaselineY,
    text: BRAND_TAGLINE_TEXT,
    font: "F1",
    size: taglineSize,
    blue: true,
    center: true,
    letterSpacing: taglineSize * BRAND_TAGLINE_LS,
  });
  return ops;
}

// Low-ink design 3: the lightest of the four — a small solid blue dot
// accent above blue wordmark/tagline text, no ring and no fill.
function pdfBrandStickerOpsMark(box, fmt, dieShape) {
  const ops = [];
  const cellW = fmt.cellW;
  const minDim = Math.min(cellW, fmt.cellH);
  const dotR = Math.max(3, minDim * 0.08);

  const wordmarkFitSize = labelPdfFitFontSize(
    BRAND_WORDMARK_TEXT,
    (dieShape === "circle" ? minDim * 0.7 : cellW * 0.86),
    true,
    BRAND_WORDMARK_LS
  );
  const wordmarkSize = Math.max(8, Math.min(wordmarkFitSize, minDim * 0.12));

  const taglineFitSize = labelPdfFitFontSize(
    BRAND_TAGLINE_TEXT,
    (dieShape === "circle" ? minDim * 0.54 : cellW * 0.8),
    false,
    BRAND_TAGLINE_LS
  );
  const taglineSize = Math.min(taglineFitSize, wordmarkSize * 0.5);

  // Positioned off the wordmark's actual cap-height top (~0.85 of its
  // em size above the baseline) plus a clear gap, rather than a fixed
  // multiple of wordmarkSize alone — a fixed multiple looked fine at
  // one format's proportions but let the dot overlap the text at
  // others, since dotR and wordmarkSize don't scale at the same rate
  // across these very differently sized formats.
  const markGap = Math.max(3, minDim * 0.03);
  const wordmarkTopY = box.cy + wordmarkSize * 0.85;
  const dotCy = wordmarkTopY + markGap + dotR;
  ops.push(pdfCircleFillOps(box.cx, dotCy, dotR, PDF_BRAND_COLOR_RGB));

  ops.push({
    type: "text",
    x: box.cx,
    y: box.cy + wordmarkSize * 0.1,
    text: BRAND_WORDMARK_TEXT,
    font: "F2",
    size: wordmarkSize,
    blue: true,
    center: true,
    letterSpacing: wordmarkSize * BRAND_WORDMARK_LS,
  });

  const dividerHalfWidth = minDim * 0.13;
  const dividerY = box.cy - wordmarkSize * 0.55;
  ops.push({
    type: "line",
    x1: box.cx - dividerHalfWidth,
    y1: dividerY,
    x2: box.cx + dividerHalfWidth,
    y2: dividerY,
    color: PDF_BRAND_COLOR_RGB,
    lineWidth: Math.max(0.6, minDim * 0.006),
  });

  ops.push({
    type: "text",
    x: box.cx,
    y: box.cy - wordmarkSize * 0.9 - taglineSize,
    text: BRAND_TAGLINE_TEXT,
    font: "F1",
    size: taglineSize,
    blue: true,
    center: true,
    letterSpacing: taglineSize * BRAND_TAGLINE_LS,
  });
  return ops;
}

// Splits the queued entries into pages of fmt.perSheet slots each.
// Only the very first page honors `skipSlots` (any already-used
// squares on a partial sheet, picked from the visual grid) — every
// page after that fills densely from slot 0, since a freshly loaded
// sheet has nothing already on it.
function pdfLayoutLabelSheetPages(entries, skipSlots, fmt) {
  const skip = skipSlots instanceof Set ? skipSlots : new Set();
  const pages = [];
  let idx = 0;
  let firstPage = true;
  while (idx < entries.length) {
    const pageCells = [];
    let slot = 0;
    while (slot < fmt.perSheet && idx < entries.length) {
      if (firstPage && skip.has(slot)) {
        slot += 1;
        continue;
      }
      pageCells.push({ slot, entry: entries[idx] });
      slot += 1;
      idx += 1;
    }
    pages.push(pageCells);
    firstPage = false;
  }
  return pages;
}

function pdfLabelPageOps(pageCells, qrImageRefs, fmt) {
  const ops = [];
  for (const { slot, entry } of pageCells) {
    const box = labelCellBox(slot, fmt);
    if (entry.type === "brand") {
      ops.push(...pdfBrandStickerOps(box, fmt, entry.shape, entry.style));
    } else {
      // QR codes lay out on the avery22806 format, where the cell is
      // always 144x144pt.
      const ref = qrImageRefs.get(entry.payload);
      ops.push(...pdfQrLabelOps(box, fmt, ref, entry));
    }
  }
  return ops;
}

// entry.qrStyle picks the framing drawn around the QR code itself —
// "plain" (the original, no framing) is the default so any existing
// queued entry (which never set this field) renders exactly as
// before. The others dress the cell up with the same brand-blue +
// thin-black-border language as the "Final" sticker artwork, so a
// sheet mixing QR item labels and brand stickers reads as one family
// instead of two unrelated designs.
function pdfQrLabelOps(box, fmt, ref, entry) {
  switch (entry.qrStyle) {
    case "frame":
      return pdfQrLabelOpsFrame(box, fmt, ref, entry);
    case "topBanner":
      return pdfQrLabelOpsTopBanner(box, fmt, ref, entry);
    case "bottomRibbon":
      return pdfQrLabelOpsBottomRibbon(box, fmt, ref, entry);
    case "cornerTag":
      return pdfQrLabelOpsCornerTag(box, fmt, ref, entry);
    case "plain":
      return pdfQrLabelOpsPlain(box, fmt, ref, entry);
    case "frameBanner":
    default:
      // "Frame" + "Top Banner" married together — the chosen look,
      // and now the default for every QR label (no entry needs to
      // set qrStyle explicitly to get it).
      return pdfQrLabelOpsFrameBanner(box, fmt, ref, entry);
  }
}

function pdfQrLabelTextOps(box, qrY0, text, size, maxLines, startGap, maxWidth) {
  const ops = [];
  if (!text) return ops;
  const lines = labelPdfWrapText(text, maxWidth ?? box.x1 - box.x0 - 10, size).slice(0, maxLines ?? 2);
  const lineH = size + 2;
  let ty = qrY0 - (startGap ?? 12);
  for (const line of lines) {
    ops.push({ type: "text", x: box.cx, y: ty, text: line, font: "F1", size, center: true });
    ty -= lineH;
  }
  return ops;
}

// The original, unbranded layout: QR near the top, label wrapped
// underneath. Kept exactly as it always was.
function pdfQrLabelOpsPlain(box, fmt, ref, entry) {
  const ops = [];
  const qrTopGap = 8;
  const qrY1 = box.y1 - qrTopGap;
  const qrY0 = qrY1 - LABEL_QR_SIZE_PT;
  if (ref) {
    ops.push({ type: "image", name: ref.resourceName, x: box.cx - LABEL_QR_SIZE_PT / 2, y: qrY0, w: LABEL_QR_SIZE_PT, h: LABEL_QR_SIZE_PT });
  }
  ops.push(...pdfQrLabelTextOps(box, qrY0, entry.label, 7.5));
  return ops;
}

// "Frame" (the double black+blue border) combined with "Top Banner"
// (the bold wordmark banner) — the frame on its own, and the banner
// on its own, both read as cohesive with the final sticker; this
// nests the banner inside the frame's inner (blue) edge instead of
// running it full-bleed, so the two elements read as one unit rather
// than two independent decorations stacked on top of each other.
function pdfQrLabelOpsFrameBanner(box, fmt, ref, entry) {
  const ops = [];
  const pad = 4;
  const borderInset = pad + 2; // matches the blue border's own inset below
  // No outer black border here on purpose — the label stock is already
  // die-cut at the cell edge, so a drawn border that close to it just
  // prints as a visible "cut outline" ghosting the real cut, rather
  // than looking like part of the design. The blue border below is
  // the actual intended frame.
  ops.push({
    type: "strokerect",
    x: box.x0 + borderInset,
    y: box.y0 + borderInset,
    w: fmt.cellW - borderInset * 2,
    h: fmt.cellH - borderInset * 2,
    color: PDF_BRAND_COLOR_RGB,
    lineWidth: 1.5,
  });

  // The banner sits just inside the blue border (a small gap, rather
  // than touching it), spanning the same width as that inner edge.
  const innerGap = 2;
  const bannerX0 = box.x0 + borderInset + innerGap;
  const bannerX1 = box.x1 - borderInset - innerGap;
  const bannerW = bannerX1 - bannerX0;
  const bannerH = 13;
  const bannerTop = box.y1 - borderInset - innerGap;
  ops.push({ type: "rect", x: bannerX0, y: bannerTop - bannerH, w: bannerW, h: bannerH, color: PDF_BRAND_COLOR_RGB });
  ops.push({ type: "line", x1: bannerX0, y1: bannerTop - bannerH, x2: bannerX1, y2: bannerTop - bannerH, color: [0, 0, 0], lineWidth: 1 });
  const wordmarkSize = labelPdfFitFontSize(BRAND_WORDMARK_TEXT, bannerW * 0.86, true, 0.04);
  ops.push({
    type: "text",
    x: box.cx,
    y: bannerTop - bannerH / 2 - wordmarkSize * 0.32,
    text: BRAND_WORDMARK_TEXT,
    font: "F2",
    size: Math.min(wordmarkSize, bannerH * 0.62),
    white: true,
    center: true,
    letterSpacing: wordmarkSize * 0.04,
  });

  // Everything below the banner down to the border's inner bottom edge
  // (mirroring the top inner gap) is up for grabs between the QR and
  // the label — sized to use as much of it as it safely can for the
  // QR, then hand the rest to the caption as one centered block
  // instead of a fixed top-anchored couple of lines (which used to
  // leave a dead strip of white under a short, one-line label).
  const qrSize = 88;
  const qrY1 = bannerTop - bannerH - 3;
  const qrY0 = qrY1 - qrSize;
  if (ref) {
    ops.push({ type: "image", name: ref.resourceName, x: box.cx - qrSize / 2, y: qrY0, w: qrSize, h: qrSize });
  }
  const captionAreaTop = qrY0 - 2;
  const captionAreaBottom = box.y0 + borderInset + innerGap;
  // The QR code's own left/right edges are the reference lines the
  // label sizes against — not the wider border/banner width — so the
  // caption reads as "the QR's own caption" rather than overshooting
  // out past it.
  ops.push(...pdfQrLabelFitCaptionOps(box.cx, captionAreaTop, captionAreaBottom, entry.label, qrSize, 2));
  return ops;
}

// Standard 11pt for every label (no per-label size search), bold, no
// added letter-spacing — anchored just under the QR code itself
// (a small fixed gap from its bottom edge) rather than centered in
// whatever space is left down to the border, so it reads as sitting
// directly under the QR instead of floating lower, closer to the
// border, whenever the label is short enough to leave extra room.
function pdfQrLabelFitCaptionOps(cx, areaTop, areaBottom, text, maxWidth, maxLines) {
  const ops = [];
  if (!text) return ops;
  let size = 11;
  let lines = labelPdfWrapText(text, maxWidth, size, true).slice(0, maxLines);
  // Same safety valve as the fit-search version: an unsplittable word
  // wider than maxWidth even at 11pt is shrunk only for that one line,
  // rather than left to run past the QR's edges.
  if (lines.some((l) => labelPdfTextWidth(l, size, true) > maxWidth)) {
    const widestPerUnit = Math.max(...lines.map((l) => labelPdfTextWidth(l, 1, true)));
    size = Math.min(size, Math.max(3, maxWidth / widestPerUnit));
    lines = labelPdfWrapText(text, maxWidth, size, true).slice(0, maxLines);
  }
  const lineH = size + 2;
  // Baseline of the first line, placed so the TOP of its glyphs sits a
  // small, fixed clearance below areaTop (the QR's own bottom edge) —
  // 0.8*lineH approximates how far a line's own top sits above its
  // baseline for this font/size, same ratio used elsewhere for this
  // font's vertical positioning.
  let ty = areaTop - lineH * 0.8;
  for (const line of lines) {
    ops.push({ type: "text", x: cx, y: ty, text: line, font: "F2", size, center: true });
    ty -= lineH;
  }
  return ops;
}

// A thin black-outlined blue border frame around the whole cell —
// the same two-tone border language as the final sticker's outer
// edge, with nothing added inside it. The QR shrinks a few points to
// clear the frame with a little breathing room.
function pdfQrLabelOpsFrame(box, fmt, ref, entry) {
  const ops = [];
  const pad = 4;
  const qrSize = 92;
  ops.push({
    type: "strokerect",
    x: box.x0 + pad / 2,
    y: box.y0 + pad / 2,
    w: fmt.cellW - pad,
    h: fmt.cellH - pad,
    color: [0, 0, 0],
    lineWidth: 1.2,
  });
  ops.push({
    type: "strokerect",
    x: box.x0 + pad + 2,
    y: box.y0 + pad + 2,
    w: fmt.cellW - (pad + 2) * 2,
    h: fmt.cellH - (pad + 2) * 2,
    color: PDF_BRAND_COLOR_RGB,
    lineWidth: 1.5,
  });
  const qrTopGap = 12;
  const qrY1 = box.y1 - qrTopGap;
  const qrY0 = qrY1 - qrSize;
  if (ref) {
    ops.push({ type: "image", name: ref.resourceName, x: box.cx - qrSize / 2, y: qrY0, w: qrSize, h: qrSize });
  }
  ops.push(...pdfQrLabelTextOps(box, qrY0, entry.label, 7));
  return ops;
}

// A bold blue banner across the top, white wordmark reversed out —
// the same banner treatment as the "Banner"/final sticker styles —
// with the QR and label stacked underneath it.
function pdfQrLabelOpsTopBanner(box, fmt, ref, entry) {
  const ops = [];
  const bannerH = 16;
  const qrSize = 92;
  ops.push({ type: "rect", x: box.x0, y: box.y1 - bannerH, w: fmt.cellW, h: bannerH, color: PDF_BRAND_COLOR_RGB });
  ops.push({ type: "line", x1: box.x0, y1: box.y1 - bannerH, x2: box.x1, y2: box.y1 - bannerH, color: [0, 0, 0], lineWidth: 1 });
  const wordmarkSize = labelPdfFitFontSize(BRAND_WORDMARK_TEXT, fmt.cellW * 0.86, true, 0.04);
  ops.push({
    type: "text",
    x: box.cx,
    y: box.y1 - bannerH / 2 - wordmarkSize * 0.32,
    text: BRAND_WORDMARK_TEXT,
    font: "F2",
    size: Math.min(wordmarkSize, bannerH * 0.55),
    white: true,
    center: true,
    letterSpacing: wordmarkSize * 0.04,
  });
  const qrY1 = box.y1 - bannerH - 6;
  const qrY0 = qrY1 - qrSize;
  if (ref) {
    ops.push({ type: "image", name: ref.resourceName, x: box.cx - qrSize / 2, y: qrY0, w: qrSize, h: qrSize });
  }
  ops.push(...pdfQrLabelTextOps(box, qrY0, entry.label, 7));
  return ops;
}

// A thin frame (same as "frame" above) plus a slim blue wordmark
// ribbon along the bottom edge, below the item label — the QR and
// label keep their original near-top position and size.
function pdfQrLabelOpsBottomRibbon(box, fmt, ref, entry) {
  const ops = [];
  const pad = 3;
  const ribbonH = 13;
  ops.push({
    type: "strokerect",
    x: box.x0 + pad / 2,
    y: box.y0 + pad / 2,
    w: fmt.cellW - pad,
    h: fmt.cellH - pad,
    color: [0, 0, 0],
    lineWidth: 1,
  });
  ops.push({ type: "rect", x: box.x0 + pad, y: box.y0 + pad, w: fmt.cellW - pad * 2, h: ribbonH, color: PDF_BRAND_COLOR_RGB });
  const wordmarkSize = labelPdfFitFontSize(BRAND_WORDMARK_TEXT, fmt.cellW * 0.8, true, 0.03);
  ops.push({
    type: "text",
    x: box.cx,
    y: box.y0 + pad + ribbonH / 2 - wordmarkSize * 0.32,
    text: BRAND_WORDMARK_TEXT,
    font: "F2",
    size: Math.min(wordmarkSize, ribbonH * 0.55),
    white: true,
    center: true,
    letterSpacing: wordmarkSize * 0.03,
  });
  const qrTopGap = 10;
  const qrY1 = box.y1 - qrTopGap;
  const qrY0 = qrY1 - LABEL_QR_SIZE_PT;
  if (ref) {
    ops.push({ type: "image", name: ref.resourceName, x: box.cx - LABEL_QR_SIZE_PT / 2, y: qrY0, w: LABEL_QR_SIZE_PT, h: LABEL_QR_SIZE_PT });
  }
  ops.push(...pdfQrLabelTextOps(box, qrY0, entry.label, 7, 1));
  return ops;
}

// The lightest-touch option: a thin blue border and a small blue
// corner tag (just "CEPC"), everything else exactly as the original
// unbranded layout — for a big batch where the goal is a hint of
// color, not a redesign.
function pdfQrLabelOpsCornerTag(box, fmt, ref, entry) {
  const ops = [];
  const pad = 4;
  ops.push({
    type: "strokerect",
    x: box.x0 + pad / 2,
    y: box.y0 + pad / 2,
    w: fmt.cellW - pad,
    h: fmt.cellH - pad,
    color: PDF_BRAND_COLOR_RGB,
    lineWidth: 1.5,
  });
  const tagW = 34;
  const tagH = 13;
  ops.push({ type: "rect", x: box.x0 + pad, y: box.y1 - pad - tagH, w: tagW, h: tagH, color: PDF_BRAND_COLOR_RGB });
  ops.push({
    type: "text",
    x: box.x0 + pad + tagW / 2,
    y: box.y1 - pad - tagH / 2 - 2.6,
    text: "CEPC",
    font: "F2",
    size: 7.5,
    white: true,
    center: true,
    letterSpacing: 0.6,
  });
  const qrTopGap = 8;
  const qrY1 = box.y1 - qrTopGap;
  const qrY0 = qrY1 - LABEL_QR_SIZE_PT;
  if (ref) {
    ops.push({ type: "image", name: ref.resourceName, x: box.cx - LABEL_QR_SIZE_PT / 2, y: qrY0, w: LABEL_QR_SIZE_PT, h: LABEL_QR_SIZE_PT });
  }
  ops.push(...pdfQrLabelTextOps(box, qrY0, entry.label, 7.5));
  return ops;
}

function pdfLabelOpsToContentStream(ops) {
  let body = "";
  // Fills first (background tiles, badge circles), then strokes (the
  // thin rings/borders and dividers) on top of them, then images, and
  // finally text on top of everything.
  for (const op of ops) {
    if (op.type !== "rect") continue;
    const [r, g, b] = op.color;
    body += `${r} ${g} ${b} rg\n${op.x.toFixed(2)} ${op.y.toFixed(2)} ${op.w.toFixed(2)} ${op.h.toFixed(2)} re f\n`;
  }
  for (const op of ops) {
    if (op.type !== "path") continue;
    const [r, g, b] = op.color;
    body += `${r} ${g} ${b} rg\n${op.d}\n`;
  }
  for (const op of ops) {
    if (op.type !== "strokerect") continue;
    const [r, g, b] = op.color;
    body += `${r} ${g} ${b} RG\n${op.lineWidth.toFixed(2)} w\n${op.x.toFixed(2)} ${op.y.toFixed(2)} ${op.w.toFixed(2)} ${op.h.toFixed(2)} re S\n`;
  }
  for (const op of ops) {
    if (op.type !== "strokepath") continue;
    const [r, g, b] = op.color;
    body += `${r} ${g} ${b} RG\n${op.lineWidth.toFixed(2)} w\n${op.d}\n`;
  }
  for (const op of ops) {
    if (op.type !== "line") continue;
    const [r, g, b] = op.color;
    body += `${r} ${g} ${b} RG\n${op.lineWidth.toFixed(2)} w\n${op.x1.toFixed(2)} ${op.y1.toFixed(2)} m ${op.x2.toFixed(2)} ${op.y2.toFixed(2)} l S\n`;
  }
  for (const op of ops) {
    if (op.type !== "image") continue;
    body += `q ${op.w.toFixed(2)} 0 0 ${op.h.toFixed(2)} ${op.x.toFixed(2)} ${op.y.toFixed(2)} cm /${op.name} Do Q\n`;
  }
  body += "BT\n";
  for (const op of ops) {
    if (op.type !== "text") continue;
    let x = op.x;
    if (op.center) {
      const str = String(op.text);
      const textWidth =
        op.font === "F4" || op.font === "F5"
          ? str.split("").reduce((sum, ch) => sum + pdfEmbeddedFontCharWidth(op.font, ch) * op.size, 0) +
            (op.letterSpacing || 0) * str.length
          : labelPdfTextWidth(op.text, op.size, op.font === "F2") + (op.letterSpacing || 0) * str.length;
      x = op.x - textWidth / 2;
    }
    if (op.white) body += "1 1 1 rg\n";
    else if (op.blue) body += `${PDF_BRAND_COLOR_RGB[0]} ${PDF_BRAND_COLOR_RGB[1]} ${PDF_BRAND_COLOR_RGB[2]} rg\n`;
    else body += "0 g\n0 0 0 rg\n";
    body += `/${op.font} ${op.size} Tf\n`;
    body += `1 0 0 1 ${x.toFixed(2)} ${op.y.toFixed(2)} Tm\n`;
    if (op.letterSpacing) body += `${op.letterSpacing.toFixed(2)} Tc\n`;
    body += `(${labelPdfText(op.text)}) Tj\n`;
    if (op.letterSpacing) body += "0 Tc\n";
  }
  // Curved text (the retro badge's arced caption, and the sticker
  // styles' "please return to"/"convention equipment" captions): one
  // Tj per character, each with its own rotated Tm, walking around a
  // circle of `op.radius` centered on (op.cx, op.cy). Each character
  // gets its own relative width (pdfCharRelativeWidth) rather than one
  // uniform step — a uniform step reserves the same arc for a narrow
  // letter like "I" as a wide one like "M", leaving a visible gap
  // after every narrow letter once the actual (narrower) glyph is
  // drawn in that reserved space.
  for (const op of ops) {
    if (op.type !== "curvedtext") continue;
    const useRealWidths = op.font === "F4" || op.font === "F5";
    const bold = op.font === "F2";
    const baseCharW = op.size * (bold ? 0.66 : 0.56);
    const chars = String(op.text).split("");
    const widths = chars.map((ch) =>
      useRealWidths
        ? pdfEmbeddedFontCharWidth(op.font, ch) * op.size + (op.letterSpacing || 0)
        : baseCharW * pdfCharRelativeWidth(ch) + (op.letterSpacing || 0)
    );
    const totalArc = widths.reduce((a, b) => a + b, 0);
    const totalAngleDeg = (totalArc / op.radius) * (180 / Math.PI);
    // "full" wraps all the way around a ring (e.g. the retro badge's
    // outer ring inscription) starting at an explicit angle, with
    // consistent outward-facing letters the whole way around — like
    // lettering around the rim of a coin or seal, rather than a
    // caption centered over one side.
    const isFull = op.side === "full";
    const centerDeg = op.side === "bottom" ? 270 : 90;
    let angle = isFull
      ? op.startAngleDeg ?? 90
      : op.side === "bottom"
        ? centerDeg - totalAngleDeg / 2
        : centerDeg + totalAngleDeg / 2;

    if (op.white) body += "1 1 1 rg\n";
    else if (op.blue) body += `${PDF_BRAND_COLOR_RGB[0]} ${PDF_BRAND_COLOR_RGB[1]} ${PDF_BRAND_COLOR_RGB[2]} rg\n`;
    else body += "0 g\n0 0 0 rg\n";
    body += `/${op.font} ${op.size} Tf\n`;

    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const wDeg = (widths[i] / op.radius) * (180 / Math.PI);
      // Each character is drawn centered within its own reserved arc
      // slot, not at the slot's leading edge — otherwise a narrow
      // glyph still looks shifted toward one side of its wide slot.
      const charAngle = op.side === "bottom" ? angle + wDeg / 2 : angle - wDeg / 2;
      const rad = (charAngle * Math.PI) / 180;
      const x = op.cx + op.radius * Math.cos(rad);
      const y = op.cy + op.radius * Math.sin(rad);
      // Top (and full-ring) text's "up" faces outward (away from
      // center); bottom text's "up" faces inward (toward center) —
      // otherwise bottom text reads upside-down, same convention as
      // a coin or seal.
      const rotDeg = op.side === "bottom" ? charAngle + 90 : charAngle - 90;
      const rotRad = (rotDeg * Math.PI) / 180;
      const cosR = Math.cos(rotRad);
      const sinR = Math.sin(rotRad);
      body += `${cosR.toFixed(5)} ${sinR.toFixed(5)} ${(-sinR).toFixed(5)} ${cosR.toFixed(5)} ${x.toFixed(2)} ${y.toFixed(2)} Tm\n`;
      body += `(${labelPdfText(ch)}) Tj\n`;
      angle += op.side === "bottom" ? wDeg : -wDeg;
    }
  }
  body += "ET\n";
  return body;
}

// Assembles the final label-sheet PDF as raw bytes for a given format
// (one of LABEL_FORMATS). Pre-renders every distinct QR payload
// exactly once (duplicates in the queue reuse the same embedded
// image), then lays out that format's per-sheet pages and writes the
// whole document as one big ASCII/Latin-1-safe string, tracking byte
// offsets via string length — valid because every character used
// (PDF syntax, escaped text, and the raw JPEG "binary string" bytes
// alike) is guaranteed to be a single byte.
async function buildLabelSheetPdfBytes(entries, skipSlots, formatId) {
  const fmt = LABEL_FORMATS[formatId] || LABEL_FORMATS.avery22806;
  const qrPayloads = Array.from(new Set(entries.filter((e) => e.type === "qr").map((e) => e.payload)));
  const rendered = await Promise.all(qrPayloads.map((p) => renderQrJpegBinary(p)));
  const qrImageDefs = qrPayloads.map((payload, i) => ({ kind: "qr", payload, resourceName: `Im${i}`, ...rendered[i] }));

  // Both branding sticker styles ("Final" and "Rings") are drawn
  // entirely with vector PDF ops — no raster image to embed for
  // either one — so the only images this sheet ever needs are the QR
  // codes themselves.
  const images = qrImageDefs.map((im, i) => ({ ...im, objNum: 12 + i }));
  const qrImageRefs = new Map(images.filter((im) => im.kind === "qr").map((im) => [im.payload, im]));

  const pages = pdfLayoutLabelSheetPages(entries, skipSlots, fmt);
  const firstPageObjNum = 12 + images.length;
  const pageObjNums = pages.map((_, i) => firstPageObjNum + i * 2);
  const contentObjNums = pages.map((_, i) => firstPageObjNum + i * 2 + 1);

  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`,
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`,
    // Kept defined even though nothing currently references F3 any
    // more (the "please return to" tagline now uses the real,
    // embedded Gelasio Italic font below instead) — harmless to leave
    // in place and cheap insurance against breaking anything that
    // might still expect object 5 to exist.
    `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>\nendobj\n`,
    // F4 (Anton) and F5 (Gelasio Italic, weight 550) are the user's
    // actual reference fonts, embedded and subsetted to just the
    // glyphs the stickers use — see pdfEmbeddedTrueTypeFontObjects
    // above for why a standard substitute font doesn't work here.
    ...pdfEmbeddedTrueTypeFontObjects(6, 7, 8, "Anton", ANTON_FONT_B64, ANTON_WIDTHS, ANTON_FONT_METRICS),
    ...pdfEmbeddedTrueTypeFontObjects(9, 10, 11, "GelasioItalic", GELASIO_ITALIC_FONT_B64, GELASIO_ITALIC_WIDTHS, GELASIO_ITALIC_FONT_METRICS),
  ];
  for (const im of images) {
    objects.push(
      `${im.objNum} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.binary.length} >>\nstream\n${im.binary}\nendstream\nendobj\n`
    );
  }

  const xObjResourceDict = `<< ${images.map((im) => `/${im.resourceName} ${im.objNum} 0 R`).join(" ")} >>`;

  pages.forEach((pageCells, i) => {
    const ops = pdfLabelPageOps(pageCells, qrImageRefs, fmt);
    const content = pdfLabelOpsToContentStream(ops);
    objects.push(
      `${pageObjNums[i]} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LABEL_PAGE_W} ${LABEL_PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 8 0 R /F5 11 0 R >> /XObject ${xObjResourceDict} >> /Contents ${contentObjNums[i]} 0 R >>\nendobj\n`
    );
    objects.push(`${contentObjNums[i]} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  const totalObjs = objects.length + 1;
  let xref = `xref\n0 ${totalObjs}\n0000000000 65535 f \n`;
  for (let i = 1; i < totalObjs; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += xref;
  pdf += `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

// "Print Alignment Test" — a one-page PDF of plain gray outlines, one
// per label position on the sheet, with no QR/sticker content at all.
// Meant to be printed on ordinary plain paper and held up against a
// real sheet of the label stock in front of a light (or taped to a
// window) to confirm the two line up before committing to the actual
// labels — the same check used when these label positions were first
// measured off the real Arlig template. No images are embedded, so
// this never needs the qrPayload/brand-image machinery the real label
// sheet PDF does.
function buildLabelAlignmentTestPdfBytes(formatId) {
  const fmt = LABEL_FORMATS[formatId] || LABEL_FORMATS.avery22806;
  const guideColor = [0.6, 0.6, 0.6];
  const guideWidth = 0.75;
  const ops = [];
  for (let slot = 0; slot < fmt.perSheet; slot++) {
    const box = labelCellBox(slot, fmt);
    if (fmt.shape === "circle") {
      ops.push(pdfCircleStrokeOps(box.cx, box.cy, Math.min(fmt.cellW, fmt.cellH) / 2, guideColor, guideWidth));
    } else {
      ops.push(pdfRoundedRectStrokeOps(box.x0, box.y0, fmt.cellW, fmt.cellH, fmt.cornerRadius || 0, guideColor, guideWidth));
    }
  }
  const content = pdfLabelOpsToContentStream(ops);

  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LABEL_PAGE_W} ${LABEL_PAGE_H}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>\nendobj\n`,
    `4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`,
    `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
    `6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  const totalObjs = objects.length + 1;
  let xref = `xref\n0 ${totalObjs}\n0000000000 65535 f \n`;
  for (let i = 1; i < totalObjs; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += xref;
  pdf += `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

// Each item is a collapsible section (collapsed by default) so
// browsing doesn't mean scrolling through every code for every item
// at once. Each item also has its own adjustable "how many codes"
// count — independent of its catalog Total Quantity, so you can print
// spares, fewer than you have, or however many you actually need —
// and a checkbox to build a custom group of items to print together.
export function QrCodesPage({ items, updateItem }) {
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
  const [openItems, setOpenItems] = useState({});
  const [openDepts, setOpenDepts] = useState({}); // { [department]: true } — collapsed by default
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState({}); // { [itemId]: true }
  const [countDrafts, setCountDrafts] = useState({}); // { [itemId]: "5" } while editing

  const filtered = sorted.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()));
  const selectedIds = Object.keys(selected).filter((id) => selected[id]);

  // The browsing list, grouped by department — so a "jump to group" nav
  // can scroll straight to one instead of scrolling the whole page.
  const groupedFiltered = React.useMemo(() => {
    const byDept = new Map();
    for (const item of filtered) {
      const dept = item.category || "Uncategorized";
      if (!byDept.has(dept)) byDept.set(dept, []);
      byDept.get(dept).push(item);
    }
    return Array.from(byDept.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([department, deptItems]) => ({ department, items: deptItems }));
  }, [filtered]);

  // Grouped for the bare "Print All" grid — built from every item in the
  // catalog (not the search-filtered list), by department.
  const departmentPrintGroups = React.useMemo(() => {
    const byDept = new Map();
    for (const item of sorted) {
      const dept = item.category || "Uncategorized";
      if (!byDept.has(dept)) byDept.set(dept, []);
      byDept.get(dept).push(...codesForItem(item));
    }
    return Array.from(byDept.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([department, codes]) => ({ department, codes }));
  }, [sorted]);

  function toggleItem(id) {
    setOpenItems((o) => ({ ...o, [id]: !o[id] }));
  }

  function toggleSelected(id) {
    setSelected((s) => ({ ...s, [id]: !s[id] }));
  }

  function countFor(item) {
    if (countDrafts[item.id] !== undefined) return countDrafts[item.id];
    const stored = item.qrCount != null ? item.qrCount : item.perUnitQr ? Math.max(Number(item.total) || 0, 1) : 1;
    return String(stored);
  }

  function commitCount(item) {
    const raw = countDrafts[item.id];
    if (raw === undefined) return;
    const n = Math.max(parseInt(raw, 10) || 1, 1);
    updateItem(item.id, { qrCount: n, perUnitQr: n > 1 });
    setCountDrafts((d) => {
      const next = { ...d };
      delete next[item.id];
      return next;
    });
  }

  // Branding sticker design — fixed (see pdfBrandStickerOps), just a
  // shape choice and a quantity to add to the Label Sheet queue.
  // Circle stock is no longer offered — every brand sticker prints on
  // the square die now, in either ink style.
  const brandStickerShape = "square";
  const [brandStickerCount, setBrandStickerCount] = useState("1");
  const [brandStickerStyle, setBrandStickerStyle] = useState("final"); // final | outlineRings
  // Off by default: the common case is just printing a full, fresh
  // sheet of 12 of whichever ink style is currently selected. Turning
  // this on swaps that quick "Print Full Sheet" button out for the
  // quantity field + "Add to Label Sheet" below, for someone who only
  // needs a handful and wants to use the label-queue's "already used
  // on this sheet" grid to grey out the slots already spoken for.
  const [brandStickerSpecificQty, setBrandStickerSpecificQty] = useState(false);
  const [buildingBrandStickerSheet, setBuildingBrandStickerSheet] = useState(false);

  // ---- "Print on Label Sheets" queue --------------------------------
  // A separate, additive flow: items here get added from various spots
  // around the page (a single code, a whole item's codes, the selected
  // items, or the branding sticker design), then printed together as
  // one PDF laid out on Avery 22806 label stock. The existing "Print
  // All/Selected/This Code" buttons are untouched — those still print
  // loose codes on plain paper.
  const [labelQueue, setLabelQueue] = useState([]); // [{ qkey, type: 'qr'|'brand', payload?, label?, shape? }]
  // Which squares on the first sheet are already used (picked from the
  // visual grid below) and so should be left blank — everything else
  // on that first sheet, then every sheet after it, fills densely in
  // order. Keyed by slot number (0-based, reading order).
  const [usedSlots, setUsedSlots] = useState(() => new Set());
  const [buildingLabelSheet, setBuildingLabelSheet] = useState(false);
  const [buildingAlignmentTest, setBuildingAlignmentTest] = useState(false);
  const [buildingQrPdf, setBuildingQrPdf] = useState(false);
  // Collapsed by default — the alignment test and the "already used on
  // this sheet" grid-marking tool are one-time/occasional setup steps,
  // not something to show every time alongside the actual print button.
  const [labelSheetAdvancedOpen, setLabelSheetAdvancedOpen] = useState(false);

  // Only one label stock is supported today, so there's nothing to
  // pick between — this is just a readable alias for it.
  const effectiveLabelFormatId = "avery22806";
  const effectiveLabelFormat = LABEL_FORMATS.avery22806;

  function toggleUsedSlot(slot) {
    setUsedSlots((prev) => {
      const next = new Set(prev);
      if (next.has(slot)) next.delete(slot);
      else next.add(slot);
      return next;
    });
  }

  function addToLabelQueue(newEntries) {
    if (newEntries.length === 0) return;
    setLabelQueue((q) => [
      ...q,
      ...newEntries.map((e) => ({ ...e, qkey: `lq-${Date.now()}-${Math.random().toString(36).slice(2)}` })),
    ]);
  }

  function addItemCodesToLabelQueue(item) {
    addToLabelQueue(codesForItem(item).map((c) => ({ type: "qr", payload: c.payload, label: c.label })));
  }

  function addSelectedToLabelQueue() {
    const its = sorted.filter((it) => selectedIds.includes(it.id));
    const entries = [];
    for (const it of its) entries.push(...codesForItem(it).map((c) => ({ type: "qr", payload: c.payload, label: c.label })));
    addToLabelQueue(entries);
  }

  // Flattens one or more item ids into their {key,payload,label} codes
  // (codesForItem, same helper the bare print-all grid and the label
  // queue both already use) — shared by every "print these QR codes"
  // button below so they all build the exact same shape of entry.
  function codesForItemIds(ids) {
    const its = sorted.filter((it) => ids.includes(it.id));
    const out = [];
    for (const it of its) out.push(...codesForItem(it));
    return out;
  }

  // Replaces the old window.print()-driven QR printing (CSS classes
  // toggled on the live page, then window.print() to pop the
  // browser's own print dialog over whatever happened to be visible)
  // with the same real-PDF pipeline the Branding Stickers and Label
  // Sheet buttons use: the printed page is just the QR codes
  // themselves, laid out on the same Avery label-sheet geometry, with
  // no system print dialog forced open — it opens in a new tab like
  // any other PDF here, for the person to print (or not) on their own.
  async function printQrCodesPdf(codes) {
    if (!codes || codes.length === 0 || buildingQrPdf) return;
    // Open synchronously, before the PDF-building await below — see
    // the matching comment on handlePrintBrandStickerSheet for why.
    const win = window.open("", "_blank");
    setBuildingQrPdf(true);
    try {
      const entries = codes.map((c) => ({ type: "qr", payload: c.payload, label: c.label }));
      const pdfBytes = await buildLabelSheetPdfBytes(entries, new Set(), effectiveLabelFormatId);
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      if (win) {
        win.location.href = url;
      } else {
        window.alert("Your browser blocked opening the QR codes. Please allow pop-ups for this site and try again.");
      }
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      if (win) win.close();
      window.alert("Something went wrong building the QR code PDF. Please try again.");
    } finally {
      setBuildingQrPdf(false);
    }
  }

  function addBrandStickersToLabelQueue() {
    const n = Math.max(parseInt(brandStickerCount, 10) || 1, 1);
    addToLabelQueue(
      Array.from({ length: n }, () => ({ type: "brand", shape: brandStickerShape, style: brandStickerStyle }))
    );
  }

  // Quick one-click "print a full sheet" path, separate from the
  // label-queue flow below — reads brandStickerShape/brandStickerStyle
  // fresh at click time (plain component state, not anything cached
  // from an earlier click), so whichever Ink style tab is selected
  // right now is what prints, even if this is run again later in a
  // separate print session with a different tab selected. Always a
  // full, fresh sheet (no "already used" slots skipped) — that's what
  // the quantity toggle above the "How many?" field is for instead.
  async function handlePrintBrandStickerSheet() {
    if (buildingBrandStickerSheet) return;
    // Open the tab SYNCHRONOUSLY, in the same tick as the click,
    // before anything is awaited — Safari (and some other browsers)
    // only allows window.open() to bypass the popup blocker when it's
    // called directly inside a user gesture's own call stack. Building
    // the PDF needs an await (QR rendering is async), so if we waited
    // until after that to call window.open(), the gesture would have
    // already "expired" and the call would get silently blocked — no
    // error, nothing visible, just nothing happens, which is exactly
    // what was reported. Opening a blank tab first and later pointing
    // it at the real PDF keeps it inside the gesture.
    const win = window.open("", "_blank");
    setBuildingBrandStickerSheet(true);
    try {
      const entries = Array.from({ length: effectiveLabelFormat.perSheet }, () => ({
        type: "brand",
        shape: brandStickerShape,
        style: brandStickerStyle,
      }));
      const pdfBytes = await buildLabelSheetPdfBytes(entries, new Set(), effectiveLabelFormatId);
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      if (win) {
        win.location.href = url;
      } else {
        window.alert("Your browser blocked opening the sticker sheet. Please allow pop-ups for this site and try again.");
      }
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      if (win) win.close();
      window.alert("Something went wrong building the sticker sheet PDF. Please try again.");
    } finally {
      setBuildingBrandStickerSheet(false);
    }
  }

  function removeFromLabelQueue(qkey) {
    setLabelQueue((q) => q.filter((e) => e.qkey !== qkey));
  }

  function clearLabelQueue() {
    setLabelQueue([]);
  }

  // Opens straight into the browser's own PDF viewer, which has a
  // plain print icon that goes directly to the OS print dialog —
  // showing the computer's actually-installed printers, with the
  // usual print options (copies, page range, etc.). Deliberately NOT
  // using the Web Share API here: on a phone, navigator.share() pops
  // the full OS share sheet (Messages, Mail, Save to Files, AirDrop,
  // every other share target the device has) just to find "Print"
  // buried in the middle of it — a detour when printing is the only
  // thing this button is for.
  async function handlePrintLabelSheet() {
    if (labelQueue.length === 0 || buildingLabelSheet) return;
    // See the matching comment in handlePrintBrandStickerSheet above:
    // the tab has to open synchronously, before the PDF-building await
    // below, or the popup blocker silently eats it.
    const win = window.open("", "_blank");
    setBuildingLabelSheet(true);
    try {
      const pdfBytes = await buildLabelSheetPdfBytes(labelQueue, usedSlots, effectiveLabelFormatId);
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      if (win) {
        win.location.href = url;
      } else {
        window.alert("Your browser blocked opening the label sheet. Please allow pop-ups for this site and try again.");
      }
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      if (win) win.close();
      window.alert("Something went wrong building the label sheet PDF. Please try again.");
    } finally {
      setBuildingLabelSheet(false);
    }
  }

  // Builds the plain-paper alignment-test sheet for whichever format is
  // currently selected — no queue needed, since it's just outlines.
  async function handlePrintAlignmentTest() {
    if (buildingAlignmentTest) return;
    setBuildingAlignmentTest(true);
    try {
      const pdfBytes = buildLabelAlignmentTestPdfBytes(effectiveLabelFormatId);

      // Same reasoning as handlePrintLabelSheet above: open directly
      // into the browser's PDF viewer rather than through the Web
      // Share API's full OS share sheet, so "Print" is the very next
      // click instead of one option among many.
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
      if (!win) {
        window.alert("Your browser blocked opening the alignment test. Please allow pop-ups for this site and try again.");
      }
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      window.alert("Something went wrong building the alignment test PDF. Please try again.");
    } finally {
      setBuildingAlignmentTest(false);
    }
  }

  return (
    <div className="qr-page-root">
      <div className="qr-all-print-only">
        {departmentPrintGroups.map((group) => (
          <React.Fragment key={group.department}>
            <div className="qr-dept-label">
              {group.department} — {group.codes.length} {group.codes.length === 1 ? "code" : "codes"}
            </div>
            <div className="qr-print-grid-dense">
              {group.codes.map((entry) => (
                <div key={entry.key} className="qr-print-card" style={qrCardStyle}>
                  <div className="qr-brand-header" style={brandHeaderStyle}>CEPC-Lubbock</div>
                  <QRBox payload={entry.payload} color={BRAND_BLUE} />
                  <div className="qr-code-label" style={qrLabelStyle}>{entry.label}</div>
                </div>
              ))}
            </div>
          </React.Fragment>
        ))}
      </div>

      <div className="no-print" style={S.card}>
        <h2 style={S.cardTitle}>Branding Stickers</h2>
        <p style={S.tinyMuted}>
          One consistent design — not a different message each time — for branding equipment cases, boxes, or
          trailers: "CEPC-LUBBOCK" with a "Convention Equipment" tagline. Add as many as you need straight to the
          Label Sheet queue below.
        </p>
        <div style={{ display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
          <BrandStickerPreview shape={brandStickerShape} style={brandStickerStyle} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={S.fieldLabel}>Ink style</label>
            <div style={{ display: "flex", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
              {BRAND_STICKER_STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  style={{ ...S.catTab, flex: "1 0 auto", ...(brandStickerStyle === s.id ? S.catTabActive : {}) }}
                  onClick={() => setBrandStickerStyle(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <p style={{ ...S.tinyMuted, marginTop: -6, marginBottom: 14 }}>
              {BRAND_STICKER_STYLES.find((s) => s.id === brandStickerStyle)?.hint}
            </p>

            {!brandStickerSpecificQty ? (
              <>
                <button
                  style={{ ...addToLabelBtnStyle, marginTop: 10 }}
                  disabled={buildingBrandStickerSheet}
                  onClick={handlePrintBrandStickerSheet}
                >
                  {buildingBrandStickerSheet ? "Building…" : `Print Full Sheet (${effectiveLabelFormat.perSheet})`}
                </button>
                <div>
                  <button
                    type="button"
                    onClick={() => setBrandStickerSpecificQty(true)}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      marginTop: 10,
                      color: "#2471a3",
                      fontSize: 11,
                      fontWeight: 700,
                      textDecoration: "underline",
                      cursor: "pointer",
                    }}
                  >
                    Only need a few? Pick a specific quantity
                  </button>
                </div>
              </>
            ) : (
              <>
                <label style={S.fieldLabel}>
                  How many?
                  <input
                    style={S.fieldInput}
                    type="number"
                    min="1"
                    value={brandStickerCount}
                    onChange={(e) => setBrandStickerCount(e.target.value)}
                    onFocus={(e) => e.target.select()}
                  />
                </label>
                <button style={{ ...addToLabelBtnStyle, marginTop: 10 }} onClick={addBrandStickersToLabelQueue}>
                  + Add to Label Sheet
                </button>
                <p style={{ ...S.tinyMuted, marginTop: 8, marginBottom: 0 }}>
                  Adds to the label sheet queue below — use "More options" there to grey out any squares already
                  used on your physical sheet before printing.
                </p>
                <div>
                  <button
                    type="button"
                    onClick={() => setBrandStickerSpecificQty(false)}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      marginTop: 10,
                      color: "#2471a3",
                      fontSize: 11,
                      fontWeight: 700,
                      textDecoration: "underline",
                      cursor: "pointer",
                    }}
                  >
                    Print a full sheet instead
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div style={S.adminBar}>
        <h2 style={S.cardTitle}>Printable QR Codes</h2>
        <button
          style={S.addItemBtn}
          disabled={buildingQrPdf}
          onClick={() => printQrCodesPdf(departmentPrintGroups.flatMap((g) => g.codes))}
        >
          {buildingQrPdf ? "Building…" : "Print All QR Codes"}
        </button>
      </div>

      {sorted.length > 0 && (
        <div className="no-print" style={S.toolbar}>
          <div style={S.searchWrap}>
            <Icon.search />
            <input
              style={S.searchInput}
              placeholder="Search items…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      )}

      {groupedFiltered.length > 1 && (
        <div className="no-print" style={quickNavWrapStyle}>
          {groupedFiltered.map((g) => (
            <button
              key={g.department}
              type="button"
              style={quickNavChipStyle}
              onClick={() => {
                setOpenDepts((d) => ({ ...d, [g.department]: true }));
                const el = document.getElementById(deptSlug(g.department));
                if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              {g.department}
            </button>
          ))}
        </div>
      )}

      {selectedIds.length > 0 && (
        <div style={selectedBarStyle}>
          <span>
            {selectedIds.length} item{selectedIds.length > 1 ? "s" : ""} selected
          </span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              style={S.addItemBtn}
              disabled={buildingQrPdf}
              onClick={() => printQrCodesPdf(codesForItemIds(selectedIds))}
            >
              {buildingQrPdf ? "Building…" : "Print Selected"}
            </button>
            <button style={addToLabelBtnStyle} onClick={addSelectedToLabelQueue}>
              + Add to Label Sheet
            </button>
            <button style={S.secondaryBtn} onClick={() => setSelected({})}>
              Clear
            </button>
          </div>
        </div>
      )}

      {labelQueue.length > 0 && (
        <div className="no-print" style={labelQueueBarStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <span style={{ fontWeight: 700, fontSize: 13, color: "#2471a3" }}>
              {labelQueue.length} label{labelQueue.length > 1 ? "s" : ""} queued for label sheet printing
              {labelQueue.length + usedSlots.size > effectiveLabelFormat.perSheet
                ? ` (${Math.ceil((labelQueue.length + usedSlots.size) / effectiveLabelFormat.perSheet)} sheets)`
                : ""}
            </span>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button style={S.addItemBtn} disabled={buildingLabelSheet} onClick={handlePrintLabelSheet}>
                {buildingLabelSheet ? "Building…" : "Print Label Sheet"}
              </button>
              <button style={S.secondaryBtn} onClick={clearLabelQueue}>
                Clear
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            {labelQueue.map((e) => (
              <span key={e.qkey} style={labelQueueChipStyle}>
                {e.type === "brand"
                  ? `Branding sticker (${e.shape}, ${BRAND_STICKER_STYLE_LABELS[e.style] || "solid"})`
                  : e.label}
                <button type="button" style={labelQueueChipRemoveStyle} onClick={() => removeFromLabelQueue(e.qkey)}>
                  ×
                </button>
              </span>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setLabelSheetAdvancedOpen((v) => !v)}
            style={{
              background: "none",
              border: "none",
              padding: 0,
              marginTop: 10,
              color: "#2471a3",
              fontSize: 11,
              fontWeight: 700,
              textDecoration: "underline",
              cursor: "pointer",
            }}
          >
            {labelSheetAdvancedOpen ? "Fewer options" : "More options"}
          </button>

          {labelSheetAdvancedOpen && (
            <>
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  style={S.secondaryBtn}
                  disabled={buildingAlignmentTest}
                  onClick={handlePrintAlignmentTest}
                  title="Print a plain-paper outline sheet to check it lines up with your real labels before printing on them"
                >
                  {buildingAlignmentTest ? "Building…" : "Print Alignment Test"}
                </button>
              </div>

              <div style={{ marginTop: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, color: "#2471a3", fontWeight: 700 }}>
                    Already used on this sheet (tap to mark):
                  </span>
                  {usedSlots.size > 0 && (
                    <button
                      type="button"
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        color: "#2471a3",
                        fontSize: 11,
                        fontWeight: 700,
                        textDecoration: "underline",
                        cursor: "pointer",
                      }}
                      onClick={() => setUsedSlots(new Set())}
                    >
                      Clear marks ({usedSlots.size})
                    </button>
                  )}
                </div>
                <LabelSheetUsedGrid fmt={effectiveLabelFormat} usedSlots={usedSlots} onToggle={toggleUsedSlot} />
              </div>

              <p style={{ fontSize: 11, color: "#6a8bab", marginTop: 8, marginBottom: 0 }}>
                Formatted for {effectiveLabelFormat.label} sheets ({effectiveLabelFormat.cols} across,{" "}
                {effectiveLabelFormat.rows} down). This size's grid hasn't been checked against a real printed sheet
                yet — worth running one test page before buying a full box.{" "}
                "Print Label Sheet" opens it in a new tab for you to print. The first time you use a new box of
                labels, try "Print Alignment Test" first — print it on plain paper and hold it up to a light against
                a real label sheet to confirm the outlines line up before printing on the labels themselves.
              </p>
            </>
          )}
        </div>
      )}

      {sorted.length === 0 ? (
        <div style={S.card}>
          <p style={S.tinyMuted}>No items in the catalog yet.</p>
        </div>
      ) : groupedFiltered.length === 0 ? (
        <div style={S.card}>
          <p style={S.tinyMuted}>No items match "{search}".</p>
        </div>
      ) : (
        <div style={S.card}>
          {groupedFiltered.map((group) => {
            const deptSelectedIds = group.items.filter((it) => selected[it.id]).map((it) => it.id);
            return (
              <div key={group.department} id={deptSlug(group.department)} className="qr-dept-section">
                <div
                  className="no-print"
                  style={{ ...deptSectionHeaderStyle, cursor: "pointer" }}
                  onClick={() => setOpenDepts((d) => ({ ...d, [group.department]: !d[group.department] }))}
                >
                  <span style={deptSectionTitleStyle}>
                    <span style={{ display: "inline-block", marginRight: 6 }}>
                      {openDepts[group.department] ? "⌄" : "›"}
                    </span>
                    {group.department}
                  </span>
                  <button
                    style={{ ...deptPrintBtnStyle, ...(deptSelectedIds.length === 0 || buildingQrPdf ? S.btnDisabled : {}) }}
                    disabled={deptSelectedIds.length === 0 || buildingQrPdf}
                    onClick={(e) => {
                      e.stopPropagation();
                      printQrCodesPdf(codesForItemIds(deptSelectedIds));
                    }}
                  >
                    Print Selected{deptSelectedIds.length > 0 ? ` (${deptSelectedIds.length})` : ""}
                  </button>
                </div>
                <div className="dept-items-body" style={{ display: openDepts[group.department] ? "block" : "none" }}>
                {group.items.map((item) => {
                  const count = countFor(item);
                  const n = Math.max(parseInt(count, 10) || 1, 1);
                  const codes =
                    n > 1
                      ? Array.from({ length: n }, (_, i) => ({
                          key: `${item.id}-${i + 1}`,
                          payload: JSON.stringify({ name: item.name, unit: i + 1 }),
                          label: `${item.name} #${i + 1} of ${n}`,
                        }))
                      : [{ key: item.id, payload: JSON.stringify({ name: item.name }), label: item.name }];
                  const isOpen = Boolean(openItems[item.id]);

                  return (
                    <div key={item.id} className="accordion-item" data-item-id={item.id} style={accordionItemStyle}>
                      <div className="no-print" style={accordionHeaderStyle}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <input
                            className="no-print"
                            type="checkbox"
                            checked={Boolean(selected[item.id])}
                            onChange={() => toggleSelected(item.id)}
                            onClick={(e) => e.stopPropagation()}
                          />
                          <div onClick={() => toggleItem(item.id)} style={{ cursor: "pointer" }}>
                            <div style={{ fontWeight: 700, fontSize: 14, color: "#1a1a2e" }}>{item.name}</div>
                            <div style={S.tinyMuted}>{n === 1 ? "1 code" : `${n} codes`}</div>
                          </div>
                        </div>
                        <div className="no-print" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "#888" }}>
                            Codes:
                            <input
                              type="number"
                              min="1"
                              style={countInputStyle}
                              value={count}
                              onClick={(e) => e.stopPropagation()}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => setCountDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                              onBlur={() => commitCount(item)}
                            />
                          </label>
                          <button
                            style={{ ...printGroupBtnStyle, ...(buildingQrPdf ? S.btnDisabled : {}) }}
                            disabled={buildingQrPdf}
                            onClick={(e) => {
                              e.stopPropagation();
                              printQrCodesPdf(codes);
                            }}
                          >
                            {buildingQrPdf ? "Building…" : "Print All"}
                          </button>
                          <button
                            style={addToLabelBtnStyle}
                            onClick={(e) => {
                              e.stopPropagation();
                              addItemCodesToLabelQueue(item);
                            }}
                          >
                            + Label Sheet
                          </button>
                          <span style={{ color: "#bbb", fontSize: 18, cursor: "pointer" }} onClick={() => toggleItem(item.id)}>
                            {isOpen ? "⌄" : "›"}
                          </span>
                        </div>
                      </div>
                      <div className="accordion-body" style={{ display: isOpen ? "block" : "none", paddingBottom: 14 }}>
                        <div className="qr-print-grid" style={qrGridStyle}>
                          {codes.map((entry) => (
                            <div key={entry.key} className="qr-print-card" data-key={entry.key} style={qrCardStyle}>
                              <div className="qr-brand-header" style={brandHeaderStyle}>CEPC-Lubbock</div>
                              <QRBox payload={entry.payload} color={BRAND_BLUE} />
                              <div className="qr-code-label" style={qrLabelStyle}>{entry.label}</div>
                              <button
                                className="no-print"
                                style={{ ...printOneBtnStyle, ...(buildingQrPdf ? S.btnDisabled : {}) }}
                                disabled={buildingQrPdf}
                                onClick={() => printQrCodesPdf([entry])}
                              >
                                {buildingQrPdf ? "Building…" : "Print This Code"}
                              </button>
                              <button
                                className="no-print"
                                style={{ ...addToLabelBtnStyle, width: "100%" }}
                                onClick={() => addToLabelQueue([{ type: "qr", payload: entry.payload, label: entry.label }])}
                              >
                                + Add to Label Sheet
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <style>{`
        .screen-hide-print-show { display: none; }
        .qr-all-print-only { display: none; }
        @page {
          size: letter;
          margin: 0.4in;
        }
        @media print {
          body * { visibility: hidden; }
          .qr-page-root, .qr-page-root * { visibility: visible; }
          .qr-page-root { position: absolute; left: 0; top: 0; width: 100%; }
          /* Only force open the specific department section(s) and item(s)
             actually being printed — forcing the whole catalog open (as a
             blanket rule once did) makes the browser lay out every hidden
             QR canvas on every print action, which is what caused the lag
             on mobile. */
          .qr-dept-section:has(.accordion-item.qr-print-only-group) .dept-items-body,
          .qr-dept-section:has(.qr-print-card.qr-print-only) .dept-items-body {
            display: block !important;
          }
          .accordion-item.qr-print-only-group .accordion-body,
          .accordion-item:has(.qr-print-card.qr-print-only) .accordion-body {
            display: block !important;
          }
          .qr-print-grid {
            grid-template-columns: repeat(auto-fill, minmax(2in, 1fr)) !important;
            gap: 0.1in !important;
            margin-top: 0 !important;
            justify-items: center;
          }
          .accordion-item {
            border-bottom: none !important;
            margin-bottom: 0 !important;
          }
          .accordion-body {
            padding-bottom: 0.1in !important;
          }
          .qr-dept-section {
            margin-top: 0 !important;
          }
          .screen-hide-print-show { display: block; }
          /* Every printed QR code (any print action) comes out a
             consistent, fixed 2x2in card — same footprint as the text
             stickers below. Header and label text are sized as large as
             they can go while still leaving the canvas a reliably
             scannable ~1.25in, with room to spare over the ~1in floor. */
          .qr-print-card {
            page-break-inside: avoid;
            box-shadow: none !important;
            width: 2in !important;
            height: auto !important;
            min-height: 2in !important;
            max-width: none !important;
            box-sizing: border-box;
            display: flex !important;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            margin: 0 auto;
            padding: 0.07in !important;
          }
          .qr-print-card canvas {
            width: auto !important;
            height: auto !important;
            max-width: 1.25in !important;
            max-height: 1.25in !important;
          }
          .qr-brand-header {
            font-size: 16px !important;
            margin-bottom: 3px !important;
          }
          .qr-code-label {
            font-size: 14px !important;
            margin-top: 4px !important;
            line-height: 1.2 !important;
          }
          .sticker-print-card {
            width: 2in !important;
            height: 2in !important;
            max-width: none !important;
            aspect-ratio: auto !important;
            margin: 0 auto;
          }
          .no-print { display: none !important; }
          .qr-page-root:has(.qr-print-card.qr-print-only) .qr-print-card:not(.qr-print-only) {
            display: none;
          }
          .qr-page-root:has(.accordion-item.qr-print-only-group) .accordion-item:not(.qr-print-only-group) {
            display: none;
          }

          /* "Print All QR Codes" — bare codes only, grouped by department,
             to maximize how many fit on each page. Everything else on
             this page (forms, search bar, per-item headers/branding/
             labels) is hidden while this mode is active. */
          body.print-all-mode .qr-page-root > *:not(.qr-all-print-only) {
            display: none !important;
          }
          body.print-all-mode .qr-all-print-only {
            display: block !important;
          }
          .qr-dept-label {
            font-size: 10px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.3px;
            color: #555;
            margin: 10px 0 4px;
            break-after: avoid;
          }
          .qr-print-grid-dense {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(2in, 1fr));
            gap: 0.1in;
            margin-bottom: 0.1in;
            justify-items: center;
          }
        }
      `}</style>
    </div>
  );
}

const accordionItemStyle = { borderBottom: "1px solid #eee" };
const accordionHeaderStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "12px 4px",
  gap: 10,
};
const printGroupBtnStyle = {
  background: "#eef0f5",
  color: NAVY,
  border: "none",
  borderRadius: 6,
  padding: "5px 10px",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const quickNavWrapStyle = {
  display: "flex",
  gap: 8,
  overflowX: "auto",
  paddingBottom: 8,
  marginBottom: 4,
  WebkitOverflowScrolling: "touch",
};

const quickNavChipStyle = {
  background: "#eaf3fc",
  color: "#2471a3",
  border: "1px solid #b8d9f5",
  borderRadius: 999,
  padding: "6px 14px",
  fontSize: 12,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
  flexShrink: 0,
};

const deptSectionHeaderStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "10px 14px",
  marginTop: 16,
  marginBottom: 8,
  background: RIBBON_BLUE,
  borderRadius: 8,
  boxShadow: "0 2px 6px rgba(77,166,224,0.35)",
};

const deptSectionTitleStyle = {
  fontSize: 13,
  fontWeight: 800,
  textTransform: "uppercase",
  letterSpacing: 0.5,
  color: "#fff",
};

const deptPrintBtnStyle = {
  background: "rgba(255,255,255,0.92)",
  color: "#0b5ea8",
  border: "none",
  borderRadius: 6,
  padding: "5px 10px",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
};
const countInputStyle = {
  width: 46,
  fontSize: 12,
  padding: "3px 4px",
  borderRadius: 6,
  border: "1px solid #d9dce3",
  textAlign: "center",
};

const selectedBarStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  background: "#eaf3fc",
  border: "1px solid #b8d9f5",
  borderRadius: 10,
  padding: "10px 14px",
  fontSize: 13,
  fontWeight: 700,
  color: "#2471a3",
  marginBottom: 14,
};

const qrGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
  gap: 32,
  marginTop: 10,
};

const qrCardStyle = {
  background: "#fff",
  borderRadius: 10,
  padding: 14,
  textAlign: "center",
  boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
  border: "1px dashed #bbb",
};

const brandHeaderStyle = {
  fontSize: 15,
  fontWeight: 800,
  letterSpacing: 0.5,
  textTransform: "uppercase",
  color: BRAND_BLUE,
  marginBottom: 4,
};

const qrLabelStyle = {
  fontSize: 12,
  fontWeight: 700,
  marginTop: 6,
  color: "#1a1a2e",
};

const printOneBtnStyle = {
  marginTop: 8,
  width: "100%",
  background: "#eef0f5",
  color: NAVY,
  border: "none",
  borderRadius: 6,
  padding: "6px 0",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
};

// On-screen mock of the fixed PDF badge design (pdfBrandStickerOps) —
// not pixel-identical to the printed output, just enough to preview
// the layout: blue fill, inset white ring, wordmark, divider, tagline.
const brandStickerPreviewBaseStyle = {
  position: "relative",
  background: BRAND_BLUE,
  boxShadow: "0 6px 16px rgba(0,114,206,0.4)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  padding: "20px 14px",
  aspectRatio: "1",
  width: 150,
  flexShrink: 0,
};

const brandStickerPreviewCircleStyle = { ...brandStickerPreviewBaseStyle, borderRadius: "50%" };
const brandStickerPreviewSquareStyle = { ...brandStickerPreviewBaseStyle, borderRadius: 12 };

const brandStickerRingStyle = {
  position: "absolute",
  inset: 10,
  border: "1.5px solid rgba(255,255,255,0.85)",
  borderRadius: "inherit",
  pointerEvents: "none",
};

const brandStickerWordmarkStyle = {
  fontSize: 15,
  fontWeight: 800,
  color: "#fff",
  textAlign: "center",
  letterSpacing: 0.8,
  zIndex: 1,
};

const brandStickerDividerStyle = {
  width: 36,
  height: 1.5,
  background: "rgba(255,255,255,0.85)",
  zIndex: 1,
};

const brandStickerTaglineStyle = {
  fontSize: 9,
  fontWeight: 700,
  color: "#fff",
  textAlign: "center",
  textTransform: "uppercase",
  letterSpacing: 0.6,
  zIndex: 1,
};

// Low-ink preview variants (outline / stripe / mark) — on-screen mocks
// only, not pixel-identical to the printed PDF (pdfBrandStickerOps*).
const brandStickerPreviewLightBaseStyle = {
  ...brandStickerPreviewBaseStyle,
  background: "#fff",
  boxShadow: "0 1px 6px rgba(0,0,0,0.12)",
};

const brandStickerPreviewOutlineStyle = { ...brandStickerPreviewLightBaseStyle, border: `2px solid ${BRAND_BLUE}` };
const brandStickerPreviewOutlineCircleStyle = { ...brandStickerPreviewOutlineStyle, borderRadius: "50%" };
const brandStickerPreviewOutlineSquareStyle = { ...brandStickerPreviewOutlineStyle, borderRadius: 12 };
const brandStickerOutlineWordmarkStyle = { ...brandStickerWordmarkStyle, color: BRAND_BLUE };
const brandStickerOutlineDividerStyle = { ...brandStickerDividerStyle, background: BRAND_BLUE };
// Black, not blue — the tagline is a plain caption under the mark on
// every outline-family design (Outline, Rings, Sweep, Seal).
const brandStickerOutlineTaglineStyle = { ...brandStickerTaglineStyle, color: "#1a1a1a" };

// The edge-to-edge "CEPC-LUBBOCK" strip is identical for both the
// Rings and Final previews and, like the real PDF, crosses the
// ENTIRE badge width — not just whatever ring or white box sits
// behind it — so it's one shared block: a white band with a black
// bar top and bottom, and the blue wordmark centered over it.
const brandStickerStripWrapStyle = {
  position: "absolute",
  left: 0,
  right: 0,
  top: "39%",
  height: "22%",
  background: "#fff",
  zIndex: 2,
};
const brandStickerStripBarTopStyle = { position: "absolute", top: 0, left: 0, right: 0, height: "22%", background: "#111" };
const brandStickerStripBarBottomStyle = {
  position: "absolute",
  bottom: 0,
  left: 0,
  right: 0,
  height: "22%",
  background: "#111",
};
const brandStickerStripWordmarkStyle = {
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 15,
  fontWeight: 800,
  color: BRAND_BLUE,
  letterSpacing: 0.2,
};

// Italic serif, matching the printed PDF's embedded Gelasio Italic
// "please return to" (the wordmark and bottom caption stay plain
// bold sans, on-screen and in the PDF alike).
const brandStickerTaglineTextStyle = {
  fontSize: 8.5,
  fontWeight: 700,
  color: "#1a1a1a",
  textAlign: "center",
  textTransform: "uppercase",
  letterSpacing: 0.5,
  fontStyle: "italic",
  fontFamily: "Georgia, 'Times New Roman', serif",
  zIndex: 1,
};
const brandStickerBottomCaptionStyle = {
  fontSize: 5.5,
  fontWeight: 800,
  color: "#111",
  textAlign: "center",
  textTransform: "uppercase",
  letterSpacing: 0,
  zIndex: 1,
};

// Rings: a thin outer line plus a bolder inner ring with a real gap
// between them — "Please Return To" and "Convention Equipment" ride
// in that gap (top and bottom), same as the real SVG artwork, rather
// than being tucked inside the inner ring.
const brandStickerPreviewRingsStyle = {
  position: "relative",
  width: 150,
  aspectRatio: "1",
  background: "#fff",
  boxShadow: "0 1px 6px rgba(0,0,0,0.12)",
  border: `1.5px solid ${BRAND_BLUE}`,
  overflow: "hidden",
  flexShrink: 0,
};
const brandStickerPreviewRingsCircleStyle = { ...brandStickerPreviewRingsStyle, borderRadius: "50%" };
const brandStickerPreviewRingsSquareStyle = { ...brandStickerPreviewRingsStyle, borderRadius: 0 };
const brandStickerRingsInnerRingStyle = {
  position: "absolute",
  inset: "15%",
  border: `3px solid ${BRAND_BLUE}`,
  borderRadius: "inherit",
};
const brandStickerRingsTaglineWrapStyle = {
  position: "absolute",
  top: "7%",
  left: "4%",
  right: "4%",
  textAlign: "center",
  zIndex: 1,
};
const brandStickerRingsCaptionWrapStyle = {
  position: "absolute",
  bottom: "7%",
  left: 0,
  right: 0,
  textAlign: "center",
  zIndex: 1,
};

// Final: a solid blue fill edge-to-edge with a black outer stroke, an
// inset white center (also black-stroked) that "Please Return To" and
// "Convention Equipment" sit inside near its top/bottom — matching
// final_round.svg/final_square.svg, not the old single-box stacked
// layout.
const brandStickerPreviewFinalStyle = {
  position: "relative",
  width: 150,
  aspectRatio: "1",
  background: BRAND_BLUE,
  boxShadow: "0 6px 16px rgba(0,114,206,0.4)",
  border: "2px solid #111",
  overflow: "hidden",
  flexShrink: 0,
};
const brandStickerPreviewFinalCircleStyle = { ...brandStickerPreviewFinalStyle, borderRadius: "50%" };
const brandStickerPreviewFinalSquareStyle = { ...brandStickerPreviewFinalStyle, borderRadius: 0 };
const brandStickerFinalInnerStyle = {
  position: "absolute",
  inset: "12%",
  background: "#fff",
  border: "2.5px solid #111",
  borderRadius: "inherit",
};
const brandStickerFinalTaglineWrapStyle = {
  position: "absolute",
  top: "21%",
  left: "9%",
  right: "9%",
  textAlign: "center",
  zIndex: 1,
};
const brandStickerFinalCaptionWrapStyle = {
  position: "absolute",
  bottom: "15%",
  left: "9%",
  right: "9%",
  textAlign: "center",
  zIndex: 1,
};

// Sweep/Arc: a thin ring, heavier along the bottom — approximated
// on-screen with uneven border weight (the real PDF uses a true arc).
const brandStickerPreviewArcStyle = {
  ...brandStickerPreviewLightBaseStyle,
  borderStyle: "solid",
  borderColor: BRAND_BLUE,
  borderWidth: "2px 2px 8px 2px",
};
const brandStickerPreviewArcCircleStyle = { ...brandStickerPreviewArcStyle, borderRadius: "50%" };
const brandStickerPreviewArcSquareStyle = { ...brandStickerPreviewArcStyle, borderRadius: 12 };

// Flourish/Seal: a thin ring with small ticks at the four compass points.
const brandStickerPreviewFlourishStyle = {
  position: "relative",
  width: 150,
  aspectRatio: "1",
  background: "#fff",
  boxShadow: "0 1px 6px rgba(0,0,0,0.12)",
  border: `1.5px solid ${BRAND_BLUE}`,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  flexShrink: 0,
};
const brandStickerPreviewFlourishCircleStyle = { ...brandStickerPreviewFlourishStyle, borderRadius: "50%" };
const brandStickerPreviewFlourishSquareStyle = { ...brandStickerPreviewFlourishStyle, borderRadius: 12 };
const brandStickerFlourishTickVStyle = {
  position: "absolute",
  left: "50%",
  width: 2,
  height: 10,
  background: BRAND_BLUE,
  transform: "translateX(-50%)",
};
const brandStickerFlourishTickHStyle = {
  position: "absolute",
  top: "50%",
  width: 10,
  height: 2,
  background: BRAND_BLUE,
  transform: "translateY(-50%)",
};

const brandStickerPreviewStripeStyle = {
  ...brandStickerPreviewLightBaseStyle,
  justifyContent: "center",
  overflow: "hidden",
  padding: 0,
  gap: 0,
};
const brandStickerPreviewStripeCircleStyle = { ...brandStickerPreviewStripeStyle, borderRadius: "50%" };
const brandStickerPreviewStripeSquareStyle = { ...brandStickerPreviewStripeStyle, borderRadius: 12 };
const brandStickerStripeTaglineStyle = {
  ...brandStickerTaglineStyle,
  color: BRAND_BLUE,
  padding: "0 18px 8px",
};
const brandStickerStripeBandStyle = {
  width: "100%",
  background: BRAND_BLUE,
  padding: "9px 10px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};
const brandStickerStripeWordmarkStyle = { ...brandStickerWordmarkStyle, fontSize: 13 };

const brandStickerPreviewMarkStyle = brandStickerPreviewLightBaseStyle;
const brandStickerPreviewMarkCircleStyle = { ...brandStickerPreviewMarkStyle, borderRadius: "50%" };
const brandStickerPreviewMarkSquareStyle = { ...brandStickerPreviewMarkStyle, borderRadius: 12 };
const brandStickerMarkDotStyle = { width: 14, height: 14, borderRadius: "50%", background: BRAND_BLUE, zIndex: 1 };
const brandStickerMarkWordmarkStyle = { ...brandStickerWordmarkStyle, color: BRAND_BLUE };
const brandStickerMarkDividerStyle = { ...brandStickerDividerStyle, background: BRAND_BLUE };
const brandStickerMarkTaglineStyle = { ...brandStickerTaglineStyle, color: BRAND_BLUE };

// Retro badge preview — a thick ring, a bold wordmark band flanked by
// stars, and a (straight, on-screen only — the real PDF curves it)
// caption near the top.
const brandStickerPreviewRetroStyle = {
  position: "relative",
  width: 150,
  aspectRatio: "1",
  background: "#fff",
  boxShadow: "0 1px 6px rgba(0,0,0,0.15)",
  border: `14px solid ${BRAND_BLUE}`,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  boxSizing: "border-box",
};
const brandStickerPreviewRetroCircleStyle = { ...brandStickerPreviewRetroStyle, borderRadius: "50%" };
const brandStickerPreviewRetroSquareStyle = { ...brandStickerPreviewRetroStyle, borderRadius: 12 };
const brandStickerRetroTopCaptionStyle = {
  position: "absolute",
  top: 28,
  left: 10,
  right: 10,
  textAlign: "center",
  fontSize: 8,
  fontWeight: 700,
  letterSpacing: 2,
  color: BRAND_BLUE,
  textTransform: "uppercase",
};
const brandStickerRetroBandStyle = {
  width: "100%",
  background: BRAND_BLUE,
  padding: "8px 4px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
};
const brandStickerRetroStarStyle = { color: "#fff", fontSize: 11, lineHeight: 1 };
const brandStickerRetroWordmarkStyle = { ...brandStickerWordmarkStyle, fontSize: 14 };

// A small grid shaped like the physical label sheet (fmt.cols across,
// reading order left-to-right/top-to-bottom, square or round cells to
// match fmt.shape) so a sheet that's already missing a few labels can
// have those squares tapped off before printing — "Print Label Sheet"
// then skips every marked square on the first page and fills the rest
// from the queue in order, same reading order as the grid itself.
function LabelSheetUsedGrid({ fmt, usedSlots, onToggle }) {
  const cellSize = fmt.perSheet > 20 ? 22 : 28;
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${fmt.cols}, ${cellSize}px)`,
        gap: 4,
        marginTop: 6,
      }}
    >
      {Array.from({ length: fmt.perSheet }, (_, slot) => {
        const used = usedSlots.has(slot);
        return (
          <button
            key={slot}
            type="button"
            onClick={() => onToggle(slot)}
            title={used ? `Square ${slot + 1} — marked already used, will be skipped` : `Square ${slot + 1} — open`}
            style={{
              width: cellSize,
              height: cellSize,
              borderRadius: fmt.shape === "circle" ? "50%" : 5,
              border: `1.5px solid ${used ? "#c0392b" : "#8fb8d9"}`,
              background: used ? "#f9d6d2" : "#eaf3fc",
              cursor: "pointer",
              padding: 0,
            }}
          />
        );
      })}
    </div>
  );
}

// Real rendered artwork for the on-screen style picker — generated
// directly from the same PDF-drawing code used for printing (see
// pdfBrandStickerOpsFinal / pdfBrandStickerOpsOutlineRings), rasterized
// to a PNG once. This guarantees the picker always shows exactly what
// will print, instead of a hand-maintained CSS approximation that can
// drift out of sync.
const BRAND_STICKER_PREVIEW_FINAL_SQUARE_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAAEsCAIAAAD2HxkiAABPLUlEQVR42u1dd3yURfp/Zt733ZrdTSWdQAgp9C5FwRMU24End3qecioIKieoWLCd/cRyp2DB7nk/hbtTVA4B9dSTpoACUiMIhJIG6dlsf9+Z+f0xyZs3u8kmYAig8/3shw/ZfWfead95yjwzgxhjICAgcOqARRMICAgSCgj8oiGH/U0oY5SKdhEQOElAGEsYtfhG2IQCAqeLJKSUYYze+6507TffYwVTBgBINJCAQCeBYQRUpWNHD75ieDqnW9MvTVBVjTF23d+WidYSEDh5uO5vy3S6cYTbhA6rIktYlmXN5AKEAISyKiDQCZYgMCaH6jVNc1iVdhwzlCKNULA7tWuWgmIBRoRSKiDwExVRQBKoAXh3ihasohS1Q8Jm4ioWUKyChAICnUNCaNPJIredkDR+BAkFBH4iCTmhAI6ThIAMHwEBgZ9mE7bNIxExIyAAImxNQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQECQUEBAQJBQQAB+7peEdh0YEZfNCMDpdTyv9AsjodkJSMhhgdMGjELI+4siIYIfvwDVByBuXxM4HYQgA8UGPUafktF46kj46YPYVy1EocDpAApAbQlw05e/ABJSAhYn/PgF/O8p0PwUgIr+FzhNoPnhrUlw3jzInQABN2Dp5ysJEYaQB9cdoQgNGjRo7NixjDGExMVPAqfIEmQMIbR27dpt27fjuiM05Ol6V8WpUEeRhBGmjF5wwQVPPfWUGAcCpxzz5s3btm0bRpieCgepfGruTGQUAHw+n6ZpmqbJsizGgcCpUUI1TZZln8/X6CD9JTlmAAAwxpx+goQCpxCyLGOMRcSMgACIsDUBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQFBQgEBQUIBAQE4oy+EOTFQGn6zKEIo7IbDsGcir/tgjDHG2rqmBlq7xY5SijFu6ypFSimlVC+JsUiRBW6r2MdbzY7UIsozeoatNpcxoZ5bR0plfKytdmjrApaOtxXvEX67IELo1N7o8osjYavNTQgxMqTdLolOgFaflySprVsm+RvbeumJjY+2qmksRkdq0ZFnWn1Xqwk7Uqq2HutIO3SwrfgbjS81zoCChCcdu3bt0jTNYrEEAgG/32+z2XJycux2u7E/tm/fLsuyyWTyer2SJA0cODDsZtbDhw9XVFQ4nU5VVRsaGnjnmUymuLi4Hj16GPuScywYDH788cfjx4+Pj48Pu1qY/3/Dhg07duyQZfmcc86x2WwOh8PlcgGA3+/fvn27w+GQJKmhoUHTNJ7E5XJlZGQ4HI5WL471eDy7d+92uVyU0oaGBgCIi4vLycmRJIk/wP89duzYoUOHYmNjCSFut5t/Kcuyy+Xq0aOHoigAUFdXV1ZW5na7McZOp5M/KUmS0+lMT093OByU0m3btimKYjKZPB6PyWTq378/ABw9erSkpMRqtXo8noEDB1osFkLItm3bzGazLMsej0fTNLvd3qtXL5vNZqyC3+/fuXOnw+FACPXq1UuWZd5EO3bs0DTNZDI1NDQMGDDAbreHtSRj7MCBA7W1tYQQq9VqNpu9Xq+qqna7PTY2NjMzU+9fSZICgcAXX3xx5MgRi8UyatSogoICYRNCl11u/MUXX1x11VV9+vSZPXv2smXL7rjjjj59+tx3332hUIjrJ6qqfvTRR+edd17fvn1nzpz51VdfGfUxrmVt27btzjvvLCgomDhx4scff/yf//xnxYoVM2fOvOiii7hGpCfhU+wrr7xyxRVXfP7553waNmbl9XqnTJly++23u1wus9l800039e/f//Dhw/wBt9v91ltvjR49uqCgYMGCBStXrly5cuU//vGPAQMGrF692pibsYTV1dULFy7s06fPiBEjPvzww6VLl1577bX9+/d/5513EEK8mnzIPvbYYwUFBSNHjnz//fdXrFixYsWK+++/f/jw4bW1tTy32bNnDxs27MMPP/y///u/goKCc845Z9WqVS+88EJBQcH69esBQFXVZcuWTZgwgTfpmjVreP579+696667zjnnnKVLlwYCAQAIhUJLly4dN25cnz59XnrppY8//vjee+/t16/fgw8+qKqqrh/W19c/99xz/fv3LygomD9/PkKIEEIp/eSTT6ZPnz5+/Ph//vOffGYJ00J37tzZu3fvBx98cOXKldddd11BQcETTzyxYsWKCRMmTJ06lT/GVZ4lS5b07dv3ww8/NJvNZWVlF1100bRp0wKBAC8AnIl3dnOoqsYY+9OLqwBAdibBnA1wxzaYuwXmbu20z23fwb374NfPcPk7Z84czhnWYfCH77vvPgB4++23+ZeTJ08GgOeee86Y25gxYwBg9+7djDFN04yZ8D+/+eYbAJg8ebL+fWFh4dChQ41P8tFz9OjRuLg4jPFtt91mzI2/64knngCAAwcO6MRwOBz8T0II/3LIkCEAUFxcrOd8wQUXfPDBB5Fl01N5PB6EUG5uLv+yrq4uNjYWAH744Qf+DH+stLQUAPr06aMn93q9/fv3r6ys5CVMS0t7/fXXee0A4IILLuCPpaenr127Vn/dqFGjAGDr1q28SLxUn3322a233qqzi2P48OEAUFZWxv8cP348ALz77rs8of7kqFGjZFmOj48vKyujlIZCIcbY22+//fDDD7fVrU899VRBQQH/ZtKkSQDw3XffMcYeeOCB888/nzEWDAYZYy+++CIAPPPMM3ryVatWAcBNN93Uant2ZETNmTOnUS389TNw7z647bvOHPZzt8Ad22DOBtmZBAB/enGVTjeOM0wS8mm1sLAQIZSRkcEH0MSJE2VZ/vrrr/XH6uvr9+3bFxMT061bNz53Rtr0O3bsQAh17949GAzymb5Hjx5PPvlkpHL40EMPXXLJJWazmYuOsNy2bt2qKMqBAwe4JpadnX333XdbrVajWDt48KDD4VAUJRgMchfOI488wkdzW06jnTt3Msa6d+9OCAkGgy6Xa+jQoQBQVFRknDp3796NEMrKygqFQrwWVqv12Wef5fr5tm3bUlJSpk2bxjVJAOjduzcncGZmJleGMcZut7uoqEhRlISEBEKI7q3ZvXt3z549dcJz5fbIkSMOh8NisaiqSggZM2aMoii7du3S1QcuRYcOHTp37tyampqnn36aS29CyN69e3NzcznJw7oVANasWTNv3jzejD/88APGODExkRCSnJyckpICAPxFc+bMGTJkyJ133qlpGi/DuHHjUlJSXnvttUOHDkmS1JZ3R6ijnSO0JUlCCB08eJDP5bz/KioqNE3LysrSFZuqqqqKiooePXrExcXxJJEOgKKiIsbYWWedZTabLRbLjBkzKKUTJkzQ9Rlu/W/atGnr1q0vv/xybGxsYWFhRUUFN8n0rIYNG6aq6syZM7/88kvOvQceeCA1NVUfXtXV1bW1tfn5+cnJyWazedGiRf/+979HjhzJjZzIsnHml5eXA0BeXp4kSWazmRCya9cui8UyYMAAnko3bhljw4YNM5lMFovllltuOXDgwIQJEywWCwBkZma+8cYbACBJ0v79+zkJuWG5YMECLmYBoLKysqqqKiUlJTU1VW8ujHFZWVmPHj34N/xJt9tdUVHRq1evuLg4RVEkSdq6dauqqmPHjjWWqri4WJKkBx54wOl0vv766wcOHOAPV1ZWZmVlRV5Pzf988MEHf/Ob33CFtqSkJD09nZfn0ksvvffee3nOL7zwAqX0t7/9LS8Pz9Zms8XFxfGJ1WhKCBKeLHg8ngMHDqSkpOTn50uSVFtb+/LLLzudzhtvvFEf0wcPHgSAnj17SpLEjS4u/Yxdvm/fPgBYvXr1yy+/fN11123YsMFms+lyQMe8efNmz55ts9ny8/N9Ph9X6nhWPPObbrpp/Pjxhw4dmjBhwq233up2u40ygWuqXDgvWrToueeee/jhh51OJ6U0TBqE4dChQwAQHx9fU1Nz9OjRm2++uaKi4rXXXuPyXx/EP/74I/d5vPzyy3fdddcHH3zApQf/NTk5efDgwby0/Mnc3FzeSmeddZbNZuM/lZeXE0J69eqlKAovM2+Eo0eP8qlNJ2FpaSljLDExsbq6ur6+/pVXXlmxYsWtt97KbWlOby6uExMTHQ7HnDlzvF7v448/jjEmhHg8Hj3DSEl41llnOZ1OhNDRo0f9fn/v3r3NZjNjrEePHgUFBQihUCi0Zs0ahFC/fv3CPDrcdPf5fMIxc9IlIbesuL30zjvvzJ8//1e/+lVeXt7//ve/3r176942Pu7z8/ON3awPXCMJs7Oz7XZ7cXFxeno615qMYvCjjz6KjY2dOnUqxpgbP5s2bdJLwtctXC7XqlWr7r//fozx888/P378+IqKCuM6G1cg8/Pz7Xa7pmk+n693796tykDjiOTF27p167x583Jycr766qvdu3dPnTqVj3X9sb1793Jq2e328vLy2NhYbjoaR6csy3qb9OjRg6c16myc8NnZ2fr8gjFWVZWblEYS8rpUVlY++uij/fv3nzt37scff7xgwQK+iKq3zP79+3NycritlZqaunjx4sLCQlVVg8Eg1xFarbs+MfGi9urVi3cEN1wBoLq6mtu6iYmJxlK53e6GhgbGWLdu3cQSRVeQ8MiRI3wwybKck5OzePHivn378i7Ulwr5COazPidDMBgsLCwcMmQIf6ympqakpMRut99xxx0mkykrK2vt2rVcvdEVQkLIvffem52dff/993P7ii9F8DHK89m0aZPD4ejTp8/jjz9+/vnnT5s2bfPmzU899dTf/vY3XahysTxp0qRrr72Wj2Pu5oleWT7cuavT6/UuX7788OHDeXl5uozlxg93w86aNatHjx5nn332Cy+8wH8y8plbWfv27XO5XMnJycY1QJ0zOj91Xa6qqkrTNH248y9541977bW33357z549586du3nz5ksvvTRsWb+ioiI7OxshlJSUdOedd95xxx3z589/6KGH4uPj9aZrdZGQTwG8+/Q5VJ9AFUXR/2McEqWlpZWVlfHx8Xwt6oxbuMdnVqyMpml82j777LOvuuqq3/3ud3379tXDWXQhxpXG7t27a5oWCoUQQm+99dYjjzzCfyWElJaW1tXVZWZmUkqDweCoUaPuu+8+n8/36quvco8ZxnjBggVZWVmPPfbY+PHjL7nkkt///vcAsHnzZq/Xqy8tvP7665999pmmaV6vd9y4cYsWLZJl+fvvv9fnaULInj17ACApKSkYDPp8vueffz4pKWnp0qXcgAnzIjDGMMahUKikpITrk7Is33nnnV6v95577glbO6mpqTl06JDdbjebzcFgMD09/a9//StC6NVXX+WF5C2jaVppaWlVVVVGRgbXhMMEUX19vSRJ8fHx3BvMHYY7duyIjY3laiR/TNM0PqFkZWUxxmbOnJmcnPz444+XlZXpFWGMhUKh6urqjIwM/vaZM2d279596dKlCxcuNArbtuZZTdP4pJCdna1PZLwxExISuI3q9/t5UTVNQwh98803qqpOmzbN6FgSJDw5UluWZVkuLi6WZXnQoEF85YoPKV0X4oEUR44cMZlMI0eOlGWZLyU//fTTF1xwgb7U29DQwDOxWCxms9lkMkmS9PLLL3/44YcIIb7Kv3jx4nfffXfo0KHnnXfe6NGjp06dmpOTU1FRcfToUYwxJ0N5eflXX30lyzL3Rubn52uaxsvG9UBJkoqLixVFGTFihNlsttlsiqLU1tbefffd+nQeqY6aTKaysrKePXvyUdu3b9/s7Ozdu3dv2rRJlmWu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";
const BRAND_STICKER_PREVIEW_RINGS_SQUARE_PNG =
  "data:image/png;base64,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";

const brandStickerPreviewImgStyle = {
  width: 150,
  height: 150,
  flexShrink: 0,
  boxShadow: "0 1px 6px rgba(0,0,0,0.12)",
  borderRadius: 4,
};

// On-screen mock dispatcher for the printable badge designs — mirrors
// pdfBrandStickerOps's style switch, but in plain CSS.
function BrandStickerPreview({ shape, style }) {
  if (style === "final") {
    return (
      <img
        src={BRAND_STICKER_PREVIEW_FINAL_SQUARE_PNG}
        alt="Final style brand sticker preview"
        style={brandStickerPreviewImgStyle}
      />
    );
  }
  if (style === "retroBadge") {
    const containerStyle =
      shape === "circle" ? brandStickerPreviewRetroCircleStyle : brandStickerPreviewRetroSquareStyle;
    return (
      <div style={containerStyle}>
        <div style={brandStickerRetroTopCaptionStyle}>Convention Equipment</div>
        <div style={brandStickerRetroBandStyle}>
          <span style={brandStickerRetroStarStyle}>&#9733;</span>
          <div style={brandStickerRetroWordmarkStyle}>CEPC-LUBBOCK</div>
          <span style={brandStickerRetroStarStyle}>&#9733;</span>
        </div>
      </div>
    );
  }
  if (style === "outline") {
    const containerStyle =
      shape === "circle" ? brandStickerPreviewOutlineCircleStyle : brandStickerPreviewOutlineSquareStyle;
    return (
      <div style={containerStyle}>
        <div style={brandStickerOutlineWordmarkStyle}>CEPC-LUBBOCK</div>
        <div style={brandStickerOutlineDividerStyle} />
        <div style={brandStickerOutlineTaglineStyle}>Convention Equipment</div>
      </div>
    );
  }
  if (style === "outlineRings") {
    return (
      <img
        src={BRAND_STICKER_PREVIEW_RINGS_SQUARE_PNG}
        alt="Rings style brand sticker preview"
        style={brandStickerPreviewImgStyle}
      />
    );
  }
  if (style === "outlineArc") {
    const containerStyle = shape === "circle" ? brandStickerPreviewArcCircleStyle : brandStickerPreviewArcSquareStyle;
    return (
      <div style={containerStyle}>
        <div style={brandStickerOutlineWordmarkStyle}>CEPC-LUBBOCK</div>
        <div style={brandStickerOutlineDividerStyle} />
        <div style={brandStickerOutlineTaglineStyle}>Convention Equipment</div>
      </div>
    );
  }
  if (style === "outlineFlourish") {
    const containerStyle =
      shape === "circle" ? brandStickerPreviewFlourishCircleStyle : brandStickerPreviewFlourishSquareStyle;
    return (
      <div style={containerStyle}>
        <div style={{ ...brandStickerFlourishTickVStyle, top: -5 }} />
        <div style={{ ...brandStickerFlourishTickVStyle, bottom: -5 }} />
        <div style={{ ...brandStickerFlourishTickHStyle, left: -5 }} />
        <div style={{ ...brandStickerFlourishTickHStyle, right: -5 }} />
        <div style={brandStickerOutlineWordmarkStyle}>CEPC-LUBBOCK</div>
        <div style={brandStickerOutlineDividerStyle} />
        <div style={brandStickerOutlineTaglineStyle}>Convention Equipment</div>
      </div>
    );
  }
  if (style === "stripe") {
    const containerStyle =
      shape === "circle" ? brandStickerPreviewStripeCircleStyle : brandStickerPreviewStripeSquareStyle;
    return (
      <div style={containerStyle}>
        <div style={brandStickerStripeTaglineStyle}>Convention Equipment</div>
        <div style={brandStickerStripeBandStyle}>
          <div style={brandStickerStripeWordmarkStyle}>CEPC-LUBBOCK</div>
        </div>
      </div>
    );
  }
  if (style === "mark") {
    const containerStyle =
      shape === "circle" ? brandStickerPreviewMarkCircleStyle : brandStickerPreviewMarkSquareStyle;
    return (
      <div style={containerStyle}>
        <div style={brandStickerMarkDotStyle} />
        <div style={brandStickerMarkWordmarkStyle}>CEPC-LUBBOCK</div>
        <div style={brandStickerMarkDividerStyle} />
        <div style={brandStickerMarkTaglineStyle}>Convention Equipment</div>
      </div>
    );
  }
  const containerStyle = shape === "circle" ? brandStickerPreviewCircleStyle : brandStickerPreviewSquareStyle;
  return (
    <div style={containerStyle}>
      <div style={brandStickerRingStyle} />
      <div style={brandStickerWordmarkStyle}>CEPC-LUBBOCK</div>
      <div style={brandStickerDividerStyle} />
      <div style={brandStickerTaglineStyle}>Convention Equipment</div>
    </div>
  );
}

const addToLabelBtnStyle = {
  marginTop: 8,
  background: "#e8f6ee",
  color: "#1e7a46",
  border: "none",
  borderRadius: 6,
  padding: "6px 10px",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const labelQueueBarStyle = {
  background: "#eaf3fc",
  border: "1px solid #b8d9f5",
  borderRadius: 10,
  padding: "12px 14px",
  marginBottom: 14,
};

const labelQueueChipStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: "#fff",
  border: "1px solid #b8d9f5",
  borderRadius: 999,
  padding: "4px 6px 4px 10px",
  fontSize: 11,
  fontWeight: 600,
  color: "#2471a3",
};

const labelQueueChipRemoveStyle = {
  background: "#eaf3fc",
  border: "none",
  borderRadius: "50%",
  width: 16,
  height: 16,
  lineHeight: "16px",
  fontSize: 12,
  color: "#2471a3",
  cursor: "pointer",
  padding: 0,
};

