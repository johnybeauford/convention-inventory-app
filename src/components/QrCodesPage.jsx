import React, { useEffect, useState } from "react";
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
// Same wording/reading order as the final sticker artwork ("please
// return to CEPC-LUBBOCK"), used by the Rings style instead of the
// plain "CONVENTION EQUIPMENT" caption the other (now unused) outline
// styles have.
const BRAND_RETURN_TAGLINE = "PLEASE RETURN TO";

// The finished sticker artwork the user designed and approved
// (square + circle versions), embedded directly as JPEGs rather than
// drawn with vector PDF ops like the other styles below. Downscaled
// to 900px on the long edge and re-compressed (quality 85) from the
// original exported PNGs before being inlined here as base64 — more
// than enough resolution for the largest format this prints on
// (900px over the 4in-wide rect4x5 cell is 225dpi) while keeping
// this source file's size reasonable.
const BRAND_FINAL_STICKER_SQUARE_B64 = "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vnbxJ/yNF7/19N/6FX0TZf8AHrF/uL/Ku7h/+LW9f8zHN/gp/wBdieiiivpjwwooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAENeU/Hj/AF+l/wC4/wDMV6sa8p+O+PO0z/cf+Yryc7/3Ofy/M9DK/wDeY/P8g+F//Itv/wBfDfyWik+F/wDyLb/9fLfyWivCw0f3UfQ9Ouv3kjhvEf8AyNF9/wBfTf8AoVfRVl/x6Q/7i/yr518Sf8jRej/p6b/0Kvoqy/49YR/sL/Kuzh/+LW9f8zDN/gp/12J6KKK+nPDCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKSgUALRSUtABRRRQAUUUUAFFFFABRRRQAhryn48f6/S/9x/5ivVjXlXx4/wCPjS/9yT+Yryc7/wBzn8vzPQyv/eo/P8hPhf8A8i2//Xw38loo+F//ACLb/wDXw38lorwMP/Cj6HpV/wCJI4bxJ/yNN7/19N/6FX0TZf8AHtF/uL/KvnXxH/yNF9/19N/6FX0VZf8AHpD/ALi/yrv4f/i1vX/Mxzf4Kf8AXYnooor6Y8MKKKKACiiigAooooAKKKKAEYqqlmIAAySe1Vf7S048i/tf+/y/40ur86VeA/8APB//AEE18yMTuPJ614+aZo8C4pRvc9HAYBYpSblax9Nf2lp3/P8A2v8A3+X/ABo/tLTv+f8Atf8Av8v+NfM2G/2v1ow/o3615X+s0/8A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RQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAIa8q+O/+v0r/AHZP5ivVTXlXx3/1+lf7sn8xXk53/uU/l+Z6GV/71H5/kM+GY/4p1v8Ar4b+S0Unwz/5F1v+vhv5LRXg4e/so+h6Vf8AiSOH8Sf8jRf/APXy3/oVfRdh/wAeUP8AuL/KvnTxJ/yNF/8A9fLf+hV9F2H/AB5Q/wC4v8q7eHv4lb5fqY5x8FP+uxMOlLSdqK+nPDFooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAENeVfHf/X6V/uyfzFeqmvKvjv8A6/Sv92T+Yryc7/3Kfy/M9DK/96j8/wAhnwz/AORdb/r4b+S0Unwz/wCRdb/r4b+S0V4OHT9lH0PTr/xJHD+JP+Rov/8Ar5b/ANCr6LsP+PKH/cX+VfOniT/kaL//AK+W/wDQq+i7D/jyh/3F/lXbw9/ErfL9TDOPgp/12Jh0paQdKK+nPDFooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAENeVfHf/X6V/uyfzFeqmvKvjv8A6/Sv92T+Yryc7/3Kfy/M9DK/96j8/wAhnwz/AORdb/r4b+S0UfDMf8U63/Xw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";
const BRAND_FINAL_STICKER_SQUARE_DIMS = { width: 900, height: 899 };
const BRAND_FINAL_STICKER_CIRCLE_B64 = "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";
const BRAND_FINAL_STICKER_CIRCLE_DIMS = { width: 900, height: 900 };

const BRAND_STICKER_STYLES = [
  { id: "final", label: "Final", hint: "The approved sticker artwork, embedded exactly as designed." },
  { id: "outlineRings", label: "Rings", hint: "Double ring, \"please return to\" + wordmark — low ink." },
];
const BRAND_STICKER_STYLE_LABELS = Object.fromEntries(BRAND_STICKER_STYLES.map((s) => [s.id, s.label]));

// Label-sheet formats, all 8.5x11 (Letter), all die-cut with no
// gap between cells (consistent with how these standard templates are
// usually laid out). "square2" is the one QR codes print on — a QR
// code is itself a square, so it's the only shape guaranteed not to
// get its corners clipped by a round die-cut. "round2" shares the
// exact same 4x5 grid as "square2" (same per-sheet count and overall
// sheet size strongly suggests the same manufacturer master grid,
// just a different die shape over it). "round15" (30-per-sheet, 1.5in
// circles) uses its own grid, sized from the vendor's stated label
// size/count/sheet-size with even margins and no inter-cell gap, the
// same reasoning already used for the other two — this one hasn't
// been checked against an actual printed sheet, so it's worth running
// one test page before committing to a full box of that stock.
const LABEL_FORMATS = {
  // Measured off the actual Arlig 2"x2" die-cut template (the stock
  // this ships on): columns touch edge-to-edge (no horizontal gap),
  // but rows do not — there's a 1/8" (9pt) gap between them, and the
  // cells are rounded-corner squares, not sharp corners. Getting this
  // gap right matters: without it, row 2+ drift further out of
  // alignment with the real die-cut lines the further down the sheet
  // they are. cornerRadius matches the label's own rounded corner, for
  // drawing an accurate alignment-test outline.
  square2: {
    id: "square2",
    label: 'Square 2" (20/sheet)',
    shape: "square",
    allowQr: true,
    cols: 4,
    rows: 5,
    cellW: 144,
    cellH: 144,
    gapY: 9,
    cornerRadius: 8.4375,
  },
  // Avery 22806 ("Print-to-the-Edge Square Labels"): also 2"x2", but
  // only 12 per sheet (3 across x 4 down) instead of 20, on the same
  // Letter sheet — a different, less dense template than the Arlig
  // stock above. Avery's own site doesn't publish exact margin/pitch
  // numbers for it, so this starts from a plain centered grid (same
  // approach as round15 below) and needs a "Print Alignment Test" page
  // checked against a real sheet before trusting it for a full batch —
  // if it's off, nudge marginX/marginY here by however many points it's
  // off by.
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
  round2: {
    id: "round2",
    label: 'Round 2" (20/sheet)',
    shape: "circle",
    allowQr: false,
    cols: 4,
    rows: 5,
    cellW: 144,
    cellH: 144,
  },
  round15: {
    id: "round15",
    label: 'Round 1.5" (30/sheet)',
    shape: "circle",
    allowQr: false,
    cols: 5,
    rows: 6,
    cellW: 108,
    cellH: 108,
  },
  // A big rectangular label (not square), e.g. for a department sign
  // rather than a per-item code — text stickers only, same as the
  // round formats, not because a rectangle would clip a QR code but
  // because QR codes are meant to stay on the square 2x2 stock only.
  rect4x5: {
    id: "rect4x5",
    label: '4"x5" (4/sheet)',
    shape: "square",
    allowQr: false,
    cols: 2,
    rows: 2,
    cellW: 288, // 4in
    cellH: 360, // 5in
  },
};
// Derive each format's margins from its grid so the cells are always
// centered on the sheet, rather than hand-maintaining margins that
// could drift out of sync with cols/rows/cellW/cellH above. gapX/gapY
// (an explicit gap between columns/rows, on top of the cell size
// itself) default to 0 — plain touching cells — for any format that
// doesn't set them; only square2's real template needs a gap today.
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

// The approved, final sticker artwork — embeds the designed raster
// image directly instead of drawing vector shapes, unlike every
// other style below. The circle image is itself a square bounding
// box with the badge inscribed touching all four edges, so drawing
// it at exactly the cell's own size lines the badge up with a round
// die cut with no gap. The square image is a flush 1:1 design, so on
// a non-square cell (rect4x5) it's contain-fit (scaled to the
// limiting dimension, centered) rather than stretched — that keeps
// it undistorted at the cost of a plain white margin on the two
// sides that don't fill.
function pdfBrandStickerOpsFinal(box, fmt, dieShape) {
  // Both images are themselves square (1:1) assets, so either one is
  // sized off the cell's limiting dimension and centered — not
  // fmt.cellW/cellH directly, which would stretch into an oval/
  // rectangle on a non-square cell like rect4x5 when an entry there
  // chooses the circle shape.
  const side = Math.min(fmt.cellW, fmt.cellH);
  const name = dieShape === "circle" ? "ImFinalCircle" : "ImFinalSquare";
  return [{ type: "image", name, x: box.cx - side / 2, y: box.cy - side / 2, w: side, h: side }];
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

// Low-ink design 1b: two concentric rings (a thin outer line and a
// bolder inner one, with a visible gap between) instead of one — the
// layered rings read as more "designed" / dimensional than a single
// flat outline, while still only inking two thin strokes.
function pdfBrandStickerOpsOutlineRings(box, fmt, dieShape) {
  const ops = [];
  const cellW = fmt.cellW;
  const cellH = fmt.cellH;
  const minDim = Math.min(cellW, cellH);
  const outerPad = Math.max(3, Math.round(minDim * 0.035));
  const outerWidth = Math.max(0.8, minDim * 0.008);
  // A much wider gap than the original hairline pairing — wide enough
  // to set the "Please Return To" caption riding in the band between
  // the two rings, instead of tucking it inside the inner ring.
  const gap = Math.max(8, minDim * 0.1);
  const innerPad = outerPad + gap;
  const innerWidth = Math.max(1.4, minDim * 0.02);

  if (dieShape === "circle") {
    const outerRadius = minDim / 2 - outerPad;
    const innerRadius = minDim / 2 - innerPad;
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, outerRadius, PDF_BRAND_COLOR_RGB, outerWidth));
    ops.push(pdfCircleStrokeOps(box.cx, box.cy, innerRadius, PDF_BRAND_COLOR_RGB, innerWidth));

    // "Please Return To" curves along the midline of the gap, walking
    // the same circular path as the rings themselves rather than
    // sitting as flat text — sized to fit both the arc budget (a
    // little under the top half of the ring) and the physical gap
    // between the two strokes, whichever is tighter.
    const midRadius = (outerRadius + innerRadius) / 2;
    const gapThickness = outerRadius - outerWidth / 2 - (innerRadius + innerWidth / 2);
    const arcFitSize = labelPdfFitCurvedFontSize(BRAND_RETURN_TAGLINE, midRadius, 160, false, BRAND_TAGLINE_LS);
    const taglineSize = Math.max(4, Math.min(arcFitSize, gapThickness * 0.82));
    ops.push({
      type: "curvedtext",
      cx: box.cx,
      cy: box.cy,
      radius: midRadius,
      text: BRAND_RETURN_TAGLINE,
      font: "F1",
      size: taglineSize,
      letterSpacing: taglineSize * BRAND_TAGLINE_LS,
      blue: true,
      side: "top",
    });
  } else {
    ops.push({
      type: "strokerect",
      x: box.x0 + outerPad,
      y: box.y0 + outerPad,
      w: cellW - outerPad * 2,
      h: cellH - outerPad * 2,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: outerWidth,
    });
    ops.push({
      type: "strokerect",
      x: box.x0 + innerPad,
      y: box.y0 + innerPad,
      w: cellW - innerPad * 2,
      h: cellH - innerPad * 2,
      color: PDF_BRAND_COLOR_RGB,
      lineWidth: innerWidth,
    });

    // No circular path to follow on a square/rect format — instead
    // the caption sits flat, centered in the same gap band between
    // the two rings along the top edge.
    const gapMidY = box.y0 + cellH - outerPad - gap / 2;
    const taglineSize = Math.max(4, Math.min(gap * 0.6, cellW * 0.05));
    ops.push({
      type: "text",
      x: box.cx,
      y: gapMidY - taglineSize * 0.32,
      text: BRAND_RETURN_TAGLINE,
      font: "F1",
      size: taglineSize,
      blue: true,
      center: true,
      letterSpacing: taglineSize * BRAND_TAGLINE_LS,
    });
  }

  // Wordmark stays centered in the middle of the sticker on its own,
  // sized off the usable space inside the inner ring.
  const insetPad = innerPad + innerWidth;
  const metrics = brandOutlineTextMetrics(box, fmt, dieShape, insetPad);
  ops.push({
    type: "text",
    x: box.cx,
    y: box.cy - metrics.wordmarkSize * 0.35,
    text: BRAND_WORDMARK_TEXT,
    font: "F2",
    size: metrics.wordmarkSize,
    blue: true,
    center: true,
    letterSpacing: metrics.wordmarkSize * BRAND_WORDMARK_LS,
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
      // QR codes only ever lay out on the square2 format (enforced
      // before this is called), where the cell is always 144x144pt.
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
      const textWidth =
        labelPdfTextWidth(op.text, op.size, op.font === "F2") + (op.letterSpacing || 0) * String(op.text).length;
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
  // Curved text (the retro badge's arced caption): one Tj per
  // character, each with its own rotated Tm, walking around a circle
  // of `op.radius` centered on (op.cx, op.cy). Letter width uses the
  // same monospace-ish per-character approximation as regular text
  // (labelPdfTextWidth), so the angular step per character is
  // constant — simple, and accurate enough at caption sizes.
  for (const op of ops) {
    if (op.type !== "curvedtext") continue;
    const bold = op.font === "F2";
    const charW = op.size * (bold ? 0.66 : 0.56);
    const step = charW + (op.letterSpacing || 0);
    const chars = String(op.text).split("");
    const totalArc = step * chars.length;
    const totalAngleDeg = (totalArc / op.radius) * (180 / Math.PI);
    const stepDeg = (step / op.radius) * (180 / Math.PI);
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

    for (const ch of chars) {
      const rad = (angle * Math.PI) / 180;
      const x = op.cx + op.radius * Math.cos(rad);
      const y = op.cy + op.radius * Math.sin(rad);
      // Top (and full-ring) text's "up" faces outward (away from
      // center); bottom text's "up" faces inward (toward center) —
      // otherwise bottom text reads upside-down, same convention as
      // a coin or seal.
      const rotDeg = op.side === "bottom" ? angle + 90 : angle - 90;
      const rotRad = (rotDeg * Math.PI) / 180;
      const cosR = Math.cos(rotRad);
      const sinR = Math.sin(rotRad);
      body += `${cosR.toFixed(5)} ${sinR.toFixed(5)} ${(-sinR).toFixed(5)} ${cosR.toFixed(5)} ${x.toFixed(2)} ${y.toFixed(2)} Tm\n`;
      body += `(${labelPdfText(ch)}) Tj\n`;
      angle += op.side === "bottom" ? stepDeg : -stepDeg;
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
  const fmt = LABEL_FORMATS[formatId] || LABEL_FORMATS.square2;
  const qrPayloads = Array.from(new Set(entries.filter((e) => e.type === "qr").map((e) => e.payload)));
  const rendered = await Promise.all(qrPayloads.map((p) => renderQrJpegBinary(p)));
  const qrImageDefs = qrPayloads.map((payload, i) => ({ kind: "qr", payload, resourceName: `Im${i}`, ...rendered[i] }));

  // The "final" brand-sticker style embeds one (or both) of the two
  // approved sticker images — only pulled in when something on this
  // sheet actually uses that style, and only the square/circle
  // version(s) that style's die shapes actually need, so sheets using
  // the vector styles don't carry the extra image bytes at all.
  const finalBrandEntries = entries.filter((e) => e.type === "brand" && e.style === "final");
  const needsFinalSquare = finalBrandEntries.some((e) => brandDieShape(fmt, e.shape) !== "circle");
  const needsFinalCircle = finalBrandEntries.some((e) => brandDieShape(fmt, e.shape) === "circle");
  const staticImageDefs = [];
  if (needsFinalSquare) {
    staticImageDefs.push({
      kind: "static",
      resourceName: "ImFinalSquare",
      binary: atob(BRAND_FINAL_STICKER_SQUARE_B64),
      width: BRAND_FINAL_STICKER_SQUARE_DIMS.width,
      height: BRAND_FINAL_STICKER_SQUARE_DIMS.height,
    });
  }
  if (needsFinalCircle) {
    staticImageDefs.push({
      kind: "static",
      resourceName: "ImFinalCircle",
      binary: atob(BRAND_FINAL_STICKER_CIRCLE_B64),
      width: BRAND_FINAL_STICKER_CIRCLE_DIMS.width,
      height: BRAND_FINAL_STICKER_CIRCLE_DIMS.height,
    });
  }

  const images = [...qrImageDefs, ...staticImageDefs].map((im, i) => ({ ...im, objNum: 5 + i }));
  const qrImageRefs = new Map(images.filter((im) => im.kind === "qr").map((im) => [im.payload, im]));

  const pages = pdfLayoutLabelSheetPages(entries, skipSlots, fmt);
  const firstPageObjNum = 5 + images.length;
  const pageObjNums = pages.map((_, i) => firstPageObjNum + i * 2);
  const contentObjNums = pages.map((_, i) => firstPageObjNum + i * 2 + 1);

  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`,
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`,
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
      `${pageObjNums[i]} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LABEL_PAGE_W} ${LABEL_PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject ${xObjResourceDict} >> /Contents ${contentObjNums[i]} 0 R >>\nendobj\n`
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
  const fmt = LABEL_FORMATS[formatId] || LABEL_FORMATS.square2;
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
  const [paperSize, setPaperSize] = useState("letter"); // "letter" | "tabloid" (11x17) — applies to any print from this page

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

  const [customText, setCustomText] = useState("");
  const [customLabel, setCustomLabel] = useState("");
  const [generated, setGenerated] = useState(null); // { text, label } | null

  // Branding sticker design — fixed (see pdfBrandStickerOps), just a
  // shape choice and a quantity to add to the Label Sheet queue.
  const [brandStickerShape, setBrandStickerShape] = useState("circle"); // circle | square
  const [brandStickerCount, setBrandStickerCount] = useState("1");
  const [brandStickerStyle, setBrandStickerStyle] = useState("final"); // final | solid | outline | stripe | mark

  function handleGenerate(e) {
    e.preventDefault();
    if (!customText.trim()) return;
    setGenerated({ text: customText.trim(), label: customLabel.trim() || customText.trim() });
  }

  function handleClearGenerated() {
    setGenerated(null);
    setCustomText("");
    setCustomLabel("");
  }

  // ---- "Print on Label Sheets" queue --------------------------------
  // A separate, additive flow: items here get added from various spots
  // around the page (a single code, a whole item's codes, the selected
  // items, the custom QR generator, or the branding sticker design),
  // then printed together as one PDF laid out for whichever label
  // stock is chosen below. The existing "Print All/Selected/This
  // Code" buttons are untouched — those still print loose codes on
  // plain paper.
  const [labelQueue, setLabelQueue] = useState([]); // [{ qkey, type: 'qr'|'brand', payload?, label?, shape? }]
  // Which squares on the first sheet are already used (picked from the
  // visual grid below) and so should be left blank — everything else
  // on that first sheet, then every sheet after it, fills densely in
  // order. Keyed by slot number (0-based, reading order).
  const [usedSlots, setUsedSlots] = useState(() => new Set());
  const [buildingLabelSheet, setBuildingLabelSheet] = useState(false);
  const [buildingAlignmentTest, setBuildingAlignmentTest] = useState(false);
  const [labelFormat, setLabelFormat] = useState("square2"); // square2 | avery22806 | round2 | round15 | rect4x5

  // QR codes only ever print on 2x2 square stock (a QR is itself
  // square, so that's the one shape a round die-cut can't clip the
  // corners off of) — so the moment any QR entry is queued, a round or
  // oversized format is off the table for this batch, however the
  // toggle is set. Falls back to square2 only when the currently
  // picked format isn't one of the QR-capable ones (today, square2 and
  // avery22806 both qualify) — picking Avery 22806 and then queuing a
  // QR code should keep Avery 22806, not silently switch stock.
  const hasQrQueued = labelQueue.some((e) => e.type === "qr");
  const effectiveLabelFormatId = hasQrQueued && !LABEL_FORMATS[labelFormat]?.allowQr ? "square2" : labelFormat;
  const effectiveLabelFormat = LABEL_FORMATS[effectiveLabelFormatId];

  // The grid of used/open squares is specific to one sheet's slot
  // count and shape — switching stock (or losing QR-capable stock when
  // a QR gets queued) makes any previous picks meaningless, so clear
  // them rather than risk stale slot numbers landing on the wrong
  // squares of a differently-shaped sheet.
  useEffect(() => {
    setUsedSlots(new Set());
  }, [effectiveLabelFormatId]);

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

  function addGeneratedToLabelQueue() {
    if (!generated) return;
    addToLabelQueue([{ type: "qr", payload: generated.text, label: generated.label }]);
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
        <h2 style={S.cardTitle}>Custom QR Code Generator</h2>
        <p style={S.tinyMuted}>
          Create a QR code for any text or link — a sign-up form, WiFi password, a webpage, anything.
        </p>
        <form onSubmit={handleGenerate}>
          <label style={S.fieldLabel}>
            Text or URL
            <input
              style={S.fieldInput}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              placeholder="https://example.com or any text"
            />
          </label>
          <label style={S.fieldLabel}>
            Label (optional)
            <input
              style={S.fieldInput}
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              placeholder="What to print under the code"
            />
          </label>
          <button style={S.primaryBtn} type="submit" disabled={!customText.trim()}>
            Generate QR Code
          </button>
        </form>
      </div>

      {generated && (
        <div style={S.card}>
          <div className="qr-print-card" data-key="generated" style={qrCardStyle}>
            <div className="qr-brand-header" style={brandHeaderStyle}>CEPC-Lubbock</div>
            <QRBox payload={generated.text} color={BRAND_BLUE} />
            <div className="qr-code-label" style={qrLabelStyle}>{generated.label}</div>
          </div>
          <div className="no-print" style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <button style={S.addItemBtn} onClick={() => printOneCode("generated")}>
              Print This Code
            </button>
            <button style={addToLabelBtnStyle} onClick={addGeneratedToLabelQueue}>
              + Add to Label Sheet
            </button>
            <button style={S.secondaryBtn} onClick={handleClearGenerated}>
              Clear
            </button>
          </div>
        </div>
      )}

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

      <div className="no-print" style={paperSizeRowStyle}>
        <span style={{ fontSize: 11, color: "#888", fontWeight: 700 }}>Paper Size:</span>
        <button
          type="button"
          style={{ ...S.catTab, ...(paperSize === "letter" ? S.catTabActive : {}) }}
          onClick={() => setPaperSize("letter")}
        >
          Letter
        </button>
        <button
          type="button"
          style={{ ...S.catTab, ...(paperSize === "tabloid" ? S.catTabActive : {}) }}
          onClick={() => setPaperSize("tabloid")}
        >
          11×17 (Tabloid)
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

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            <span style={{ fontSize: 11, color: "#2471a3", fontWeight: 700 }}>Label Stock:</span>
            {Object.values(LABEL_FORMATS).map((fmt) => {
              const disabled = hasQrQueued && !fmt.allowQr;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  disabled={disabled}
                  style={{
                    ...S.catTab,
                    ...(effectiveLabelFormatId === fmt.id ? S.catTabActive : {}),
                    ...(disabled ? { opacity: 0.45, cursor: "not-allowed" } : {}),
                  }}
                  onClick={() => !disabled && setLabelFormat(fmt.id)}
                >
                  {fmt.label}
                </button>
              );
            })}
          </div>
          {hasQrQueued && (
            <p style={{ fontSize: 11, color: "#6a8bab", marginTop: 6, marginBottom: 0 }}>
              This batch includes QR codes, so it prints on 2" square sheets — QR codes are square, so that's the
              only shape a round label can't clip the corners off of. Remove the QR codes to use round label stock.
            </p>
          )}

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
            {effectiveLabelFormat.rows} down) — like Premium Label Supply's adhesive sticker stock.
            {effectiveLabelFormatId === "round15" || effectiveLabelFormatId === "avery22806"
              ? " This size's grid hasn't been checked against a real printed sheet yet — worth running one test page before buying a full box."
              : ""}{" "}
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
          size: ${paperSize === "tabloid" ? "11in 17in" : "letter"};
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

const paperSizeRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  marginBottom: 12,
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

// Rings: a thin outer line plus a bolder inner ring with a gap between.
const brandStickerPreviewRingsStyle = {
  position: "relative",
  width: 150,
  aspectRatio: "1",
  background: "#fff",
  boxShadow: "0 1px 6px rgba(0,0,0,0.12)",
  border: `1.5px solid ${BRAND_BLUE}`,
  flexShrink: 0,
};
const brandStickerPreviewRingsCircleStyle = { ...brandStickerPreviewRingsStyle, borderRadius: "50%" };
const brandStickerPreviewRingsSquareStyle = { ...brandStickerPreviewRingsStyle, borderRadius: 12 };
// A much wider gap than the original (12px) so "Please Return To"
// has real room to sit between the two rings rather than tucked
// inside the inner one.
const brandStickerRingsInnerStyle = {
  position: "absolute",
  inset: 28,
  border: `3px solid ${BRAND_BLUE}`,
  borderRadius: "inherit",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};
// "Please Return To" rides in the gap band between the outer edge
// and the inner ring — on the real PDF this curves along the same
// circular path as the rings; the on-screen mock approximates it as
// centered flat text in that same band (slight letter-spacing bump
// stands in for the curve).
const brandStickerRingsTaglineWrapStyle = {
  position: "absolute",
  top: 12,
  left: 6,
  right: 6,
  textAlign: "center",
};
const brandStickerRingsTaglineStyle = { ...brandStickerOutlineTaglineStyle, letterSpacing: 1.6 };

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
    // Unlike every other preview below, this one is the real artwork
    // (the same base64 JPEG embedded in the PDF), not a CSS mock —
    // so what's shown here is pixel-for-pixel what prints.
    const b64 = shape === "circle" ? BRAND_FINAL_STICKER_CIRCLE_B64 : BRAND_FINAL_STICKER_SQUARE_B64;
    const containerStyle = shape === "circle" ? brandStickerPreviewCircleStyle : brandStickerPreviewSquareStyle;
    return (
      <div style={{ ...containerStyle, background: "#fff", padding: 0, overflow: "hidden" }}>
        <img
          src={`data:image/jpeg;base64,${b64}`}
          alt="Final sticker artwork"
          style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
        />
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
        <div style={brandStickerRingsTaglineWrapStyle}>
          <div style={brandStickerRingsTaglineStyle}>Please Return To</div>
        </div>
        <div style={brandStickerRingsInnerStyle}>
          <div style={brandStickerOutlineWordmarkStyle}>CEPC-LUBBOCK</div>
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

