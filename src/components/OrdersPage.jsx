import React, { useMemo, useState } from "react";
import { S } from "../styles";
import { EditOrderModal } from "./EditOrderModal";
import { Lightbox } from "./Lightbox";
import { getItemImages } from "../imageUtils";

// currentVolunteerName is who's actually logged in right now — used to
// make sure only a designated Reviewer can click "Mark as Reviewed"
// for themselves, not just anyone with Orders access. Up to 4
// reviewers can be configured; any 2 of them reviewing an order is
// enough to advance it — see REQUIRED_REVIEWS below. Cancelling an
// order (submitted or still in-progress) uses the same reviewer check:
// any one designated Reviewer, or a full admin (volunteer-management
// access), can do it.
const REQUIRED_REVIEWS = 1;

// Groups an order's line items by category (same grouping used for
// check-in and the item-picking screens), sorted by category name, so
// staff can see at a glance what's been requested from each
// department — Stage, Audio, etc. — instead of one flat list.
function groupByCategory(lineItems) {
  const byCategory = new Map();
  for (const li of lineItems) {
    const cat = li.category || "Uncategorized";
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(li);
  }
  return Array.from(byCategory.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([category, catItems]) => ({ category, items: catItems }));
}

const missingActionBtnStyle = {
  background: "#fff",
  border: "1px solid #ccc",
  borderRadius: 6,
  fontSize: 12,
  fontWeight: 700,
  padding: "6px 10px",
  cursor: "pointer",
};

export function OrdersPage({
  orders,
  drafts,
  items,
  onMarkReady,
  onAssignFillers,
  onResendFillerNotice,
  onResendReadyEmail,
  onResendSubmittedEmail,
  onCancelOrder,
  onArchiveOrder,
  onMoveBackToPicking,
  onCancelDraft,
  onUpdateDraftItems,
  onUpdateOrderItems,
  volunteers,
  reviewerIds,
  currentVolunteerName,
  isCurrentVolunteerAdmin,
  onUpdateOrder,
  onResolveMissingItem,
}) {
  const [search, setSearch] = useState("");
  const [editingOrder, setEditingOrder] = useState(null);
  const [editingDraft, setEditingDraft] = useState(null);

  const reviewerVolunteers = (reviewerIds || []).map((id) => volunteers.find((v) => v.id === id)).filter(Boolean);
  const reviewerNames = reviewerVolunteers.map((v) => v.name);
  const volunteerNames = volunteers.map((v) => v.name);
  const isReviewer = reviewerNames.includes(currentVolunteerName);
  const canCancel = isReviewer || Boolean(isCurrentVolunteerAdmin);

  // For each order, look up the *current* out-count for every item it listed
  // (matched by name). An order stays here while it's still active (anything
  // still checked out); once fully checked back in it disappears from this
  // page entirely and shows up in Admin > History instead.
  const allOrders = useMemo(() => {
    return orders.map((order) => {
      const lineItems = (order.items || []).map((li) => {
        const liveItem = items.find((i) => i.name === li.name);
        const stillOut = liveItem ? Math.min(li.qty, liveItem.out || 0) : 0;
        const thumbnail = liveItem ? getItemImages(liveItem)[0] || null : null;
        return {
          ...li,
          stillOut,
          exists: Boolean(liveItem),
          category: liveItem ? liveItem.category : "Uncategorized",
          thumbnail,
        };
      });
      const isActive =
        order.status !== "cancelled" && order.status !== "archived" && lineItems.some((li) => li.stillOut > 0);
      const status = order.status || "submitted";
      const reviewedBy = Array.isArray(order.reviewedBy) ? order.reviewedBy : [];
      const assignedFillers = Array.isArray(order.assignedFillers) ? order.assignedFillers : [];
      return { ...order, lineItems, isActive, status, reviewedBy, assignedFillers };
    });
  }, [orders, items]);

  const activeOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allOrders.filter((o) => {
      if (!o.isActive) return false;
      if (!q) return true;
      return (
        (o.requesterName || "").toLowerCase().includes(q) ||
        (o.lineItems || []).some((li) => li.name.toLowerCase().includes(q))
      );
    });
  }, [allOrders, search]);

  const needsReviewCount = activeOrders.filter((o) => o.status === "submitted").length;

  return (
    <div>
      {needsReviewCount > 0 && (
        <div style={needsReviewBannerStyle}>
          {needsReviewCount === 1
            ? "1 request needs review"
            : `${needsReviewCount} requests need review`}
          {reviewerNames.length > 0
            ? ` — ${reviewerNames.join(" / ")}, take a look below.`
            : " — set at least 2 reviewers under the Volunteers tab."}
        </div>
      )}

      <div style={S.card}>
        <h2 style={S.cardTitle}>Orders</h2>
        <div style={S.tinyMuted}>
          Every request moves through review, assignment, and fulfillment here. Once everything's checked
          back in, it moves to the History tab automatically.
        </div>
      </div>

      <div style={S.toolbar}>
        <div style={S.searchWrap}>
          <input
            style={S.searchInput}
            placeholder="Search by requester or item name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <h3 style={{ ...S.cardTitle, marginTop: 18 }}>Active ({activeOrders.length})</h3>
      {activeOrders.length === 0 && (
        <div style={S.card}>
          <div style={S.tinyMuted}>Nothing currently active.</div>
        </div>
      )}
      {activeOrders.map((order) => (
        <OrderCard
          key={order.id}
          order={order}
          volunteerNames={volunteerNames}
          reviewerNames={reviewerNames}
          currentVolunteerName={currentVolunteerName}
          canCancel={canCancel}
          isCurrentVolunteerAdmin={isCurrentVolunteerAdmin}
          onMarkReady={onMarkReady}
          onAssignFillers={onAssignFillers}
          onResendFillerNotice={onResendFillerNotice}
          onResendReadyEmail={onResendReadyEmail}
          onResendSubmittedEmail={onResendSubmittedEmail}
          onCancelOrder={onCancelOrder}
          onArchiveOrder={onArchiveOrder}
          onMoveBackToPicking={onMoveBackToPicking}
          onUpdateOrder={onUpdateOrder}
          onResolveMissingItem={onResolveMissingItem}
          onEditOrder={() => setEditingOrder(order)}
          volunteers={volunteers}
        />
      ))}

      {drafts && drafts.length > 0 && (
        <>
          <h3 style={{ ...S.cardTitle, marginTop: 18 }}>In-Progress, Not Yet Submitted ({drafts.length})</h3>
          <div style={{ ...S.tinyMuted, marginBottom: 10 }}>
            A requester saved these but hasn't submitted yet — nothing here has reserved any inventory. They
            can resume and finish on any device using "Already submitted an order?" with their phone number.
          </div>
          {drafts.map((draft) => (
            <DraftCard
              key={draft.id}
              draft={draft}
              canCancel={canCancel}
              onCancel={onCancelDraft}
              onEditDraft={setEditingDraft}
            />
          ))}
        </>
      )}

      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          items={items}
          onSave={(newItems, newDetails) => onUpdateOrderItems(editingOrder, newItems, newDetails)}
          onClose={() => setEditingOrder(null)}
        />
      )}

      {editingDraft && (
        <EditOrderModal
          order={editingDraft}
          items={items}
          title={`Edit Draft — ${editingDraft.requesterName || "Requester"}`}
          hint="Adjust quantities, remove items, or add ones the requester hasn't picked yet. Nothing here touches live inventory — a draft doesn't reserve any stock until it's actually submitted."
          onSave={(newItems, newDetails) => onUpdateDraftItems(editingDraft, newItems, newDetails)}
          onClose={() => setEditingDraft(null)}
        />
      )}

    </div>
  );
}

function OrderCard({ order, volunteerNames, volunteers, reviewerNames, currentVolunteerName, canCancel, isCurrentVolunteerAdmin, onMarkReady, onAssignFillers, onResendFillerNotice, onResendReadyEmail, onResendSubmittedEmail, onCancelOrder, onArchiveOrder, onMoveBackToPicking, onUpdateOrder, onResolveMissingItem, onEditOrder }) {
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [resendingReady, setResendingReady] = useState(false);
  const [resendReadyFlash, setResendReadyFlash] = useState(null); // { text, tone: "ok" | "error" } | null
  const [resendReadyOpen, setResendReadyOpen] = useState(false);
  const [includeRequesterReady, setIncludeRequesterReady] = useState(Boolean(order.requesterEmail));
  const [resendReadyExtraEmails, setResendReadyExtraEmails] = useState("");
  const [readyExtraEmails, setReadyExtraEmails] = useState(""); // for the initial "Mark Ready" send, not the resend above
  const [checklistLightbox, setChecklistLightbox] = useState(null); // { src, name } | null

  // Builds a real PDF of this order (see buildOrderPrintPdfBytes below)
  // and hands it straight to the device's native share sheet — rather
  // than opening our own page with a "Print" button on it and relying
  // on window.print() to fire. That approach went through two
  // iterations (a same-page print, then a new-tab print) and both
  // ran into some form of iOS silently refusing to trigger printing
  // from script — first in installed/home-screen mode, then again
  // from a tab opened via window.open. Going straight to the OS share
  // sheet with an actual PDF file sidesteps all of that: sharing a
  // real file is a native platform feature, not something a webpage's
  // JavaScript can get blocked from triggering, and "Print" is one of
  // the share sheet's own built-in options for a PDF.
  //
  // Where the Web Share API (with file support) isn't available —
  // most desktop browsers — this falls back to just opening the PDF
  // in a new tab instead. Browsers render PDFs with their own native
  // viewer there, which has its own Print/Share controls built in, so
  // printing still works without depending on any print call of ours.
  async function handlePrintOrder() {
    const pdfBytes = buildOrderPrintPdfBytes(order);
    const safeName = (order.requesterName || "Unnamed requester").replace(/[\\/:*?"<>|]/g, "");
    const fileName = `Order - ${safeName}.pdf`;

    if (typeof navigator.canShare === "function") {
      try {
        const file = new File([pdfBytes], fileName, { type: "application/pdf" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: fileName });
          return;
        }
      } catch (err) {
        // The person backing out of the share sheet lands here too (an
        // AbortError) — don't also pop open a new tab underneath it in
        // that case. Anything else (a real failure) falls through to
        // the new-tab fallback below instead of silently doing nothing.
        if (err && err.name === "AbortError") return;
      }
    }

    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, "_blank");
    if (!win) {
      window.alert(
        "Your browser blocked opening the printable order. Please allow pop-ups for this site and try again."
      );
    }
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  const [submittedResendOpen, setSubmittedResendOpen] = useState(false);
  const [includeRequester, setIncludeRequester] = useState(Boolean(order.requesterEmail));
  const [includeReturner, setIncludeReturner] = useState(Boolean(order.hasReturner && order.returnerEmail));
  const [extraEmails, setExtraEmails] = useState("");
  const [sendingSubmitted, setSendingSubmitted] = useState(false);
  const [submittedFlash, setSubmittedFlash] = useState(null); // { text, tone: "ok" | "error" } | null
  const [pickedFillers, setPickedFillers] = useState(order.assignedFillers || []);
  const [pointOfContactId, setPointOfContactId] = useState("");

  const reviewersConfigured = (reviewerNames || []).length > 0;
  const isReviewer = (reviewerNames || []).includes(currentVolunteerName);
  const reviewedBy = order.reviewedBy || [];
  const alreadyReviewedByMe = reviewedBy.includes(currentVolunteerName);
  const reviewsStillNeeded = Math.max(REQUIRED_REVIEWS - reviewedBy.length, 0);

  // Digital gathering checklist (see the "assigned" status block below)
  // — stored directly on the order as a simple name → checked map, so
  // it's shared live across everyone viewing this order and survives
  // a refresh or a different device, same as reviewedBy/assignedFillers.
  // Only the volunteer(s) this order was actually assigned to — or a
  // full admin — can check items off; anyone else with Orders access
  // can still see the checklist and its progress, just not toggle it.
  const pickingChecklist = order.pickingChecklist || {};
  const gatheredCount = order.lineItems.filter((li) => pickingChecklist[li.name]).length;
  const totalCount = order.lineItems.length;
  const canToggleGathered =
    (order.assignedFillers || []).includes(currentVolunteerName) || Boolean(isCurrentVolunteerAdmin);

  // "Can't Find" reports — saved on the order itself (missingItems,
  // keyed by item name) same as pickingChecklist, so they're shared
  // live across everyone viewing this order. A filler reports one with
  // a required reason; it then shows up for whoever reviewed this
  // order (or any admin) to resolve as either a substitution or a
  // "not available" notice — either way the requester gets an email
  // once it's resolved. Checking an item's box always means it was
  // found, so that clears any open "can't find" report for it.
  const missingItems = order.missingItems || {};
  const unresolvedMissing = order.lineItems.filter((li) => missingItems[li.name] && !missingItems[li.name].resolved);
  // An order with no line items at all (shouldn't normally happen, but
  // isn't something to get stuck on) counts as fully gathered so Mark
  // Ready isn't permanently blocked for it. An item that's been
  // resolved (substituted, or confirmed unavailable) no longer needs
  // its box checked to count as handled.
  const allGathered =
    totalCount === 0 ||
    order.lineItems.every((li) => pickingChecklist[li.name] || missingItems[li.name]?.resolved);

  function toggleGathered(name) {
    if (!canToggleGathered) return;
    const nextChecked = !pickingChecklist[name];
    const nextMissing = { ...missingItems };
    if (nextChecked) delete nextMissing[name];
    onUpdateOrder(order.id, {
      pickingChecklist: { ...pickingChecklist, [name]: nextChecked },
      missingItems: nextMissing,
    });
  }

  function reportMissing(name) {
    if (!canToggleGathered) return;
    const reason = window.prompt(`Why can't you find "${name}"? This note goes to whoever reviewed this order.`);
    if (reason === null) return; // cancelled
    onUpdateOrder(order.id, {
      pickingChecklist: { ...pickingChecklist, [name]: false },
      missingItems: {
        ...missingItems,
        [name]: {
          reason: reason.trim() || "No reason given",
          reportedBy: currentVolunteerName,
          reportedAtMs: Date.now(),
          resolved: false,
        },
      },
    });
  }

  const canResolveMissing = (reviewerNames || []).includes(currentVolunteerName) || Boolean(isCurrentVolunteerAdmin);

  // Either the filler who could toggle the checkbox, or a reviewer/admin
  // resolving it, can undo a mistaken "can't find" report.
  function undoMissing(name) {
    if (!canToggleGathered && !canResolveMissing) return;
    const nextMissing = { ...missingItems };
    delete nextMissing[name];
    onUpdateOrder(order.id, { missingItems: nextMissing });
  }

  const [resolvingName, setResolvingName] = useState(null);

  async function handleSubstitute(name) {
    const substituteName = window.prompt(`What are you substituting for "${name}"?`);
    if (substituteName === null || !substituteName.trim()) return;
    setResolvingName(name);
    try {
      await onResolveMissingItem(order, name, { type: "substitute", substituteName: substituteName.trim() }, currentVolunteerName);
    } finally {
      setResolvingName(null);
    }
  }

  async function handleUnavailable(name) {
    if (!window.confirm(`Let ${order.requesterName || "the requester"} know "${name}" isn't available? This will email them.`)) return;
    setResolvingName(name);
    try {
      await onResolveMissingItem(order, name, { type: "unavailable" }, currentVolunteerName);
    } finally {
      setResolvingName(null);
    }
  }

  const [movingBack, setMovingBack] = useState(false);
  async function handleMoveBack() {
    setMovingBack(true);
    try {
      await onMoveBackToPicking(order);
    } finally {
      setMovingBack(false);
    }
  }
  // Until it's been gathered and the requester told it's ready.
  const canMoveBack = ["submitted", "reviewed", "assigned"].includes(order.status);

  async function handleCancel() {
    setCancelling(true);
    try {
      await onCancelOrder(order);
    } finally {
      setCancelling(false);
    }
  }

  async function handleArchive() {
    setArchiving(true);
    try {
      await onArchiveOrder(order);
    } finally {
      setArchiving(false);
    }
  }

  function handleMarkReviewed() {
    const updated = alreadyReviewedByMe ? reviewedBy : [...reviewedBy, currentVolunteerName];
    const patch = { reviewedBy: updated };
    if (updated.length >= REQUIRED_REVIEWS) {
      patch.status = "reviewed";
    }
    onUpdateOrder(order.id, patch);
  }

  const [assigning, setAssigning] = useState(false);
  const [resendVolunteerId, setResendVolunteerId] = useState("");
  const [resending, setResending] = useState(false);

  function toggleFiller(name) {
    setPickedFillers((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }

  async function handleAssign() {
    if (pickedFillers.length === 0) return;
    setAssigning(true);
    try {
      await onAssignFillers(order, pickedFillers);
    } finally {
      setAssigning(false);
    }
  }

  async function handleResend() {
    if (!resendVolunteerId) return;
    const volunteer = volunteers.find((v) => v.id === resendVolunteerId);
    if (!volunteer) return;
    setResending(true);
    try {
      await onResendFillerNotice(order, volunteer);
      setResendVolunteerId("");
    } finally {
      setResending(false);
    }
  }

  // Shown wherever fillers have already been assigned — lets staff
  // pick any volunteer (already assigned or a swap-in) and resend the
  // exact same order details to them, for a swap or a missed email.
  function renderResendBlock() {
    return (
      <div style={{ marginTop: 10 }}>
        <label style={S.fieldLabel}>
          Resend to a volunteer (swap, or if they didn't receive it)
          <select style={S.fieldInput} value={resendVolunteerId} onChange={(e) => setResendVolunteerId(e.target.value)}>
            <option value="">Select a volunteer…</option>
            {volunteers.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <button style={S.secondaryBtn} disabled={!resendVolunteerId || resending} onClick={handleResend}>
          {resending ? "Sending…" : "Resend Order Details"}
        </button>
      </div>
    );
  }

  async function handleMarkReady() {
    setSending(true);
    try {
      const pointOfContact = volunteers.find((v) => v.id === pointOfContactId) || null;
      await onMarkReady(order, pointOfContact, { extraEmails: readyExtraEmails.trim() });
    } finally {
      setSending(false);
    }
  }

  // For when a requester says they never got the "ready for pickup"
  // email, staff just want to double check, or it needs to go to
  // someone else entirely (an alternate pickup person, say) — resends
  // the exact same notice, using the point of contact already on file
  // for this order, to the requester, the typed-in extra recipients,
  // or both.
  async function handleResendReady() {
    const trimmedExtra = resendReadyExtraEmails.trim();
    if (!includeRequesterReady && !trimmedExtra) return;
    setResendingReady(true);
    setResendReadyFlash(null);
    try {
      const result = await onResendReadyEmail(order, { includeRequester: includeRequesterReady, extraEmails: trimmedExtra });
      if (!result?.ok) {
        setResendReadyFlash({ text: "Couldn't send — try again.", tone: "error" });
      } else if (result.skipped === "no-email") {
        setResendReadyFlash({ text: "No recipients — nothing on file and no alternate email entered.", tone: "error" });
      } else {
        setResendReadyFlash({ text: "Sent!", tone: "ok" });
      }
    } finally {
      setResendingReady(false);
    }
  }

  // Resends the original "request submitted" confirmation — to the
  // requester, the returner, or both (whichever checkboxes are on),
  // plus anyone typed into the extra-recipients field.
  async function handleResendSubmitted() {
    const trimmedExtra = extraEmails.trim();
    if (!includeRequester && !includeReturner && !trimmedExtra) return;
    setSendingSubmitted(true);
    setSubmittedFlash(null);
    try {
      const result = await onResendSubmittedEmail(order, {
        includeRequester,
        includeReturner,
        extraEmails: trimmedExtra,
      });
      if (!result?.ok) {
        setSubmittedFlash({ text: "Couldn't send — try again.", tone: "error" });
      } else if (result.skipped === "no-email") {
        setSubmittedFlash({ text: "No recipients — nothing on file and no extra email entered.", tone: "error" });
      } else {
        setSubmittedFlash({ text: "Sent!", tone: "ok" });
      }
    } finally {
      setSendingSubmitted(false);
    }
  }

  return (
    <div style={S.card}>
      <div style={S.cardHeaderRow}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 15, color: "#1a1a2e" }}>
              {order.requesterName || "Unnamed requester"}
            </span>
            <StatusTag status={order.status} />
            {order.reactivatedFromLabel && <span style={reactivatedTagStyle}>Reactivated</span>}
          </div>
        </div>
        <div style={{ ...S.tinyMuted, textAlign: "right" }}>Submitted {order.createdAtLabel || "—"}</div>
      </div>

      <div style={orderDetailTextStyle}>
        {order.requesterPhone || "—"}
        {order.requesterEmail ? ` · ${order.requesterEmail}` : ""}
        <br />
        {order.circuit || "—"} · {order.eventType || "—"} · Event {order.eventDate || "—"} · Pickup{" "}
        {order.pickupDate || "—"} · Return {order.returnDate || "—"}
      </div>
      {order.reactivatedFromLabel && (
        <div style={{ ...S.tinyMuted, marginTop: 4 }}>
          Reactivated from an order originally submitted {order.reactivatedFromLabel}.
        </div>
      )}

      {order.hasReturner && (
        <div style={{ ...orderDetailTextStyle, marginTop: 6 }}>
          <strong>Returning:</strong> {order.returnerName || "—"}
          {order.returnerPhone ? ` · ${order.returnerPhone}` : ""}
          {order.returnerEmail ? ` · ${order.returnerEmail}` : ""}
          {order.returnerCircuit ? ` · ${order.returnerCircuit}` : ""}
        </div>
      )}

      <div style={{ ...S.summaryListWrap, marginTop: 10 }}>
        {groupByCategory(order.lineItems).map((group) => (
          <div key={group.category}>
            <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", color: "#888", margin: "8px 0 2px" }}>
              {group.category}
            </div>
            {group.items.map((li, idx) => (
              <div key={idx} style={S.summaryRow}>
                <span>
                  {li.name}
                  {!li.exists && <span style={{ color: "#c0392b", fontSize: 11 }}> (item no longer in catalog)</span>}
                </span>
                <span style={{ ...S.summaryQty, textAlign: "right" }}>
                  <div style={{ fontSize: 10, textTransform: "uppercase", color: "#999", fontWeight: 700 }}>Requested</div>
                  <div style={{ fontWeight: 700, color: "#1a1a2e" }}>{li.qty}</div>
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>

      {order.notes && (
        <div style={{ ...S.tinyMuted, marginTop: 8 }}>
          <strong>Notes:</strong> {order.notes}
        </div>
      )}

      {/* Resends the original "request submitted" confirmation — available
          at any stage, not tied to a particular phase, since someone can
          say they never got it whenever they happen to notice. */}
      <div style={{ marginTop: 10 }}>
        {!submittedResendOpen ? (
          <button style={editLinkStyle} onClick={() => setSubmittedResendOpen(true)}>
            Resend Confirmation Email
          </button>
        ) : (
          <div style={{ background: "#f7f8fa", borderRadius: 8, padding: "10px 12px", marginTop: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "#555", marginBottom: 8 }}>
              Resend "Request Submitted" Confirmation
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, marginBottom: 6 }}>
              <input
                type="checkbox"
                checked={includeRequester}
                disabled={!order.requesterEmail}
                onChange={(e) => setIncludeRequester(e.target.checked)}
              />
              Requester{order.requesterEmail ? ` (${order.requesterEmail})` : " (no email on file)"}
            </label>
            {order.hasReturner && (
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, marginBottom: 6 }}>
                <input
                  type="checkbox"
                  checked={includeReturner}
                  disabled={!order.returnerEmail}
                  onChange={(e) => setIncludeReturner(e.target.checked)}
                />
                Returner{order.returnerEmail ? ` (${order.returnerEmail})` : " (no email on file)"}
              </label>
            )}
            <label style={S.fieldLabel}>
              Other recipients (optional, comma-separated)
              <input
                style={S.fieldInput}
                value={extraEmails}
                onChange={(e) => setExtraEmails(e.target.value)}
                placeholder="name@example.com, another@example.com"
              />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                style={{ ...S.primaryBtn, marginTop: 0 }}
                disabled={sendingSubmitted || (!includeRequester && !includeReturner && !extraEmails.trim())}
                onClick={handleResendSubmitted}
              >
                {sendingSubmitted ? "Sending…" : "Send"}
              </button>
              <button
                style={{ ...S.secondaryBtn, marginTop: 0 }}
                onClick={() => {
                  setSubmittedResendOpen(false);
                  setSubmittedFlash(null);
                }}
              >
                Cancel
              </button>
            </div>
            {submittedFlash && (
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  marginTop: 8,
                  color: submittedFlash.tone === "error" ? "#c0392b" : "#1e8449",
                }}
              >
                {submittedFlash.text}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Phase 2, step 1: review — any 2 of the up-to-4 designated reviewers signing off advances the order */}
      {order.status === "submitted" && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #eee" }}>
          {!reviewersConfigured ? (
            <p style={S.tinyMuted}>Set at least 2 reviewers under the Volunteers tab to continue.</p>
          ) : isReviewer ? (
            alreadyReviewedByMe ? (
              <p style={S.tinyMuted}>
                You've reviewed this ({reviewedBy.length} of {REQUIRED_REVIEWS} required
                {reviewerNames.length > REQUIRED_REVIEWS ? `, ${reviewerNames.length} eligible` : ""}) — waiting on{" "}
                {reviewsStillNeeded} more.
              </p>
            ) : (
              <button style={S.primaryBtn} onClick={handleMarkReviewed}>
                Mark as Reviewed ({currentVolunteerName})
              </button>
            )
          ) : (
            <p style={S.tinyMuted}>
              {reviewedBy.length > 0
                ? `Reviewed by ${reviewedBy.join(", ")} (${reviewedBy.length} of ${REQUIRED_REVIEWS} required) — waiting on ${reviewsStillNeeded} more.`
                : `Waiting on ${reviewerNames.join(" / ")} to review this.`}
            </p>
          )}
        </div>
      )}

      {/* Phase 2, step 2: assign fillers */}
      {order.status === "reviewed" && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #eee" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#555", marginBottom: 6 }}>
            Reviewed by {order.reviewedBy.join(", ")} — assign who will fill this order
          </div>
          {volunteerNames.length === 0 ? (
            <p style={S.tinyMuted}>Add volunteers under the Volunteers tab to assign someone.</p>
          ) : (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
                {volunteerNames.map((v) => (
                  <label key={v} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                    <input type="checkbox" checked={pickedFillers.includes(v)} onChange={() => toggleFiller(v)} />
                    {v}
                  </label>
                ))}
              </div>
              <button style={S.primaryBtn} disabled={pickedFillers.length === 0 || assigning} onClick={handleAssign}>
                {assigning ? "Assigning…" : "Assign to Fill"}
              </button>
            </>
          )}
        </div>
      )}

      {/* Phase 2, step 3: fill + notify */}
      {order.status === "assigned" && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #eee" }}>
          <div style={S.tinyMuted}>
            Assigned to: <strong>{order.assignedFillers.join(", ")}</strong>
          </div>
          {renderResendBlock()}

          {/* "Can't Find" reports needing a decision — shown to whoever
              reviewed this order, or any admin, so they can resolve it
              (substitute, or tell the requester it's unavailable)
              before Mark Ready can be used. */}
          {unresolvedMissing.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", color: "#c0392b", marginBottom: 4 }}>
                Items Needing Attention ({unresolvedMissing.length})
              </div>
              {!canResolveMissing && (
                <div style={{ ...S.tinyMuted, fontSize: 11, marginBottom: 4 }}>
                  Waiting on {reviewerNames.length ? reviewerNames.join(" or ") : "a reviewer"} (or an admin) to resolve
                  {unresolvedMissing.length === 1 ? " this." : " these."}
                </div>
              )}
              {unresolvedMissing.map((li) => {
                const missing = missingItems[li.name];
                const resolving = resolvingName === li.name;
                return (
                  <div
                    key={li.name}
                    style={{ background: "#fdecea", border: "1px solid #f5c6c0", borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 13, color: "#1a1a2e" }}>
                      {li.name} <span style={{ fontWeight: 400, color: "#777" }}>× {li.qty}</span>
                    </div>
                    <div style={{ fontSize: 12, color: "#555", marginTop: 2 }}>
                      Reported by {missing.reportedBy || "a volunteer"}: "{missing.reason}"
                    </div>
                    {canResolveMissing && (
                      <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                        <button
                          style={{ ...missingActionBtnStyle, color: "#1a1a2e", borderColor: "#d8dde3" }}
                          disabled={resolving}
                          onClick={() => handleSubstitute(li.name)}
                        >
                          {resolving ? "Working…" : "Substitute Item"}
                        </button>
                        <button
                          style={{ ...missingActionBtnStyle, color: "#c0392b", borderColor: "#f5c6c0" }}
                          disabled={resolving}
                          onClick={() => handleUnavailable(li.name)}
                        >
                          {resolving ? "Working…" : "Not Available — Notify Requester"}
                        </button>
                        <button
                          style={{ ...missingActionBtnStyle, color: "#777", borderColor: "#d8dde3" }}
                          disabled={resolving}
                          onClick={() => undoMissing(li.name)}
                        >
                          Undo Report
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Digital gathering checklist — only the volunteer(s) this
              order is assigned to, or a full admin, can check items off
              as they're physically gathered, or report one as a
              "can't find" (see canToggleGathered above); anyone else
              with Orders access can still see it and its progress,
              read-only. Saved on the order itself (pickingChecklist +
              missingItems, both keyed by item name) so progress is
              shared live across everyone looking at this order, same
              as the review/assignment steps above, and survives a
              page refresh or switching devices. Gates Mark Ready: every
              item must be either checked off or have its "can't find"
              report resolved. */}
          <div style={{ marginTop: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
              <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", color: "#888" }}>
                Gathering Checklist
              </div>
              <div style={S.tinyMuted}>
                {gatheredCount} of {totalCount} gathered
              </div>
            </div>
            {!canToggleGathered && (
              <div style={{ ...S.tinyMuted, fontSize: 11, marginBottom: 2 }}>
                Only {order.assignedFillers.join(" or ")} (or an admin) can check these off.
              </div>
            )}
            <div style={{ ...S.summaryListWrap, marginTop: 4 }}>
              {groupByCategory(order.lineItems).map((group) => (
                <div key={group.category}>
                  <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", color: "#888", margin: "8px 0 2px" }}>
                    {group.category}
                  </div>
                  {group.items.map((li, idx) => {
                    const checked = Boolean(pickingChecklist[li.name]);
                    const missing = missingItems[li.name];
                    return (
                      <div key={idx} style={{ ...S.summaryRow, alignItems: "center", gap: 8 }}>
                        {li.thumbnail ? (
                          <img
                            src={li.thumbnail}
                            alt={li.name}
                            onClick={() => setChecklistLightbox({ src: li.thumbnail, name: li.name })}
                            style={{ width: 32, height: 32, borderRadius: 6, objectFit: "cover", cursor: "zoom-in", flexShrink: 0 }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 6,
                              background: "#f0f0f0",
                              flexShrink: 0,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: 9,
                              color: "#bbb",
                              textAlign: "center",
                              lineHeight: 1.1,
                            }}
                          >
                            No photo
                          </div>
                        )}
                        {missing ? (
                          // Once a "can't find" has been reported, the
                          // checkbox itself is hidden rather than just
                          // left checkable — checking it would silently
                          // wipe out the report and its notes (see
                          // toggleGathered), so there's nothing here
                          // that can clear it by an accidental tap.
                          // Undoing a report is a deliberate action,
                          // done from the "Undo Report" button in Items
                          // Needing Attention above, not this checkbox.
                          <span style={{ flex: 1, color: "#999" }}>{li.name}</span>
                        ) : (
                          <label
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              flex: 1,
                              cursor: canToggleGathered ? "pointer" : "default",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!canToggleGathered}
                              onChange={() => toggleGathered(li.name)}
                              style={{ width: 16, height: 16, flexShrink: 0 }}
                            />
                            <span style={{ flex: 1, textDecoration: checked ? "line-through" : "none", color: checked ? "#999" : "inherit" }}>
                              {li.name}
                            </span>
                          </label>
                        )}
                        {!checked &&
                          (missing ? (
                            missing.resolved ? (
                              <span style={{ fontSize: 11, fontWeight: 700, color: "#2471a3", whiteSpace: "nowrap" }}>
                                {missing.resolution === "substitute" ? `Substituted: ${missing.substituteName}` : "Marked Unavailable"}
                              </span>
                            ) : (
                              <span style={{ fontSize: 11, fontWeight: 700, color: "#c0392b", whiteSpace: "nowrap" }}>Can't Find Reported</span>
                            )
                          ) : (
                            canToggleGathered && (
                              <button
                                type="button"
                                onClick={() => reportMissing(li.name)}
                                style={{
                                  background: "none",
                                  border: "1px solid #e0a39c",
                                  color: "#c0392b",
                                  borderRadius: 6,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  padding: "3px 8px",
                                  cursor: "pointer",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                Can't Find
                              </button>
                            )
                          ))}
                        <span style={S.summaryQty}>×{li.qty}</span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <label style={{ ...S.fieldLabel, marginTop: 10 }}>
            Point of Contact (for pickup/drop-off — included in the ready email)
            <select style={S.fieldInput} value={pointOfContactId} onChange={(e) => setPointOfContactId(e.target.value)}>
              <option value="">Select a volunteer…</option>
              {volunteers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label style={S.fieldLabel}>
            Also send ready email to (optional, comma-separated)
            <input
              style={S.fieldInput}
              value={readyExtraEmails}
              onChange={(e) => setReadyExtraEmails(e.target.value)}
              placeholder="name@example.com, another@example.com"
            />
          </label>
          <button
            style={{ ...S.primaryBtn, marginTop: 10, ...(sending || !pointOfContactId || !allGathered ? S.btnDisabled : {}) }}
            disabled={sending || !pointOfContactId || !allGathered}
            onClick={handleMarkReady}
          >
            {sending ? "Marking Ready…" : "Mark Ready & Notify Requester"}
          </button>
          {!allGathered && (
            <div style={{ ...S.tinyMuted, fontSize: 11, marginTop: 6 }}>
              {unresolvedMissing.length > 0
                ? "Resolve the item(s) needing attention above before marking this order ready."
                : "Check off every item on the Gathering Checklist above before marking this order ready."}
            </div>
          )}
        </div>
      )}

      {/* Fulfilled: waiting on the requester to check items back in */}
      {order.status === "fulfilled" && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #eee" }}>
          <div style={S.tinyMuted}>
            Reviewed by {order.reviewedBy.join(", ") || "—"} · Filled by {order.assignedFillers.join(", ") || "—"}
          </div>
          {order.pointOfContactName && (
            <div style={S.tinyMuted}>
              Point of Contact: {order.pointOfContactName}
              {order.pointOfContactPhone ? ` · ${order.pointOfContactPhone}` : ""}
            </div>
          )}
          <div style={{ ...S.tinyMuted, marginTop: 4 }}>Ready for pickup — waiting on the requester to check items back in.</div>
          {!resendReadyOpen ? (
            <button style={{ ...S.secondaryBtn, marginTop: 10 }} onClick={() => setResendReadyOpen(true)}>
              Resend Ready Email
            </button>
          ) : (
            <div style={{ background: "#f7f8fa", borderRadius: 8, padding: "10px 12px", marginTop: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#555", marginBottom: 8 }}>Resend "Ready for Pickup" Email</div>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, marginBottom: 6 }}>
                <input
                  type="checkbox"
                  checked={includeRequesterReady}
                  disabled={!order.requesterEmail}
                  onChange={(e) => setIncludeRequesterReady(e.target.checked)}
                />
                Requester{order.requesterEmail ? ` (${order.requesterEmail})` : " (no email on file)"}
              </label>
              <label style={S.fieldLabel}>
                Send to instead/also (optional, comma-separated)
                <input
                  style={S.fieldInput}
                  value={resendReadyExtraEmails}
                  onChange={(e) => setResendReadyExtraEmails(e.target.value)}
                  placeholder="name@example.com, another@example.com"
                />
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  style={{ ...S.primaryBtn, marginTop: 0 }}
                  disabled={resendingReady || (!includeRequesterReady && !resendReadyExtraEmails.trim())}
                  onClick={handleResendReady}
                >
                  {resendingReady ? "Sending…" : "Send"}
                </button>
                <button
                  style={{ ...S.secondaryBtn, marginTop: 0 }}
                  onClick={() => {
                    setResendReadyOpen(false);
                    setResendReadyFlash(null);
                  }}
                >
                  Cancel
                </button>
              </div>
              {resendReadyFlash && (
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    marginTop: 8,
                    color: resendReadyFlash.tone === "error" ? "#c0392b" : "#1e8449",
                  }}
                >
                  {resendReadyFlash.text}
                </div>
              )}
            </div>
          )}
          {renderResendBlock()}
        </div>
      )}

      <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #eee", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <button style={editLinkStyle} onClick={onEditOrder}>
            Edit Items
          </button>
          <button style={editLinkStyle} onClick={handlePrintOrder}>
            Print / Download Order
          </button>
        </div>
        {canCancel ? (
          <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
            {canMoveBack && (
              <button style={editLinkStyle} disabled={movingBack} onClick={handleMoveBack}>
                {movingBack ? "Moving…" : "Move Back to Picking"}
              </button>
            )}
            <button style={editLinkStyle} disabled={archiving} onClick={handleArchive}>
              {archiving ? "Archiving…" : "Archive Order"}
            </button>
            <button style={cancelLinkStyle} disabled={cancelling} onClick={handleCancel}>
              {cancelling ? "Cancelling…" : "Cancel Order"}
            </button>
          </div>
        ) : (
          <span style={{ ...S.tinyMuted, fontSize: 11 }}>
            Only the reviewer or an admin can cancel or archive this order.
          </span>
        )}
      </div>

      {checklistLightbox && (
        <Lightbox
          images={[checklistLightbox.src]}
          alt={checklistLightbox.name}
          onClose={() => setChecklistLightbox(null)}
        />
      )}
    </div>
  );
}

function DraftCard({ draft, canCancel, onCancel, onEditDraft }) {
  const [cancelling, setCancelling] = useState(false);

  async function handleCancel() {
    setCancelling(true);
    try {
      await onCancel(draft);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div style={S.card}>
      <div style={{ fontWeight: 700, fontSize: 15, color: "#1a1a2e" }}>
        {draft.requesterName || "Unnamed requester"}
      </div>
      <div style={orderDetailTextStyle}>
        {draft.requesterPhone || "—"}
        {draft.requesterEmail ? ` · ${draft.requesterEmail}` : ""}
        <br />
        {draft.circuit || "—"} · {draft.eventType || "—"} · Event {draft.eventDate || "—"} · Pickup{" "}
        {draft.pickupDate || "—"} · Return {draft.returnDate || "—"}
      </div>
      {draft.hasReturner && (
        <div style={{ ...orderDetailTextStyle, marginTop: 6 }}>
          <strong>Returning:</strong> {draft.returnerName || "—"}
          {draft.returnerPhone ? ` · ${draft.returnerPhone}` : ""}
          {draft.returnerEmail ? ` · ${draft.returnerEmail}` : ""}
          {draft.returnerCircuit ? ` · ${draft.returnerCircuit}` : ""}
        </div>
      )}
      {draft.notes && (
        <div style={{ ...S.tinyMuted, marginTop: 8 }}>
          <strong>Notes:</strong> {draft.notes}
        </div>
      )}

      <div style={{ ...S.summaryListWrap, marginTop: 10 }}>
        {(!draft.items || draft.items.length === 0) && (
          <div style={S.tinyMuted}>No items picked yet.</div>
        )}
        {(draft.items || []).map((li, idx) => (
          <div key={idx} style={S.summaryRow}>
            <span>{li.name}</span>
            <span style={S.summaryQty}>×{li.qty}</span>
          </div>
        ))}
      </div>

      <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #eee", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <button style={editLinkStyle} onClick={() => onEditDraft(draft)}>
          Edit Items
        </button>
        {canCancel ? (
          <button style={cancelLinkStyle} disabled={cancelling} onClick={handleCancel}>
            {cancelling ? "Cancelling…" : "Cancel This Draft"}
          </button>
        ) : (
          <span style={{ ...S.tinyMuted, fontSize: 11 }}>Only the reviewer or an admin can cancel this.</span>
        )}
      </div>
    </div>
  );
}

function StatusTag({ status }) {
  const map = {
    submitted: { label: "Needs Review", style: { background: "#fdecea", color: "#c0392b" } },
    reviewed: { label: "Needs Assignment", style: { background: "#fff4e5", color: "#8a5a00" } },
    assigned: { label: "Being Filled", style: { background: "#eaf3fc", color: "#2471a3" } },
    fulfilled: { label: "Ready for Pickup", style: { background: "#e9f9ef", color: "#1e8449" } },
  };
  const cfg = map[status] || map.submitted;
  return (
    <span
      style={{
        ...cfg.style,
        fontSize: 11,
        fontWeight: 700,
        borderRadius: 20,
        padding: "2px 10px",
        textTransform: "uppercase",
        letterSpacing: 0.3,
      }}
    >
      {cfg.label}
    </span>
  );
}

const reactivatedTagStyle = {
  background: "#f0e6fb",
  color: "#6c3483",
  fontSize: 10,
  fontWeight: 700,
  borderRadius: 12,
  padding: "1px 8px",
  textTransform: "uppercase",
  letterSpacing: 0.3,
};

const needsReviewBannerStyle = {
  background: "#fdecea",
  border: "1px solid #f5b7b1",
  color: "#c0392b",
  borderRadius: 10,
  padding: "12px 14px",
  fontSize: 13,
  fontWeight: 700,
  marginBottom: 14,
};

const orderDetailTextStyle = {
  fontSize: 14,
  color: "#333",
  lineHeight: 1.6,
  marginTop: 4,
};

const editLinkStyle = {
  background: "none",
  border: "none",
  color: "#0072CE",
  fontSize: 12,
  fontWeight: 700,
  cursor: "pointer",
  padding: 0,
};

const cancelLinkStyle = {
  background: "none",
  border: "none",
  color: "#c0392b",
  fontSize: 12,
  fontWeight: 700,
  cursor: "pointer",
  padding: 0,
};

// --- Hand-rolled PDF generator for the printable order (no library) ---
//
// Builds a real, valid PDF file byte-for-byte, with one page per
// category (continuing onto further pages if a single category has
// too many items to fit on one) and the requester/event header
// repeated at the top of every page — so if a department's page gets
// handed off or separated from the rest, whoever's holding it can
// still tell whose order it is and what it's for.
//
// Done as a plain PDF rather than an HTML "printable page" because
// window.print() turned out to be unreliable from script on iOS in
// more than one context (an installed/home-screen app, then a tab
// opened via window.open) — see handlePrintOrder above. A real PDF
// file sidesteps that family of problems entirely: it's handed
// straight to the OS via the Web Share API (or, failing that, opened
// directly — browsers render PDFs with their own built-in viewer,
// which has its own native Print/Share controls that don't depend on
// any JavaScript print call of ours).
const PDF_PAGE_W = 612;
const PDF_PAGE_H = 792;
const PDF_MARGIN_L = 50;
const PDF_MARGIN_R = 562;
const PDF_MARGIN_BOTTOM = 50;
const PDF_LINE_HEIGHT = 13;
const PDF_ROW_FONT_SIZE = 9.5;

// A plain blue brand band across the top of every sheet, matching the
// "CEPC-LUBBOCK" header bar already used on every notification email
// (see api/notify-*.js) — so a printed order looks like it's part of
// the same process as the emails, not a separate plain document.
const PDF_BRAND_COLOR = [0, 0.447, 0.808]; // ~#0072CE, same blue used elsewhere in the app
const PDF_BAND_HEIGHT = 36;
const PDF_MARGIN_TOP = PDF_PAGE_H - PDF_BAND_HEIGHT - 50; // content starts a full margin below the band

// PDF's base-14 fonts only reliably cover plain ASCII without extra
// setup (embedding a font just for a picking sheet is overkill), so
// "smart" punctuation gets normalized to its plain equivalent and
// anything else outside ASCII is dropped to a "?" rather than risk a
// corrupted file.
function pdfText(value) {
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

// Rough Helvetica average-character-width estimate (as a fraction of
// font size) — not pixel-perfect, but plenty for deciding where to
// wrap a line or right-align a short quantity number.
function pdfTextWidth(text, size, bold) {
  return String(text).length * size * (bold ? 0.62 : 0.56);
}

function pdfWrapText(text, maxWidthPt, fontSize) {
  const maxChars = Math.max(10, Math.floor(maxWidthPt / (fontSize * 0.5)));
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function pdfBuildHeaderLines(order) {
  const lines = [{ text: order.requesterName || "Unnamed requester", font: "F2", size: 14 }];
  lines.push({
    text: `${order.requesterPhone || "-"}${order.requesterEmail ? `  -  ${order.requesterEmail}` : ""}`,
    font: "F1",
    size: 9,
    gray: true,
  });
  lines.push({
    text: `${order.circuit || "-"}  -  ${order.eventType || "-"}  -  Event ${order.eventDate || "-"}  -  Pickup ${
      order.pickupDate || "-"
    }  -  Return ${order.returnDate || "-"}`,
    font: "F1",
    size: 9,
    gray: true,
  });
  if (order.hasReturner) {
    const returning = `Returning: ${order.returnerName || "-"}${
      order.returnerPhone ? `  -  ${order.returnerPhone}` : ""
    }${order.returnerEmail ? `  -  ${order.returnerEmail}` : ""}${
      order.returnerCircuit ? `  -  ${order.returnerCircuit}` : ""
    }`;
    pdfWrapText(returning, PDF_MARGIN_R - PDF_MARGIN_L, 9).forEach((l) =>
      lines.push({ text: l, font: "F1", size: 9, gray: true })
    );
  }
  if (order.notes) {
    pdfWrapText(`Notes: ${order.notes}`, PDF_MARGIN_R - PDF_MARGIN_L, 9).forEach((l) =>
      lines.push({ text: l, font: "F1", size: 9, gray: true })
    );
  }
  return lines;
}

function pdfLayoutPages(order) {
  const groups = groupByCategory(order.lineItems);
  const pageGroups = groups.length > 0 ? groups : [{ category: "Items", items: [] }];
  const headerLines = pdfBuildHeaderLines(order);
  const pages = [];

  for (const group of pageGroups) {
    let itemIdx = 0;
    let isFirstPageOfCategory = true;
    do {
      const ops = [];
      ops.push({
        type: "rect",
        x: 0,
        y: PDF_PAGE_H - PDF_BAND_HEIGHT,
        w: PDF_PAGE_W,
        h: PDF_BAND_HEIGHT,
        color: PDF_BRAND_COLOR,
      });
      ops.push({
        type: "text",
        x: PDF_MARGIN_L,
        y: PDF_PAGE_H - PDF_BAND_HEIGHT / 2 - 5,
        text: "CEPC-LUBBOCK",
        font: "F2",
        size: 13,
        white: true,
        letterSpacing: 0.8,
      });
      let y = PDF_MARGIN_TOP;
      // The requester's name, contact info, and notes are only useful
      // once — they go on the very first page of the whole order. Every
      // other page (a later category, or a continuation of a long one)
      // just gets the event date, in bold, so whoever's holding that
      // one sheet can still tell which event it's for without needing
      // the full header repeated every time.
      if (pages.length === 0) {
        for (const hl of headerLines) {
          ops.push({ type: "text", x: PDF_MARGIN_L, y, text: hl.text, font: hl.font, size: hl.size, gray: hl.gray });
          y -= hl.size + 5;
        }
        y -= 8;
      } else {
        ops.push({ type: "text", x: PDF_MARGIN_L, y, text: `Event: ${order.eventDate || "-"}`, font: "F2", size: 13 });
        y -= 13 + 13;
      }

      const catTitle = group.category.toUpperCase() + (isFirstPageOfCategory ? "" : " (CONTINUED)");
      ops.push({ type: "text", x: PDF_MARGIN_L, y, text: catTitle, font: "F2", size: 11, blue: true });
      y -= 18;

      ops.push({ type: "text", x: PDF_MARGIN_L, y, text: "ITEM", font: "F2", size: 9 });
      ops.push({ type: "text", x: 0, y, text: "QTY", font: "F2", size: 9, rightAlignTo: PDF_MARGIN_R, bold: true });
      y -= 5;
      ops.push({ type: "line", x1: PDF_MARGIN_L, y1: y, x2: PDF_MARGIN_R, y2: y });
      y -= 13;

      let itemsOnPage = 0;
      if (group.items.length === 0) {
        ops.push({ type: "text", x: PDF_MARGIN_L, y, text: "(none)", font: "F1", size: PDF_ROW_FONT_SIZE });
        itemsOnPage = 1;
      }

      while (itemIdx < group.items.length) {
        const li = group.items[itemIdx];
        const label = li.name + (li.exists === false ? " (item no longer in catalog)" : "");
        const wrapped = pdfWrapText(label, 440, PDF_ROW_FONT_SIZE);
        const neededHeight = wrapped.length * PDF_LINE_HEIGHT;
        if (itemsOnPage > 0 && y - neededHeight < PDF_MARGIN_BOTTOM) break;

        wrapped.forEach((lineText, i) => {
          ops.push({ type: "text", x: PDF_MARGIN_L, y, text: lineText, font: "F1", size: PDF_ROW_FONT_SIZE });
          if (i === 0) {
            ops.push({ type: "text", x: 0, y, text: String(li.qty), font: "F1", size: PDF_ROW_FONT_SIZE, rightAlignTo: PDF_MARGIN_R });
          }
          y -= PDF_LINE_HEIGHT;
        });
        itemIdx += 1;
        itemsOnPage += 1;
      }

      pages.push(ops);
      isFirstPageOfCategory = false;
    } while (itemIdx < group.items.length);
  }
  return pages;
}

function pdfOpsToContentStream(ops) {
  let body = "";
  // Filled rectangles (the brand band) are drawn first, so any text
  // placed on top of one (like the band's own label) isn't covered.
  for (const op of ops) {
    if (op.type !== "rect") continue;
    const [r, g, b] = op.color;
    body += `${r} ${g} ${b} rg\n${op.x.toFixed(2)} ${op.y.toFixed(2)} ${op.w.toFixed(2)} ${op.h.toFixed(2)} re f\n`;
  }
  body += "BT\n";
  for (const op of ops) {
    if (op.type !== "text") continue;
    let x = op.x;
    if (op.rightAlignTo != null) {
      x = op.rightAlignTo - pdfTextWidth(op.text, op.size, op.bold);
    }
    if (op.white) {
      body += "1 1 1 rg\n";
    } else if (op.blue) {
      body += "0 0.447 0.808 rg\n";
    } else if (op.gray) {
      body += "0.4 g\n0.4 0.4 0.4 rg\n";
    } else {
      body += "0 g\n0 0 0 rg\n";
    }
    if (op.letterSpacing) body += `${op.letterSpacing} Tc\n`;
    body += `/${op.font} ${op.size} Tf\n`;
    body += `1 0 0 1 ${x.toFixed(2)} ${op.y.toFixed(2)} Tm\n`;
    body += `(${pdfText(op.text)}) Tj\n`;
    if (op.letterSpacing) body += "0 Tc\n";
  }
  body += "ET\n";
  for (const op of ops) {
    if (op.type !== "line") continue;
    body += `0.6 w\n0 G\n${op.x1.toFixed(2)} ${op.y1.toFixed(2)} m ${op.x2.toFixed(2)} ${op.y2.toFixed(2)} l S\n`;
  }
  return body;
}

// Assembles the final PDF file as raw bytes. Every character written
// anywhere in the document (ASCII PDF syntax plus pdfText()-escaped
// content) is guaranteed to be a single byte, so string length can be
// used directly as the byte offset for the cross-reference table.
function buildOrderPrintPdfBytes(order) {
  const pages = pdfLayoutPages(order);
  const pageContents = pages.map(pdfOpsToContentStream);

  const firstPageObjNum = 5;
  const pageObjNums = pageContents.map((_, i) => firstPageObjNum + i * 2);
  const contentObjNums = pageContents.map((_, i) => firstPageObjNum + i * 2 + 1);

  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageContents.length} >>\nendobj\n`,
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`,
  ];
  pageContents.forEach((content, i) => {
    objects.push(
      `${pageObjNums[i]} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_W} ${PDF_PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNums[i]} 0 R >>\nendobj\n`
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
