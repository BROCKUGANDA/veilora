/* Procurement slice: sealed bids, evaluation window, award, outcome disclosure, evaluator denial audit. */
import type { ActionCtx } from "../context";
import { nowIso, rid } from "../context";
import type { Actions } from "../types";
import { encryptValue } from "../../simcrypto";
import { validateAmount, validateText } from "../../hardening";

export function createProcurementActions(ctx: ActionCtx): Pick<Actions,
  "submitBid" | "createRfq" | "beginEvaluation" | "awardBid" | "discloseOutcome" | "auditEvaluatorDenial"
> {
  const submitBid: Actions["submitBid"] = async (rfqId, vendorName, amountUsd) => {
    if (!ctx.requirePerm("act:procurement.evaluate")) return;
    if (!ctx.guard()) return;
    if (!ctx.inflight.begin(`bid-${rfqId}`)) {
      ctx.toast({ kind: "warning", title: "Hold on", body: "A bid is already being sealed for this RFP." });
      return;
    }
    try {
      const rfq = ctx.getState().rfqs.find((r) => r.id === rfqId);
      if (!rfq) return;
      if (rfq.status !== "open") {
        ctx.toast({ kind: "critical", title: "Bidding closed", body: `This RFP is ${rfq.status} — new sealed offers are no longer accepted.` });
        return;
      }
      if (rfq.closesAt && Date.now() > new Date(rfq.closesAt).getTime()) {
        ctx.toast({ kind: "critical", title: "Window elapsed", body: "The sealed-bid window has closed." });
        return;
      }
      const vVendor = validateText(vendorName, "Vendor name", { min: 2, max: 80 });
      if (!vVendor.ok) { ctx.toast({ kind: "critical", title: "Bid rejected", body: vVendor.error }); return; }
      if (rfq.bids.some((b) => b.vendorName.toLowerCase() === vendorName.trim().toLowerCase())) {
        ctx.toast({ kind: "warning", title: "Duplicate offer", body: `${vendorName.trim()} already submitted a sealed offer for this RFP.` });
        return;
      }
      const vAmt = validateAmount(amountUsd, "Bid amount");
      if (!vAmt.ok) { ctx.toast({ kind: "critical", title: "Bid rejected", body: vAmt.error }); return; }
      const ev = await encryptValue(String(amountUsd));
      if (ctx.getState().emergencyPaused) {
        ctx.toast({ kind: "warning", title: "Operations paused", body: "Emergency pause engaged before the bid was sealed." });
        return;
      }
      ctx.commit((p) => ({
        ...p,
        rfqs: p.rfqs.map((r) => (r.id === rfqId ? {
          ...r,
          bids: [...r.bids, { id: rid("sb"), vendorId: rid("v"), vendorName: vendorName.trim(), encRef: ev.encRef, amountUsd, submittedAt: nowIso(), valid: true }],
        } : r)),
      }));
      ctx.audit("procurement", vendorName.trim(), "bid.sealed", `Sealed offer submitted (${ev.encRef}) — stored as simulated ciphertext reference.`, "ENCRYPTED", rfqId);
      ctx.toast({ kind: "success", title: "Offer sealed", body: "Encrypted at submission. Amounts stay hidden until authorized evaluation." });
    } finally {
      ctx.inflight.end(`bid-${rfqId}`);
    }
  };

  const createRfq: Actions["createRfq"] = (r) => {
    if (!ctx.requirePerm("act:procurement.evaluate")) return "";
    if (!ctx.guard()) return "";
    const vTitle = validateText(r.title, "RFP title", { min: 3, max: 120 });
    if (!vTitle.ok) { ctx.toast({ kind: "critical", title: "RFP not created", body: vTitle.error }); return ""; }
    const days = Math.max(1, Math.min(90, Number.isFinite(r.closesInDays) ? Math.floor(r.closesInDays) : 14));
    const u = ctx.currentUser();
    const id = rid("rfq");
    ctx.commit((p) => ({
      ...p,
      rfqs: [{
        id, title: r.title.trim(), description: r.description, status: "open",
        closesAt: new Date(Date.now() + days * 864e5).toISOString(), bids: [],
        criteria: r.criteria.length > 0 ? r.criteria : ["Price", "Delivery time", "Quality"],
        evaluators: [u.name],
      }, ...p.rfqs],
    }));
    ctx.audit("procurement", u.name, "rfq.created", `${r.title.trim()} opened for sealed bids — closes in ${days} day(s).`, "PUBLIC", id);
    ctx.notify("RFP opened", `${r.title.trim()} is accepting sealed bids.`, "info");
    ctx.toast({ kind: "success", title: "RFP created", body: "Sealed-bid window is open. Countdown started." });
    return id;
  };

  const beginEvaluation: Actions["beginEvaluation"] = (rfqId) => {
    if (!ctx.requirePerm("act:procurement.evaluate")) return;
    if (!ctx.guard()) return;
    const rfq = ctx.getState().rfqs.find((r) => r.id === rfqId);
    if (!rfq) return;
    if (rfq.status !== "open") {
      ctx.toast({ kind: "warning", title: "Evaluation blocked", body: `This RFP is already ${rfq.status}.` });
      return;
    }
    if (rfq.bids.length === 0) {
      ctx.toast({ kind: "warning", title: "Evaluation blocked", body: "No sealed offers have been submitted." });
      return;
    }
    ctx.commit((p) => ({ ...p, rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "evaluating" } : r)) }));
    ctx.audit("procurement", ctx.currentUser().name, "evaluation.begun", "Sealed evaluation window opened for authorized evaluators only.", "RESTRICTED", rfqId);
    ctx.toast({ kind: "info", title: "Evaluation window open", body: "Only authorized evaluators can access sealed amounts." });
  };

  const awardBid: Actions["awardBid"] = (rfqId, bidId) => {
    if (!ctx.requirePerm("act:procurement.award")) return;
    if (!ctx.guard()) return;
    const rfq = ctx.getState().rfqs.find((r) => r.id === rfqId);
    const bid = rfq?.bids.find((b) => b.id === bidId);
    if (!rfq || !bid) return;
    if (rfq.status !== "evaluating") {
      ctx.toast({ kind: "warning", title: "Award blocked", body: "Open the evaluation window before awarding." });
      return;
    }
    ctx.commit((p) => ({
      ...p,
      rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "awarded", award: { vendorId: bid.vendorId, vendorName: bid.vendorName, bidId } } : r)),
    }));
    ctx.audit("procurement", ctx.currentUser().name, "award.selected", `${bid.vendorName} selected against published criteria; commercial value still sealed pending disclosure policy.`, "RESTRICTED", rfqId);
    ctx.toast({ kind: "success", title: "Award authorized", body: `${bid.vendorName} selected. Outcome disclosure pending.` });
  };

  const discloseOutcome: Actions["discloseOutcome"] = (rfqId) => {
    if (!ctx.requirePerm("act:procurement.award")) return;
    if (!ctx.guard()) return;
    const rfq = ctx.getState().rfqs.find((r) => r.id === rfqId);
    if (!rfq?.award) {
      ctx.toast({ kind: "warning", title: "Nothing to disclose", body: "Award a vendor first — disclosure follows the award." });
      return;
    }
    const bid = rfq.bids.find((b) => b.id === rfq.award!.bidId);
    ctx.commit((p) => ({
      ...p,
      rfqs: p.rfqs.map((r) => (r.id === rfqId ? { ...r, status: "disclosed", disclosed: { amountUsd: bid?.amountUsd ?? 0, at: nowIso() } } : r)),
    }));
    ctx.audit("procurement", ctx.currentUser().name, "outcome.disclosed", `Award disclosed per policy: ${rfq.award.vendorName}. Losing offers remain sealed.`, "PUBLIC", rfqId);
    ctx.toast({ kind: "success", title: "Outcome disclosed", body: "Only the award is public; losing sealed offers stay encrypted." });
  };

  const auditEvaluatorDenial: Actions["auditEvaluatorDenial"] = (rfqId) => {
    const u = ctx.currentUser();
    ctx.audit("procurement", u.name, "procurement.evaluator_access_denied", `Unauthorized evaluator access attempt on RFQ ${rfqId} by ${u.name} (${u.role}) — sealed values not disclosed.`, "RESTRICTED", rfqId);
    ctx.toast({ kind: "critical", title: "Evaluator access denied", body: "Sealed bid values are restricted to authorized evaluators. Incident recorded." });
  };

  return { submitBid, createRfq, beginEvaluation, awardBid, discloseOutcome, auditEvaluatorDenial };
}
