import React, { useEffect, useMemo, useRef, useState } from "react";
import { S, CAT_COLORS } from "./styles";
import { Icon } from "./components/Icon";
import { RequesterForm } from "./components/RequesterForm";
import { ItemCard } from "./components/ItemCard";
import { CheckInScanModal } from "./components/CheckInScanModal";
import { ManualCheckInModal } from "./components/ManualCheckInModal";
import { QrModal } from "./components/QrModal";
import { Modal } from "./components/Modal";
import { OrderReviewPage } from "./components/OrderReviewPage";
import { MyOrderStatus } from "./components/MyOrderStatus";
import { FindOrderForm } from "./components/FindOrderForm";
import { SelectedItemsList } from "./components/SelectedItemsList";
import { AdminHub } from "./components/AdminHub";
import { PullToRefresh } from "./components/PullToRefresh";
import { useInventory } from "./useInventory";
import { firebaseConfigured } from "./firebase";

const MY_ORDER_KEY = "convention-inventory-my-order-id";
const MY_DRAFT_KEY = "convention-inventory-my-draft-id";

// Every Request Details field has to be filled in before Save is
// clickable — and if "someone else will be returning the items" is
// checked, that contact's fields count too. Item picks aren't part of
// this check: a draft can still be saved with just contact info and no
// items yet, same as before.
function isContactInfoComplete(r) {
  const requiredFields = ["name", "phone", "eventType", "circuit", "eventDate", "pickupDate", "returnDate"];
  const requesterOk = requiredFields.every((f) => String(r[f] || "").trim() !== "");
  if (!requesterOk) return false;
  if (r.hasReturner) {
    const returnerFields = ["returnerName", "returnerPhone", "returnerEmail", "returnerCircuit"];
    return returnerFields.every((f) => String(r[f] || "").trim() !== "");
  }
  return true;
}

function defaultRequester() {
  return {
    name: "",
    phone: "",
    eventType: "",
    eventDate: "",
    pickupDate: "",
    returnDate: "",
    circuit: "",
    hasReturner: false,
    returnerName: "",
    returnerPhone: "",
    returnerEmail: "",
    returnerCircuit: "",
  };
}

// Matches each order line item up against the live catalog to see how
// much of it is still checked out right now.
function computeLineItems(order, items) {
  return (order.items || []).map((li) => {
    const liveItem = items.find((i) => i.name === li.name);
    const stillOut = liveItem ? Math.min(li.qty, liveItem.out || 0) : 0;
    return { ...li, stillOut, exists: Boolean(liveItem), category: liveItem ? liveItem.category : "Uncategorized" };
  });
}

// Finds the most recent still-active order whose phone or email
// matches the query, so a requester can pick up their order on a
// different device than the one they submitted from. Orders are
// already sorted newest-first by the live query in useInventory.
function findMyOrder(orders, items, query) {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const qDigits = q.replace(/\D/g, "");

  const matches = orders.filter((o) => {
    // A cancelled or archived order (including one moved back to picking)
    // is never resumed — the reopened draft is found below instead.
    if (o.status === "cancelled" || o.status === "archived") return false;
    const requesterPhoneDigits = (o.requesterPhone || "").replace(/\D/g, "");
    const returnerPhoneDigits = (o.returnerPhone || "").replace(/\D/g, "");
    const requesterEmail = (o.requesterEmail || "").toLowerCase();
    const returnerEmail = (o.returnerEmail || "").toLowerCase();
    const phoneMatch = qDigits.length >= 7 && (requesterPhoneDigits === qDigits || returnerPhoneDigits === qDigits);
    const emailMatch = q.includes("@") && (requesterEmail === q || returnerEmail === q);
    return phoneMatch || emailMatch;
  });

  const active = matches.filter((o) => computeLineItems(o, items).some((li) => li.stillOut > 0));
  return active[0] || null;
}

// Finds the most recently-saved draft (in-progress, not yet submitted
// order) whose phone or email matches the query — checking both the
// requester's and the returner's contact info, so either one can pick
// up the draft. Drafts arrive already sorted newest-first by the live
// query in useInventory.
function findMyDraft(drafts, query) {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const qDigits = q.replace(/\D/g, "");

  const matches = drafts.filter((d) => {
    const requesterPhoneDigits = (d.requesterPhone || "").replace(/\D/g, "");
    const returnerPhoneDigits = (d.returnerPhone || "").replace(/\D/g, "");
    const requesterEmail = (d.requesterEmail || "").toLowerCase();
    const returnerEmail = (d.returnerEmail || "").toLowerCase();
    const phoneMatch = qDigits.length >= 7 && (requesterPhoneDigits === qDigits || returnerPhoneDigits === qDigits);
    const emailMatch = q.includes("@") && (requesterEmail === q || returnerEmail === q);
    return phoneMatch || emailMatch;
  });

  return matches[0] || null;
}

export default function App() {
  const {
    items,
    orders,
    drafts,
    volunteers,
    volunteersReady,
    breakfixItems,
    reviewerIds,
    syncStatus,
    seedIfEmpty,
    addItem,
    updateItem,
    deleteItem,
    applyCheckChange,
    addOrder,
    saveDraft,
    deleteDraft,
    updateDraftItems,
    updateOrderStatus,
    updateOrder,
    deleteOrder,
    addVolunteer,
    updateVolunteer,
    deleteVolunteer,
    resetVolunteerPassword,
    setVolunteerPassword,
    saveReviewerIds,
    addBreakfixProject,
    updateBreakfixProject,
    deleteBreakfixProject,
  } = useInventory();

  // Stamps each line item with its current catalog category before it
  // goes into an email payload, so every notification email can group
  // "Items Requested / Ready / to Gather" by department (Stage, Audio,
  // etc.) the same way the Orders page and the pick/check-in screens
  // do. Order records themselves only ever store {name, qty} — this is
  // looked up fresh at send time, never persisted, so a later catalog
  // re-categorization is reflected correctly in any email sent after.
  function withCategory(orderItems) {
    return (orderItems || []).map((li) => {
      const liveItem = items.find((i) => i.name === li.name);
      return { ...li, category: liveItem ? liveItem.category : "Uncategorized" };
    });
  }

  // A password-reset email link lands here with ?resetToken=... in the
  // URL — captured once on first render (before anything strips it),
  // and the URL is cleaned up immediately so refreshing or sharing the
  // link again doesn't re-trigger the reset screen.
  const [resetToken] = useState(() => new URLSearchParams(window.location.search).get("resetToken"));
  useEffect(() => {
    if (resetToken) {
      const url = new URL(window.location.href);
      url.searchParams.delete("resetToken");
      window.history.replaceState({}, "", url.toString());
    }
  }, [resetToken]);

  const [tab, setTab] = useState(() => (new URLSearchParams(window.location.search).get("resetToken") ? "admin" : "inventory")); // inventory | admin
  const [requester, setRequester] = useState(defaultRequester);
  const [search, setSearch] = useState("");
  const [activeCat, setActiveCat] = useState("All");
  const [checkInScanOpen, setCheckInScanOpen] = useState(false);
  const [manualCheckInOpen, setManualCheckInOpen] = useState(false);
  const [qrItem, setQrItem] = useState(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [myDraftId, setMyDraftId] = useState(() => localStorage.getItem(MY_DRAFT_KEY) || null);
  // Purely local — the browsing screen is a static form. Nothing here
  // touches Firestore or is visible to anyone else until Submit; a new
  // visitor always starts with this empty, regardless of what anyone
  // else is doing elsewhere at the same time.
  const [selections, setSelections] = useState({}); // { [itemId]: qty }
  const [submitEmail, setSubmitEmail] = useState("");
  const [submitNotes, setSubmitNotes] = useState("");
  const [saveConfirm, setSaveConfirm] = useState(null); // { phone } | null — brief confirmation after Save

  // Measures the sticky header's actual rendered height, so the search
  // bar / category tabs below it can stick at exactly that offset
  // instead of a guessed pixel value that could drift out of sync.
  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => setHeaderHeight(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [myOrderId, setMyOrderId] = useState(() => localStorage.getItem(MY_ORDER_KEY) || null);


  const categories = useMemo(() => {
    const known = Object.keys(CAT_COLORS);
    const present = Array.from(new Set(items.map((i) => i.category)));
    const ordered = known.filter((c) => present.includes(c));
    const extra = present.filter((c) => !known.includes(c)).sort();
    return ["All", ...ordered, ...extra];
  }, [items]);

  const filteredItems = useMemo(() => {
    return items
      .filter((it) => {
        if (activeCat !== "All" && it.category !== activeCat) return false;
        if (requester.eventType) {
          const evs = Array.isArray(it.events) ? it.events : [];
          if (evs.length > 0 && !evs.includes(requester.eventType)) return false;
        }
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          if (!it.name.toLowerCase().includes(q) && !it.category.toLowerCase().includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, activeCat, search, requester.eventType]);

  // Built from local selections only — never from live item.out counts,
  // so this is always this visitor's own picks, private until Submit.
  const checkedOutItems = useMemo(() => {
    return Object.entries(selections)
      .filter(([, qty]) => qty > 0)
      .map(([id, qty]) => {
        const item = items.find((it) => it.id === id);
        return item ? { ...item, out: qty } : null;
      })
      .filter(Boolean);
  }, [selections, items]);

  const contactInfoComplete = isContactInfoComplete(requester);

  // Removes an item from this static, local-only selection — nothing
  // to undo in Firestore, since nothing's been written there yet.
  function handleRemoveFromOrder(item) {
    setSelections((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
  }

  // Checkpoints the current picks as a draft. Resets the whole form
  // right after — items and requester details both — so there's no
  // ambiguity about whether it actually saved: an empty, ready-for-the-
  // next-request screen IS the confirmation, backed up by an explicit
  // "Saved!" message. To keep adding to this same draft, or to finish
  // and submit it, they come back via "Already submitted an order?"
  // with their phone number.
  async function handleSaveDraft() {
    const draftItems = checkedOutItems.map((it) => ({ name: it.name, qty: it.out }));
    const savedPhone = requester.phone;
    const id = await saveDraft(myDraftId, requester, submitEmail, submitNotes, draftItems);
    if (id && !myDraftId) {
      localStorage.setItem(MY_DRAFT_KEY, id);
    }
    setSelections({});
    setRequester(defaultRequester());
    setSubmitEmail("");
    setSubmitNotes("");
    // Forget which draft this was too — otherwise picking new items
    // and saving again (without looking the draft back up first) would
    // silently overwrite its just-saved contact info with these now-
    // blank fields.
    localStorage.removeItem(MY_DRAFT_KEY);
    setMyDraftId(null);
    setSaveConfirm({ phone: savedPhone });
  }

  // --- Phase 1-3 order tracking (this browser's own submitted order) ---
  const myOrder = useMemo(() => orders.find((o) => o.id === myOrderId) || null, [orders, myOrderId]);
  const myLineItems = useMemo(() => (myOrder ? computeLineItems(myOrder, items) : []), [myOrder, items]);
  const myOrderPhase = useMemo(() => {
    if (!myOrder) return "none";
    if (myOrder.status === "cancelled" || myOrder.status === "archived") return "none";
    const allDone = myLineItems.length > 0 && myLineItems.every((li) => li.stillOut === 0);
    if (allDone) return "none";
    return myOrder.status === "fulfilled" ? "ready" : "submitted";
  }, [myOrder, myLineItems]);

  // Once every item on "my" order is checked back in, stop tracking it
  // so the screen unlocks and is ready for a new request. Held off
  // while a check-in modal is still open: both CheckInScanModal and
  // ManualCheckInModal detect "everything's done" themselves and show
  // their own success screen, which the requester dismisses with its
  // own Close/Return button (calling onClose, which clears
  // checkInScanOpen/manualCheckInOpen below). If this effect reset
  // things immediately instead of waiting for that, it would yank the
  // modal out from under itself the instant the last item posts —
  // mid-submit for the manual flow — before that success screen (or,
  // for manual entry, the check-in write itself) ever gets to finish.
  useEffect(() => {
    if (myOrder && myOrderPhase === "none" && !checkInScanOpen && !manualCheckInOpen) {
      localStorage.removeItem(MY_ORDER_KEY);
      setMyOrderId(null);
      setReviewOpen(false);
    }
  }, [myOrder, myOrderPhase, checkInScanOpen, manualCheckInOpen]);

  // Escape hatch for a shared/kiosk device: this is how someone who
  // ISN'T the person who submitted the order on-screen gets back to a
  // blank request form, without waiting for that whole order to be
  // checked back in first. Only forgets this device's own local
  // pointer to the order — the order itself, and whatever phase it's
  // actually in, is untouched in Firestore; the original requester can
  // always get back to it with "Already submitted an order?" and their
  // phone number.
  function handleNotMyOrder() {
    localStorage.removeItem(MY_ORDER_KEY);
    setMyOrderId(null);
    setReviewOpen(false);
    setCheckInScanOpen(false);
    setManualCheckInOpen(false);
  }

  async function handleOrderCreated(order) {
    const id = await addOrder(order);
    if (!id) {
      throw new Error("Could not create the order.");
    }
    localStorage.setItem(MY_ORDER_KEY, id);
    setMyOrderId(id);
    // Once a request is submitted, the whole form starts fresh — even
    // returning to this same device later shouldn't carry over the old
    // requester details or item picks, matching the "blank slate for
    // every visit" approach used everywhere else on this screen.
    setSelections({});
    setRequester(defaultRequester());
    setSubmitEmail("");
    setSubmitNotes("");
    if (myDraftId) {
      deleteDraft(myDraftId);
      localStorage.removeItem(MY_DRAFT_KEY);
      setMyDraftId(null);
    }

    // Nothing touched live inventory while browsing — this is what
    // actually reserves the stock, all at once, now that the order
    // itself is safely recorded. If two unrelated static sessions
    // happened to pick the same items, that's sorted out by staff when
    // they review the order, not prevented here.
    for (const li of order.items || []) {
      const liveItem = items.find((i) => i.name === li.name);
      if (liveItem) {
        // eslint-disable-next-line no-await-in-loop
        await applyCheckChange(liveItem.id, li.qty, order.requester.name);
      }
    }

    // notify-review already supports comma-separated multiple addresses,
    // so every configured reviewer (up to 4) gets the alert, not just one.
    const reviewerEmails = reviewerIds
      .map((id) => volunteers.find((v) => v.id === id)?.email)
      .filter(Boolean)
      .join(", ");
    try {
      const res = await fetch("/api/notify-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewerEmail: reviewerEmails,
          requester: { name: order.requester.name, phone: order.requester.phone },
          eventType: order.requester.eventType,
          eventDate: order.requester.eventDate,
          items: withCategory(order.items),
        }),
      });
      if (!res.ok) {
        console.error("notify-review failed:", res.status, await res.text());
      }
    } catch (err) {
      // Order is already saved even if the review-alert email fails to send.
      console.error("notify-review request failed:", err);
    }

    // Confirms to the requester (and the returner, if one was named)
    // that the request went through — separate from the reviewer alert
    // above, and just as non-blocking if it fails to send.
    try {
      const res = await fetch("/api/notify-submitted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requesterEmail: order.requesterEmail || "",
          returnerEmail: order.requester.hasReturner ? order.requester.returnerEmail : "",
          requester: { name: order.requester.name, phone: order.requester.phone },
          returner: order.requester.hasReturner
            ? { name: order.requester.returnerName, phone: order.requester.returnerPhone }
            : null,
          eventType: order.requester.eventType,
          eventDate: order.requester.eventDate,
          pickupDate: order.requester.pickupDate,
          returnDate: order.requester.returnDate,
          items: withCategory(order.items),
        }),
      });
      if (!res.ok) {
        console.error("notify-submitted failed:", res.status, await res.text());
      }
    } catch (err) {
      // Order is already saved even if this confirmation email fails to send.
      console.error("notify-submitted request failed:", err);
    }
  }

  // Cross-device lookup: finds either a submitted order (to pick up
  // tracking/check-in on this device) or an in-progress draft (to
  // resume picking items where it was left off) by phone or email.
  function handleFindOrder(query) {
    const found = findMyOrder(orders, items, query);
    if (found) {
      localStorage.setItem(MY_ORDER_KEY, found.id);
      setMyOrderId(found.id);

      setRequester({
        name: found.requesterName || "",
        phone: found.requesterPhone || "",
        eventType: found.eventType || "",
        eventDate: found.eventDate || "",
        pickupDate: found.pickupDate || "",
        returnDate: found.returnDate || "",
        circuit: found.circuit || "",
        hasReturner: Boolean(found.hasReturner),
        returnerName: found.returnerName || "",
        returnerPhone: found.returnerPhone || "",
        returnerEmail: found.returnerEmail || "",
        returnerCircuit: found.returnerCircuit || "",
      });

      return true;
    }

    const foundDraft = findMyDraft(drafts, query);
    if (foundDraft) {
      localStorage.setItem(MY_DRAFT_KEY, foundDraft.id);
      setMyDraftId(foundDraft.id);

      setRequester({
        name: foundDraft.requesterName || "",
        phone: foundDraft.requesterPhone || "",
        eventType: foundDraft.eventType || "",
        eventDate: foundDraft.eventDate || "",
        pickupDate: foundDraft.pickupDate || "",
        returnDate: foundDraft.returnDate || "",
        circuit: foundDraft.circuit || "",
        hasReturner: Boolean(foundDraft.hasReturner),
        returnerName: foundDraft.returnerName || "",
        returnerPhone: foundDraft.returnerPhone || "",
        returnerEmail: foundDraft.returnerEmail || "",
        returnerCircuit: foundDraft.returnerCircuit || "",
      });
      setSubmitEmail(foundDraft.requesterEmail || "");
      setSubmitNotes(foundDraft.notes || "");

      const restored = {};
      for (const li of foundDraft.items || []) {
        const liveItem = items.find((i) => i.name === li.name);
        if (liveItem) restored[liveItem.id] = li.qty;
      }
      setSelections(restored);

      // Straight to Review & Submit — resuming a draft means they're
      // here to finish it, not to browse from scratch.
      setReviewOpen(true);

      return true;
    }

    return false;
  }

  // Staff-side: resends the exact same filler notification to one
  // volunteer — for a swap, or if the original just never arrived.
  // Adds them to the order's filler list if they weren't already on it.
  async function handleResendFillerNotice(order, volunteer) {
    if (!volunteer) return;
    const currentFillers = order.assignedFillers || [];
    if (!currentFillers.includes(volunteer.name)) {
      await updateOrder(order.id, { assignedFillers: [...currentFillers, volunteer.name] });
    }
    if (!volunteer.email) return;
    try {
      await fetch("/api/notify-filler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fillerEmails: [volunteer.email],
          requester: { name: order.requesterName, phone: order.requesterPhone },
          eventType: order.eventType,
          eventDate: order.eventDate,
          pickupDate: order.pickupDate,
          items: withCategory(order.items),
        }),
      });
    } catch (err) {
      // Non-critical — staff can just try resending again.
    }
  }

  // Staff-side: saves who's assigned to fill the order and emails each
  // of them (silently skipped server-side for anyone without an email).
  async function handleAssignFillers(order, fillerNames) {
    await updateOrder(order.id, { assignedFillers: fillerNames, status: "assigned" });
    const fillerEmails = fillerNames.map((name) => volunteers.find((v) => v.name === name)?.email).filter(Boolean);
    if (fillerEmails.length === 0) return;
    try {
      await fetch("/api/notify-filler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fillerEmails,
          requester: { name: order.requesterName, phone: order.requesterPhone },
          eventType: order.eventType,
          eventDate: order.eventDate,
          pickupDate: order.pickupDate,
          items: withCategory(order.items),
        }),
      });
    } catch (err) {
      // Assignment is already saved even if this email fails to send.
    }
  }

  // Staff-side: flips the order to "fulfilled" and emails the requester
  // (silently skipped server-side if they didn't leave an email).
  // extraEmails is an optional comma-separated string — lets whoever's
  // marking the order ready also (or instead, if they uncheck the
  // requester) send this to anyone else they choose.
  async function handleMarkOrderReady(order, pointOfContact, options = {}) {
    const { includeRequester = true, extraEmails = "" } = options;
    await updateOrder(order.id, {
      status: "fulfilled",
      pointOfContactName: pointOfContact?.name || "",
      pointOfContactPhone: pointOfContact?.phone || "",
    });
    try {
      await fetch("/api/notify-ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requesterEmail: includeRequester ? order.requesterEmail || "" : "",
          extraEmails,
          requester: { name: order.requesterName, phone: order.requesterPhone },
          items: withCategory(order.items),
          pointOfContact: { name: pointOfContact?.name || "", phone: pointOfContact?.phone || "" },
        }),
      });
    } catch (err) {
      // Status is already updated even if the email fails to send.
    }
  }

  // Staff-side: resends the exact same "ready for pickup" email to the
  // requester on a fulfilled order — for when they say they never got
  // it, or just to double check — or, with extraEmails, to anyone else
  // (an alternate pickup person, a different point of contact, etc.).
  // Reuses the point of contact already saved on the order from when
  // it was first marked ready. Returns whether it actually went out,
  // so the UI can tell the volunteer if there were no recipients at
  // all rather than just claiming success.
  async function handleResendReadyEmail(order, options = {}) {
    const { includeRequester = true, extraEmails = "" } = options;
    try {
      const res = await fetch("/api/notify-ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requesterEmail: includeRequester ? order.requesterEmail || "" : "",
          extraEmails,
          requester: { name: order.requesterName, phone: order.requesterPhone },
          items: withCategory(order.items),
          pointOfContact: { name: order.pointOfContactName || "", phone: order.pointOfContactPhone || "" },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error("notify-ready resend failed:", res.status, data);
        return { ok: false };
      }
      return { ok: true, skipped: data.skipped };
    } catch (err) {
      console.error("notify-ready resend request failed:", err);
      return { ok: false };
    }
  }

  // Staff-side (reviewer/admin): records how a "can't find" report on
  // an order's Gathering Checklist was resolved — either a substitute
  // item, or telling the requester that item won't be available — and
  // emails the requester with that update. The checklist item itself
  // stays as the filler left it (unchecked); marking it "resolved"
  // here is what lets Mark Ready proceed without that box being
  // ticked, since staff have already handled it another way.
  async function handleResolveMissingItem(order, itemName, resolution, resolvedByName) {
    const existing = order.missingItems || {};
    const entry = existing[itemName] || {};
    const updatedMissingItems = {
      ...existing,
      [itemName]: {
        ...entry,
        resolved: true,
        resolution: resolution.type,
        substituteName: resolution.substituteName || "",
        resolutionNote: resolution.note || "",
        resolvedBy: resolvedByName || "",
        resolvedAtMs: Date.now(),
      },
    };
    await updateOrder(order.id, { missingItems: updatedMissingItems });

    if (!order.requesterEmail) return { ok: true, skipped: "no-email" };
    const lineItem = (order.items || []).find((li) => li.name === itemName);
    try {
      const res = await fetch("/api/notify-item-issue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requesterEmail: order.requesterEmail,
          requester: { name: order.requesterName, phone: order.requesterPhone },
          itemName,
          qty: lineItem?.qty || "",
          resolutionType: resolution.type,
          substituteName: resolution.substituteName || "",
          note: resolution.note || "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error("notify-item-issue failed:", res.status, data);
        return { ok: false };
      }
      return { ok: true, skipped: data.skipped };
    } catch (err) {
      console.error("notify-item-issue request failed:", err);
      return { ok: false };
    }
  }

  // Staff-side: resends the original "your request has been submitted"
  // confirmation — to the requester, the returner, or both (whichever
  // the volunteer picks), plus any additional recipients typed in.
  // Useful when someone says they never got the original confirmation,
  // or staff want to loop someone else in on it.
  async function handleResendSubmittedEmail(order, { includeRequester, includeReturner, extraEmails }) {
    try {
      const res = await fetch("/api/notify-submitted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requesterEmail: includeRequester ? order.requesterEmail || "" : "",
          returnerEmail: includeReturner ? order.returnerEmail || "" : "",
          extraEmails: extraEmails || "",
          requester: { name: order.requesterName, phone: order.requesterPhone },
          returner: order.hasReturner ? { name: order.returnerName, phone: order.returnerPhone } : null,
          eventType: order.eventType,
          eventDate: order.eventDate,
          pickupDate: order.pickupDate,
          returnDate: order.returnDate,
          items: withCategory(order.items),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error("notify-submitted resend failed:", res.status, data);
        return { ok: false };
      }
      return { ok: true, skipped: data.skipped };
    } catch (err) {
      console.error("notify-submitted resend request failed:", err);
      return { ok: false };
    }
  }

  // Phase 3 complete: fired once (guarded by returnReviewStatus so a
  // reopened, already-completed scanner doesn't re-fire) when every
  // item on an order has been checked back in. Flags the order for
  // return review and emails the reviewers, mirroring the "new
  // request needs review" notice.
  async function handleReturnCompleted(order) {
    if (!order || order.returnReviewStatus) return;
    await updateOrder(order.id, { returnReviewStatus: "needs-review", returnCompletedAtMs: Date.now() });

    const reviewerEmails = reviewerIds
      .map((id) => volunteers.find((v) => v.id === id)?.email)
      .filter(Boolean)
      .join(", ");
    try {
      const res = await fetch("/api/notify-return", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewerEmail: reviewerEmails,
          requester: { name: order.requesterName, phone: order.requesterPhone },
          items: withCategory(order.items),
        }),
      });
      if (!res.ok) {
        console.error("notify-return failed:", res.status, await res.text());
      }
    } catch (err) {
      // Order is already flagged even if the review-alert email fails to send.
      console.error("notify-return request failed:", err);
    }
  }

  // Staff-side: a volunteer assigning a return action item to someone
  // on the Break/Fix & Projects dashboard — the assignment itself is
  // already saved on the order by the time this runs; this just sends
  // the volunteer their notice.
  async function handleAssignActionItem(order, actionItem, volunteer, dueDate) {
    if (!volunteer?.email) return;
    try {
      const res = await fetch("/api/notify-action-item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          volunteerEmail: volunteer.email,
          volunteerName: volunteer.name,
          requester: { name: order.requesterName, phone: order.requesterPhone },
          itemName: actionItem.itemName || "",
          type: actionItem.type,
          note: actionItem.note,
          dueDate: dueDate || "",
        }),
      });
      if (!res.ok) {
        console.error("notify-action-item failed:", res.status, await res.text());
      }
    } catch (err) {
      // Assignment is already saved even if this email fails to send.
      console.error("notify-action-item request failed:", err);
    }
  }

  // Same alert, for a standalone break/fix project (one not tied to
  // any order's return) — no requester to reference, so that part of
  // the email is just left out.
  async function handleAssignBreakfixProject(project, volunteer, dueDate) {
    if (!volunteer?.email) return;
    try {
      const res = await fetch("/api/notify-action-item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          volunteerEmail: volunteer.email,
          volunteerName: volunteer.name,
          itemName: project.title || "",
          type: "project",
          note: project.description || "",
          dueDate: dueDate || "",
        }),
      });
      if (!res.ok) {
        console.error("notify-action-item failed:", res.status, await res.text());
      }
    } catch (err) {
      console.error("notify-action-item request failed:", err);
    }
  }

  // Cancels an order exactly as-is: just flips its status to
  // "cancelled" and moves it to History. Nothing else about the order
  // changes, and live inventory is left untouched — if anything on it
  // is still checked out, that stock stays marked out until staff
  // check it in or adjust it themselves. Separate from archiving (see
  // handleArchiveOrder below): cancel means "this request never
  // should have gone through," archive means "this one's done."
  async function handleCancelOrder(order) {
    const requesterLabel = order.requesterName || "this requester";
    if (!window.confirm(`Cancel this order for ${requesterLabel}? This can't be undone.`)) {
      return;
    }
    await updateOrder(order.id, { status: "cancelled" });
  }

  // Marks an order complete and moves it to History, same as if every
  // item had been checked back in — for closing out an order by hand
  // without going through the actual check-in flow. Like cancel, this
  // makes no other changes: the order's items, notes and details all
  // stay exactly as they were, and live inventory isn't touched.
  async function handleArchiveOrder(order) {
    const requesterLabel = order.requesterName || "this requester";
    if (!window.confirm(`Archive this order for ${requesterLabel} as complete? This moves it to History.`)) {
      return;
    }
    await updateOrder(order.id, { status: "archived" });
  }

  // Staff editing an order's items: for each item whose quantity
  // changed (or that was added/removed entirely), adjusts live
  // inventory by the difference — removing or reducing an item returns
  // stock to available, adding or increasing reserves more of it —
  // then saves the order's new item list.
  async function handleUpdateOrderItems(order, newItems, newDetails) {
    const oldMap = new Map((order.items || []).map((li) => [li.name, li.qty]));
    const newMap = new Map(newItems.map((li) => [li.name, li.qty]));
    const allNames = new Set([...oldMap.keys(), ...newMap.keys()]);

    for (const name of allNames) {
      const oldQty = oldMap.get(name) || 0;
      const newQty = newMap.get(name) || 0;
      const delta = newQty - oldQty;
      if (delta === 0) continue;
      const liveItem = items.find((i) => i.name === name);
      if (liveItem) {
        // eslint-disable-next-line no-await-in-loop
        await applyCheckChange(liveItem.id, delta, "Order edited", "Order items adjusted by staff");
      }
    }

    await updateOrder(order.id, { items: newItems, ...(newDetails || {}) });
  }

  // Staff-side: brings a fully-returned (or cancelled) order back from
  // History as a brand-new active request — same requester and items
  // it opened with (staff can tweak either, above all the dates,
  // before this fires — see the edit screen in OrderHistoryPage), so a
  // repeat request doesn't have to be rebuilt from scratch. This
  // creates a genuinely NEW order: its own id, its own fresh
  // review/assignment/fulfillment cycle, and its own live inventory
  // reservation (identical to a brand-new submission — nothing's still
  // checked out for these items, since they were already returned
  // when the original landed in History). The original stays exactly
  // as it was in History, completely untouched. The new order is
  // tagged with where it came from so the requester's own order-status
  // screen (MyOrderStatus) can make that obvious to them, rather than
  // looking like a stray leftover order with someone else's old data.
  async function handleReactivateOrder(order, newItems, newDetails) {
    const requester = {
      name: newDetails.requesterName || "",
      phone: newDetails.requesterPhone || "",
      eventType: newDetails.eventType || "",
      eventDate: newDetails.eventDate || "",
      pickupDate: newDetails.pickupDate || "",
      returnDate: newDetails.returnDate || "",
      circuit: newDetails.circuit || "",
      hasReturner: Boolean(newDetails.hasReturner),
      returnerName: newDetails.returnerName || "",
      returnerPhone: newDetails.returnerPhone || "",
      returnerEmail: newDetails.returnerEmail || "",
      returnerCircuit: newDetails.returnerCircuit || "",
    };

    const id = await addOrder({
      requester,
      requesterEmail: order.requesterEmail || "",
      items: newItems,
      notes: order.notes || "",
      reactivatedFromOrderId: order.id,
      reactivatedFromLabel: order.createdAtLabel || "",
    });
    if (!id) {
      window.alert("Could not reactivate this order — check your connection and try again.");
      return;
    }

    for (const li of newItems) {
      const liveItem = items.find((i) => i.name === li.name);
      if (liveItem) {
        // eslint-disable-next-line no-await-in-loop
        await applyCheckChange(liveItem.id, li.qty, requester.name || "Reactivated order", "Reactivated from a past order");
      }
    }

    const reviewerEmails = reviewerIds
      .map((rid) => volunteers.find((v) => v.id === rid)?.email)
      .filter(Boolean)
      .join(", ");
    try {
      const res = await fetch("/api/notify-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewerEmail: reviewerEmails,
          requester: { name: requester.name, phone: requester.phone },
          eventType: requester.eventType,
          eventDate: requester.eventDate,
          items: withCategory(newItems),
        }),
      });
      if (!res.ok) console.error("notify-review failed:", res.status, await res.text());
    } catch (err) {
      console.error("notify-review request failed:", err);
    }

    try {
      const res = await fetch("/api/notify-submitted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requesterEmail: order.requesterEmail || "",
          returnerEmail: requester.hasReturner ? requester.returnerEmail : "",
          requester: { name: requester.name, phone: requester.phone },
          returner: requester.hasReturner ? { name: requester.returnerName, phone: requester.returnerPhone } : null,
          eventType: requester.eventType,
          eventDate: requester.eventDate,
          pickupDate: requester.pickupDate,
          returnDate: requester.returnDate,
          items: withCategory(newItems),
        }),
      });
      if (!res.ok) console.error("notify-submitted failed:", res.status, await res.text());
    } catch (err) {
      console.error("notify-submitted request failed:", err);
    }
  }

  // Staff moving a submitted order back to "picking" — e.g. it was
  // submitted by accident or is missing items. Its details and items
  // become an in-progress draft again (found with "Already started or
  // submitted an order?" by phone or email), so the requester can add
  // more items and submit it again. Reserved stock is released, since a
  // draft doesn't reserve anything, and the original order is archived
  // to History marked as moved back.
  async function handleMoveOrderBackToPicking(order) {
    const requesterLabel = order.requesterName || "this requester";
    if (
      !window.confirm(
        `Move this order for ${requesterLabel} back to picking?\n\n` +
          "It becomes an in-progress order again so items can be added, then it has to be submitted again " +
          "(reviews and filler assignments start over). Its reserved items are released until then."
      )
    ) {
      return;
    }
    const draftId = await saveDraft(
      null,
      {
        name: order.requesterName,
        phone: order.requesterPhone,
        eventType: order.eventType,
        eventDate: order.eventDate,
        pickupDate: order.pickupDate,
        returnDate: order.returnDate,
        circuit: order.circuit,
        hasReturner: order.hasReturner,
        returnerName: order.returnerName,
        returnerPhone: order.returnerPhone,
        returnerEmail: order.returnerEmail,
        returnerCircuit: order.returnerCircuit,
      },
      order.requesterEmail,
      order.notes,
      (order.items || []).map((li) => ({ name: li.name, qty: li.qty }))
    );
    if (!draftId) {
      window.alert("Couldn't move the order back to picking — nothing was changed. Check your connection and try again.");
      return;
    }
    for (const li of order.items || []) {
      const liveItem = items.find((i) => i.name === li.name);
      if (liveItem) {
        const stillOut = Math.min(li.qty, liveItem.out || 0);
        if (stillOut > 0) {
          // eslint-disable-next-line no-await-in-loop
          await applyCheckChange(liveItem.id, -stillOut, "Order moved back to picking", "Order moved back to picking by staff");
        }
      }
    }
    await updateOrder(order.id, { status: "cancelled", movedBackToPickingAtMs: Date.now(), movedBackToDraftId: draftId });
  }

  // Cancels an in-progress (not-yet-submitted) draft. A draft never
  // reserves live inventory — that only happens once an order is
  // actually submitted — so cancelling one is just deleting the draft
  // record itself, nothing to release back to available.
  async function handleCancelDraft(draft) {
    const requesterLabel = draft.requesterName || "this requester";
    if (!window.confirm(`Cancel this in-progress draft for ${requesterLabel}? This can't be undone.`)) {
      return;
    }
    await deleteDraft(draft.id);
  }

  // Staff adding/removing items on a draft before it's ever submitted —
  // no live inventory to reconcile here, since a draft doesn't reserve
  // anything until it becomes a real order.
  async function handleUpdateDraftItems(draft, newItems, newDetails) {
    await updateDraftItems(draft.id, { items: newItems, ...(newDetails || {}) });
  }

  // Permanently deletes an order from history. Unlike cancelling, this
  // can't be undone, so it's confirmed explicitly.
  async function handleDeleteOrder(order) {
    const requesterLabel = order.requesterName || "this requester";
    if (
      !window.confirm(
        `Permanently delete this order for ${requesterLabel}? This can't be undone — it will be removed from history entirely, not just archived.`
      )
    ) {
      return;
    }
    await deleteOrder(order.id);
  }

  if (!firebaseConfigured) {
    return (
      <div style={S.page}>
        <header style={S.header}>
          <div style={S.headerTop}>
            <div style={S.headerTitleRow}>
              <h1 style={S.h1}>Circuit / Convention Inventory</h1>
            </div>
          </div>
        </header>
        <div style={S.configWarning}>
          <strong>Firebase isn't configured yet.</strong>
          <br />
          Copy <code style={S.code}>.env.example</code> to <code style={S.code}>.env</code> and fill in your Firebase
          project's web app config (Firebase Console → Project settings → General → Your apps). See the README for
          step-by-step setup, then restart the dev server.
        </div>
      </div>
    );
  }

  return (
    <PullToRefresh>
    <div style={S.page}>
      <header ref={headerRef} style={S.header}>
        <div style={S.headerTop}>
          <div style={S.headerTitleRow}>
            <h1 style={S.h1}>Circuit / Convention Inventory</h1>
            <SyncDot status={syncStatus} />
          </div>
          <div style={S.h2}>Equipment check-in / check-out tracker</div>
          <div style={S.navTabs}>
            <button style={{ ...S.navTab, ...(tab === "inventory" ? S.navTabActive : {}) }} onClick={() => setTab("inventory")}>
              Inventory
            </button>
            <button style={{ ...S.navTab, ...(tab === "admin" ? S.navTabActive : {}) }} onClick={() => setTab("admin")}>
              Admin
            </button>
          </div>
        </div>
      </header>

      <main style={S.main}>
        {tab === "admin" ? (
          <AdminHub
            items={items}
            orders={orders}
            drafts={drafts}
            headerHeight={headerHeight}
            addItem={addItem}
            updateItem={updateItem}
            deleteItem={deleteItem}
            seedIfEmpty={seedIfEmpty}
            syncStatus={syncStatus}
            onMarkReady={handleMarkOrderReady}
            onAssignFillers={handleAssignFillers}
            onResendFillerNotice={handleResendFillerNotice}
            onResendReadyEmail={handleResendReadyEmail}
            onResendSubmittedEmail={handleResendSubmittedEmail}
            onCancelOrder={handleCancelOrder}
            onArchiveOrder={handleArchiveOrder}
            onMoveBackToPicking={handleMoveOrderBackToPicking}
            onUpdateOrderItems={handleUpdateOrderItems}
            onCancelDraft={handleCancelDraft}
            onUpdateDraftItems={handleUpdateDraftItems}
            onDeleteOrder={handleDeleteOrder}
            onReactivateOrder={handleReactivateOrder}
            volunteers={volunteers}
            volunteersReady={volunteersReady}
            breakfixItems={breakfixItems}
            reviewerIds={reviewerIds}
            onAddVolunteer={addVolunteer}
            onUpdateVolunteer={updateVolunteer}
            onDeleteVolunteer={deleteVolunteer}
            onResetVolunteerPassword={resetVolunteerPassword}
            onSetVolunteerPassword={setVolunteerPassword}
            onSaveReviewerIds={saveReviewerIds}
            onUpdateOrder={updateOrder}
            onResolveMissingItem={handleResolveMissingItem}
            onAssignActionItem={handleAssignActionItem}
            onAddBreakfixProject={addBreakfixProject}
            onUpdateBreakfixProject={updateBreakfixProject}
            onAssignBreakfixProject={handleAssignBreakfixProject}
            resetToken={resetToken}
          />
        ) : myOrderPhase !== "none" ? (
          <MyOrderStatus
            order={myOrder}
            lineItems={myLineItems}
            phase={myOrderPhase}
            onScanCheckIn={() => setCheckInScanOpen(true)}
            onManualCheckIn={() => setManualCheckInOpen(true)}
            onNotMyOrder={handleNotMyOrder}
          />
        ) : reviewOpen ? (
          <OrderReviewPage
            requester={requester}
            checkedOutItems={checkedOutItems}
            email={submitEmail}
            setEmail={setSubmitEmail}
            notes={submitNotes}
            setNotes={setSubmitNotes}
            onOrderCreated={handleOrderCreated}
            onBack={() => setReviewOpen(false)}
          />
        ) : (
          <>
            <FindOrderForm onFind={handleFindOrder} />
            <RequesterForm requester={requester} setRequester={setRequester} />
            <SelectedItemsList items={checkedOutItems} onRemove={handleRemoveFromOrder} />
            <div
              style={{
                position: "sticky",
                top: headerHeight,
                zIndex: 40,
                background: "#f4f5f7",
                paddingTop: 6,
                transform: "translateZ(0)",
                WebkitTransform: "translateZ(0)",
              }}
            >
              <div style={S.toolbar}>
                <div style={S.searchWrap}>
                  <Icon.search />
                  <input style={S.searchInput} placeholder="Search items…" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
              </div>
              <div style={S.catTabs}>
                {categories.map((c) => (
                  <button
                    key={c}
                    onClick={() => setActiveCat(c)}
                    style={{
                      ...S.catTab,
                      ...(activeCat === c ? S.catTabActive : {}),
                      ...(c !== "All" ? { borderBottom: `3px solid ${CAT_COLORS[c] || "#999"}` } : {}),
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div style={S.grid}>
              {filteredItems.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  selectedQty={selections[item.id] || 0}
                  onCheckOut={(qty) =>
                    setSelections((prev) => {
                      const current = prev[item.id] || 0;
                      // Never let repeated clicks push the total past what's
                      // actually on hand for this item.
                      const capped = Math.min(current + qty, item.total);
                      return { ...prev, [item.id]: capped };
                    })
                  }
                  onShowQr={() => setQrItem(item)}
                />
              ))}
              {filteredItems.length === 0 && <div style={S.emptyState}>No items match your search.</div>}
            </div>
            <section style={S.card}>
              <h2 style={S.cardTitle}>Notes for This Request</h2>
              <p style={S.tinyMuted}>
                Anything the reviewer should know — special instructions, timing, damaged items you're aware
                of, etc. This travels with your request and the reviewer will see it.
              </p>
              <textarea
                style={S.textarea}
                rows={3}
                value={submitNotes}
                onChange={(e) => setSubmitNotes(e.target.value)}
                placeholder="Optional notes for this request…"
              />
            </section>
          </>
        )}
      </main>

      {tab === "inventory" && myOrderPhase === "none" && !reviewOpen && (
        <>
          {/* Save and "Review & Submit" both float in the lower-right
              corner, stacked with real space between them (Save above,
              Review & Submit below) so neither gets tapped by mistake
              while still both being reachable with one thumb. */}
          <div style={{ ...S.fabCorner, right: 16, alignItems: "flex-end" }}>
            {!contactInfoComplete && <div style={S.fabHint}>Fill out all Request Details fields to save</div>}
            <button
              style={{ ...S.fabSubmit, ...(contactInfoComplete ? {} : S.fabSubmitOff) }}
              onClick={handleSaveDraft}
              disabled={!contactInfoComplete}
              title={contactInfoComplete ? undefined : "Fill out every field in Request Details before saving"}
            >
              <Icon.bell />
              <span>Save</span>
              {checkedOutItems.length > 0 && <span style={S.fabBadge}>{checkedOutItems.length}</span>}
            </button>
            {checkedOutItems.length > 0 && (
              <button style={S.fabReview} onClick={() => setReviewOpen(true)}>
                Review &amp; Submit
              </button>
            )}
          </div>
        </>
      )}

      {saveConfirm && (
        <Modal onClose={() => setSaveConfirm(null)} title="Saved">
          <div style={S.successBox}>
            <div style={S.successCheck}>
              <Icon.check size={28} />
            </div>
            <div style={S.successTitle}>Saved!</div>
            <div style={S.tinyMuted}>
              Your progress is safely saved. Come back anytime and use "Already submitted an order?" with{" "}
              {saveConfirm.phone ? <strong>{saveConfirm.phone}</strong> : "your phone number"} to pick up right
              where you left off.
            </div>
            <button style={{ ...S.primaryBtn, marginTop: 16 }} onClick={() => setSaveConfirm(null)}>
              Okay
            </button>
          </div>
        </Modal>
      )}

      {checkInScanOpen && myOrder && (
        <CheckInScanModal
          order={myOrder}
          lineItems={myLineItems}
          items={items}
          onResolveAction={(id, delta, note) => applyCheckChange(id, delta, requester.name, note)}
          onUpdateOrder={updateOrder}
          onReturnCompleted={handleReturnCompleted}
          onClose={() => setCheckInScanOpen(false)}
        />
      )}
      {manualCheckInOpen && myOrder && (
        <ManualCheckInModal
          order={myOrder}
          lineItems={myLineItems}
          items={items}
          onResolveAction={(id, delta, note) => applyCheckChange(id, delta, requester.name, note)}
          onUpdateOrder={updateOrder}
          onReturnCompleted={handleReturnCompleted}
          onClose={() => setManualCheckInOpen(false)}
        />
      )}
      {qrItem && <QrModal item={qrItem} onClose={() => setQrItem(null)} />}
    </div>
    </PullToRefresh>
  );
}

function SyncDot({ status }) {
  const color = status === "green" ? "#2ecc71" : status === "yellow" ? "#f1c40f" : "#e74c3c";
  const label = status === "green" ? "Synced" : status === "yellow" ? "Syncing…" : "Sync error";
  return (
    <div style={S.syncWrap} title={label}>
      <span style={{ ...S.syncDot, background: color }} />
    </div>
  );
}
