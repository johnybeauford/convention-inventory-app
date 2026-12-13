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

function clearPrintMarks() {
  document.querySelectorAll(".qr-print-only, .qr-print-only-group").forEach((el) => {
    el.classList.remove("qr-print-only", "qr-print-only-group");
  });
}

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

// Prints every code on the page, across every item in the whole catalog
// (regardless of search filter or which accordions happen to be open),
// as a dense, bare grid grouped by department — no forms, no per-item
// headers, no per-code labels, just codes and a small department line,
// to fit as many as possible on each page.
function printAll() {
  clearPrintMarks();
  document.body.classList.add("print-all-mode");
  // Forces the class change to apply synchronously before printing —
  // without this, some browsers can defer it to the next paint, so
  // print can fire using stale styles that still show the whole page.
  void document.body.offsetHeight;
  const cleanup = () => {
    document.body.classList.remove("print-all-mode");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
}

// Prints one or more specific codes/stickers by their key, hiding
// everything else that would otherwise show on the page.
function printCodes(keys) {
  clearPrintMarks();
  const found = keys.map((k) => document.querySelector(`.qr-print-card[data-key="${k}"]`)).filter(Boolean);
  if (found.length === 0) return;
  found.forEach((el) => el.classList.add("qr-print-only"));
  const cleanup = () => {
    clearPrintMarks();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
}

// Prints just one specific code, wherever it is.
function printOneCode(key) {
  printCodes([key]);
}

// Prints every code belonging to one or more items — used for both
// "Print All" on a single item's header and "Print Selected" across a
// custom group, since both just mark a set of items to keep visible.
function printItemGroups(itemIds) {
  clearPrintMarks();
  const found = itemIds
    .map((id) => document.querySelector(`.accordion-item[data-item-id="${id}"]`))
    .filter(Boolean);
  if (found.length === 0) return;
  found.forEach((el) => el.classList.add("qr-print-only-group"));
  const cleanup = () => {
    clearPrintMarks();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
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
// prints to now: 12 per sheet, 3 across x 4 down. Avery's own site
// doesn't publish exact margin/pitch numbers for it, so this starts
// from a plain centered grid and needs a "Print Alignment Test" page
// checked against a real sheet before trusting it for a full batch —
// if it's off, nudge marginX/marginY below by however many points it's
// off by. QR codes print here too — a QR code is itself square, so
// this die-cut shape never clips one.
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
  },
};
// Derive the format's margins from its grid so the cells are always
// centered on the sheet, rather than hand-maintaining margins that
// could drift out of sync with cols/rows/cellW/cellH above. gapX/gapY
// (an explicit gap between columns/rows, on top of the cell size
// itself) default to 0 — plain touching cells, which is correct for
// this format today.
for (const fmt of Object.values(LABEL_FORMATS)) {
  const gapX = fmt.gapX || 0;
  const gapY = fmt.gapY || 0;
  fmt.pitchX = fmt.cellW + gapX;
  fmt.pitchY = fmt.cellH + gapY;
  fmt.marginX = (LABEL_PAGE_W - (fmt.cols * fmt.cellW + (fmt.cols - 1) * gapX)) / 2;
  fmt.marginY = (LABEL_PAGE_H - (fmt.rows * fmt.cellH + (fmt.rows - 1) * gapY)) / 2;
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

function labelPdfTextWidth(text, size, bold) {
  // Bold uppercase text (the sticker/label font) runs noticeably wider
  // than the 0.56 average used for regular text, so it gets its own,
  // more conservative factor — this matters a lot more here than it
  // used to, now that the big 4x5 format renders this same text at
  // 28pt instead of the ~10-14pt the smaller formats use, where a
  // small per-character underestimate used to be too tiny to notice.
  return String(text).length * size * (bold ? 0.66 : 0.56);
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
  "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";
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
    pushEdgeToEdgeStrip(outerRadius);
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, outerRadius, [0, 0, 0], outerStrokeWidth));
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, innerRadius, [0, 0, 0], innerStrokeWidth));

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
    pushEdgeToEdgeStrip(null);
    ops.push({ type: "strokerect", x: outerX, y: outerY, w: outerSide, h: outerSide, color: [0, 0, 0], lineWidth: 1.6 * scale });
    ops.push({ type: "strokerect", x: innerX, y: innerY, w: innerSide, h: innerSide, color: [0, 0, 0], lineWidth: 2 * scale });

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
    pushEdgeToEdgeStrip(outerRadius);
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, outerRadius, PDF_BRAND_COLOR_RGB, outerWidth));
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, innerRadius, PDF_BRAND_COLOR_RGB, innerWidth));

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
    pushEdgeToEdgeStrip(null);
    ops.push({ type: "strokerect", x: outerX, y: outerY, w: outerSide, h: outerSide, color: PDF_BRAND_COLOR_RGB, lineWidth: 1.5 * scale });
    ops.push({ type: "strokerect", x: innerX, y: innerY, w: innerSide, h: innerSide, color: PDF_BRAND_COLOR_RGB, lineWidth: 4 * scale });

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
      font: "F2",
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

  const qrSize = 84;
  const qrY1 = bannerTop - bannerH - 3;
  const qrY0 = qrY1 - qrSize;
  if (ref) {
    ops.push({ type: "image", name: ref.resourceName, x: box.cx - qrSize / 2, y: qrY0, w: qrSize, h: qrSize });
  }
  // Sized and spaced to use the clearance between the QR and the
  // border's inner edge as fully as it safely can (checked against
  // the longest labels items actually use) — bigger than the other
  // QR styles' caption size, without touching the QR above it or the
  // border below it, and without changing the QR's own size at all.
  ops.push(...pdfQrLabelTextOps(box, qrY0, entry.label, 9, 2, 8, bannerW - 4));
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
  const [brandStickerShape, setBrandStickerShape] = useState("circle"); // circle | square
  const [brandStickerCount, setBrandStickerCount] = useState("1");
  const [brandStickerStyle, setBrandStickerStyle] = useState("final"); // final | outlineRings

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

  function addBrandStickersToLabelQueue() {
    const n = Math.max(parseInt(brandStickerCount, 10) || 1, 1);
    addToLabelQueue(
      Array.from({ length: n }, () => ({ type: "brand", shape: brandStickerShape, style: brandStickerStyle }))
    );
  }

  function removeFromLabelQueue(qkey) {
    setLabelQueue((q) => q.filter((e) => e.qkey !== qkey));
  }

  function clearLabelQueue() {
    setLabelQueue([]);
  }

  // Same Web-Share-API-first, blob-fallback pattern already proven out
  // for printing orders (see handlePrintOrder in OrdersPage.jsx) —
  // hands a real PDF file straight to the OS share sheet, which has
  // its own native Print option, rather than relying on window.print().
  async function handlePrintLabelSheet() {
    if (labelQueue.length === 0 || buildingLabelSheet) return;
    setBuildingLabelSheet(true);
    try {
      const pdfBytes = await buildLabelSheetPdfBytes(labelQueue, usedSlots, effectiveLabelFormatId);
      const fileName = `Label Sheet - ${labelQueue.length} labels.pdf`;

      if (typeof navigator.canShare === "function") {
        try {
          const file = new File([pdfBytes], fileName, { type: "application/pdf" });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: fileName });
            return;
          }
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }

      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
      if (!win) {
        window.alert("Your browser blocked opening the label sheet. Please allow pop-ups for this site and try again.");
      }
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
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
      const fileName = `Alignment Test - ${effectiveLabelFormat.label}.pdf`;

      if (typeof navigator.canShare === "function") {
        try {
          const file = new File([pdfBytes], fileName, { type: "application/pdf" });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: fileName });
            return;
          }
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }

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
            <label style={S.fieldLabel}>Shape</label>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <button
                type="button"
                style={{ ...S.catTab, flex: 1, ...(brandStickerShape === "circle" ? S.catTabActive : {}) }}
                onClick={() => setBrandStickerShape("circle")}
              >
                Circle
              </button>
              <button
                type="button"
                style={{ ...S.catTab, flex: 1, ...(brandStickerShape === "square" ? S.catTabActive : {}) }}
                onClick={() => setBrandStickerShape("square")}
              >
                Square
              </button>
            </div>
            <p style={{ ...S.tinyMuted, marginTop: -6, marginBottom: 14 }}>
              Only matters on square/rectangular label stock — round label stock always prints it as a circle badge.
            </p>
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
          </div>
        </div>
      </div>

      <div style={S.adminBar}>
        <h2 style={S.cardTitle}>Printable QR Codes</h2>
        <button style={S.addItemBtn} onClick={printAll}>
          Print All QR Codes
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
            <button style={S.addItemBtn} onClick={() => printItemGroups(selectedIds)}>
              Print Selected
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
              <button
                type="button"
                style={S.secondaryBtn}
                disabled={buildingAlignmentTest}
                onClick={handlePrintAlignmentTest}
                title="Print a plain-paper outline sheet to check it lines up with your real labels before printing on them"
              >
                {buildingAlignmentTest ? "Building…" : "Print Alignment Test"}
              </button>
              <button style={S.secondaryBtn} onClick={clearLabelQueue}>
                Clear
              </button>
            </div>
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
          <p style={{ fontSize: 11, color: "#6a8bab", marginTop: 8, marginBottom: 0 }}>
            Formatted for {effectiveLabelFormat.label} sheets ({effectiveLabelFormat.cols} across,{" "}
            {effectiveLabelFormat.rows} down). This size's grid hasn't been checked against a real printed sheet
            yet — worth running one test page before buying a full box.{" "}
            "Print Label Sheet" opens your device's share sheet so you can print or save it. The first time you use a
            new box of labels, try "Print Alignment Test" first — print it on plain paper and hold it up to a light
            against a real label sheet to confirm the outlines line up before printing on the labels themselves.
          </p>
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
                    style={{ ...deptPrintBtnStyle, ...(deptSelectedIds.length === 0 ? S.btnDisabled : {}) }}
                    disabled={deptSelectedIds.length === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      printItemGroups(deptSelectedIds);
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
                            style={printGroupBtnStyle}
                            onClick={(e) => {
                              e.stopPropagation();
                              printItemGroups([item.id]);
                            }}
                          >
                            Print All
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
                              <button className="no-print" style={printOneBtnStyle} onClick={() => printOneCode(entry.key)}>
                                Print This Code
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
  fontWeight: 500,
  color: "#1a1a1a",
  textAlign: "center",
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
const brandStickerPreviewRingsSquareStyle = { ...brandStickerPreviewRingsStyle, borderRadius: 12 };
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
const brandStickerPreviewFinalSquareStyle = { ...brandStickerPreviewFinalStyle, borderRadius: 12 };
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

// On-screen mock dispatcher for the printable badge designs — mirrors
// pdfBrandStickerOps's style switch, but in plain CSS.
function BrandStickerPreview({ shape, style }) {
  if (style === "final") {
    const containerStyle =
      shape === "circle" ? brandStickerPreviewFinalCircleStyle : brandStickerPreviewFinalSquareStyle;
    return (
      <div style={containerStyle}>
        <div style={brandStickerFinalInnerStyle} />
        <div style={brandStickerFinalTaglineWrapStyle}>
          <div style={brandStickerTaglineTextStyle}>Please Return To</div>
        </div>
        <div style={brandStickerStripWrapStyle}>
          <div style={brandStickerStripBarTopStyle} />
          <div style={brandStickerStripBarBottomStyle} />
          <div style={brandStickerStripWordmarkStyle}>CEPC-LUBBOCK</div>
        </div>
        <div style={brandStickerFinalCaptionWrapStyle}>
          <div style={brandStickerBottomCaptionStyle}>Convention Equipment</div>
        </div>
      </div>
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
    const containerStyle =
      shape === "circle" ? brandStickerPreviewRingsCircleStyle : brandStickerPreviewRingsSquareStyle;
    return (
      <div style={containerStyle}>
        <div style={brandStickerRingsInnerRingStyle} />
        <div style={brandStickerRingsTaglineWrapStyle}>
          <div style={brandStickerTaglineTextStyle}>Please Return To</div>
        </div>
        <div style={brandStickerStripWrapStyle}>
          <div style={brandStickerStripBarTopStyle} />
          <div style={brandStickerStripBarBottomStyle} />
          <div style={brandStickerStripWordmarkStyle}>CEPC-LUBBOCK</div>
        </div>
        <div style={brandStickerRingsCaptionWrapStyle}>
          <div style={brandStickerBottomCaptionStyle}>Convention Equipment</div>
        </div>
      </div>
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

