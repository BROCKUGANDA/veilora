"use client";

import { useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, fmtDateTime } from "@/lib/format";
import { Badge, Card, EncCell, Field, Modal, PageHead, SimBadge, Empty } from "@/components/ui";
import { IconProcurement, IconLock, IconEyeOff, IconAuthorization, IconProof, IconAlert } from "@/components/Icons";

export default function ProcurementPage() {
  const { state, actions, currentUser } = useWorkspace();
  const rfq = state.rfqs[0];
  const [bidOpen, setBidOpen] = useState(false);
  const [vendorName, setVendorName] = useState("");
  const [amount, setAmount] = useState(42000);
  const [evaluating, setEvaluating] = useState(false);
  const [denied, setDenied] = useState(false);

  const isEvaluator = rfq.evaluators.includes(currentUser.id);
  const winning = rfq.award ? rfq.bids.find((b) => b.id === rfq.award!.bidId) : undefined;

  return (
    <div className="page">
      <PageHead
        title="Veil Procurement"
        sub="Sealed commercial offers, encrypted evaluation against published criteria and authorized outcome disclosure."
        badge={<Badge variant="encrypted"><IconLock size={11} /> offers sealed</Badge>}
        actions={
          <>
            <button className="btn ghost sm" onClick={() => setBidOpen(true)}><IconLock size={13} /> Submit sealed offer</button>
            {rfq.status === "open" ? (
              <button className="btn primary sm" onClick={() => actions.beginEvaluation(rfq.id)}>Open evaluation window</button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-aside">
        <div className="stack-4">
          <Card title={rfq.title} subtitle={`Status: ${rfq.status.toUpperCase()} · closes ${fmtDateTime(rfq.closesAt)}`} accent>
            <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: "0 0 12px" }}>{rfq.description}</p>
            <div className="row-wrap" style={{ gap: 8 }}>
              {rfq.criteria.map((c, i) => <span key={i} className="tag">{c}</span>)}
            </div>
          </Card>

          <Card
            title="Sealed offers"
            subtitle="Amounts exist only as encrypted references until authorized evaluation and policy disclosure"
            actions={<Badge variant="default">{rfq.bids.length} offers</Badge>}
          >
            {rfq.bids.length === 0 ? (
              <Empty icon={<IconProcurement size={20} />} title="No sealed offers yet" body="Vendors submit through the sealed offer workflow." />
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="tbl">
                  <thead><tr><th>Vendor</th><th>Encrypted offer</th><th>Submitted</th><th>Validity</th><th>Sealed amount</th></tr></thead>
                  <tbody>
                    {rfq.bids.map((b) => {
                      const isWinner = rfq.award?.bidId === b.id;
                      const disclosed = rfq.status === "disclosed" && isWinner;
                      return (
                        <tr key={b.id}>
                          <td style={{ fontWeight: 600 }}>
                            {b.vendorName}
                            {isWinner ? <div className="mt-2"><Badge variant="verified">AWARDED</Badge></div> : null}
                          </td>
                          <td><EncCell encRef={b.encRef} /></td>
                          <td style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{fmtDateTime(b.submittedAt)}</td>
                          <td><Badge variant={b.valid ? "verified" : "critical"}>{b.valid ? "valid" : "invalid"}</Badge></td>
                          <td className="num">
                            {disclosed ? (
                              <span className="row" style={{ gap: 6 }}>{fmtUsd(b.amountUsd)} <SimBadge /></span>
                            ) : evaluating && isEvaluator ? (
                              <span className="row" style={{ gap: 6 }}>{fmtUsd(b.amountUsd)} <Badge variant="warning">evaluator view</Badge></span>
                            ) : (
                              <span style={{ color: "var(--text-faint)" }}>sealed</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="row-wrap mt-3" style={{ gap: 8 }}>
              <button
                className="btn sm ghost"
                onClick={() => { if (isEvaluator) { setEvaluating(true); } else { setDenied(true); } }}
              >
                <IconEyeOff size={13} /> Access sealed amounts as authorized evaluator
              </button>
              {rfq.status === "evaluating" && !rfq.award ? (
                <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Select an award below once evaluation criteria are applied.</span>
              ) : null}
              {rfq.status === "awarded" ? (
                <button className="btn sm primary" onClick={() => actions.discloseOutcome(rfq.id)}>Disclose outcome per policy</button>
              ) : null}
            </div>
            {denied ? (
              <div className="row mt-2" style={{ gap: 8, border: "1px solid rgba(240,97,109,0.5)", background: "rgba(240,97,109,0.08)", borderRadius: "var(--r-md)", padding: "10px 12px" }}>
                <IconAlert size={15} style={{ color: "var(--critical)", flex: "none" }} />
                <span style={{ fontSize: 12, color: "var(--critical)" }}>
                  Access denied — {currentUser.role} is not an authorized evaluator for this request. The attempt was recorded to the audit trail.
                </span>
              </div>
            ) : null}
            {rfq.award ? (
              <div className="row mt-3" style={{ gap: 8, border: "1px solid var(--border-verified)", background: "rgba(64,217,177,0.06)", borderRadius: "var(--r-md)", padding: "10px 12px" }}>
                <IconAuthorization size={15} style={{ color: "var(--verified)", flex: "none" }} />
                <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Award authorized: <strong>{rfq.award.vendorName}</strong>
                  {rfq.disclosed ? <> · disclosed value {fmtUsd(rfq.disclosed.amountUsd)} at {fmtDateTime(rfq.disclosed.at)} — losing offers remain sealed permanently.</> : <> · commercial value remains sealed pending policy disclosure.</>}
                </span>
              </div>
            ) : null}
          </Card>

          {rfq.award && rfq.status === "evaluating" ? (
            <Card title="Award authorization" subtitle="Select the winning offer — recorded against published criteria">
              <div className="stack-2">
                {rfq.bids.map((b) => (
                  <div key={b.id} className="spread" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5 }}>{b.vendorName}</span>
                    <button className="btn sm primary" onClick={() => actions.awardBid(rfq.id, b.id)}>Authorize award</button>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          <Card title="Auditable procurement record" subtitle="The organization retains evidence independent of vendor identities">
            <div className="stack-2" style={{ fontSize: 12 }}>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Request</span><span className="mono" style={{ fontSize: 11.5 }}>{rfq.id}</span></div>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Sealed offers received</span><span className="num">{rfq.bids.length}</span></div>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Evaluation window</span><Badge variant={rfq.status === "open" ? "default" : "info"}>{rfq.status === "open" ? "closed" : "recorded"}</Badge></div>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Evaluators (authorized)</span><span className="num">{rfq.evaluators.length}</span></div>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Outcome disclosure</span><Badge variant={rfq.disclosed ? "verified" : "warning"}>{rfq.disclosed ? "published" : "pending"}</Badge></div>
              <div className="spread"><span style={{ color: "var(--text-muted)" }}>Evidence chain</span><span className="row" style={{ gap: 6 }}><IconProof size={13} style={{ color: "var(--verified)" }} /> sealed to audit registry</span></div>
            </div>
          </Card>
        </div>

        <div className="stack-4">
          <Card title="Honesty boundary" subtitle="What 'sealed' means here">
            <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              In this sandbox, sealed amounts are AES-GCM encrypted at submission and hidden behind evaluator
              permissions. In production, evaluation comparisons execute as <strong>FHE operations on encrypted offers</strong>
              (VeilProcurementManager) so no evaluator sees a losing number unless policy allows. VEILORA never represents
              an ordinary database-hidden value as cryptographically confidential — the ledger states exactly which is which.
            </div>
          </Card>
          <Card title="Vendors" subtitle="Registered counterparties">
            <div className="stack-2">
              {state.vendors.map((v) => (
                <div key={v.id} className="spread">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{v.name}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{v.category}</div>
                  </div>
                  <Badge variant="public">registered</Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <Modal open={bidOpen} onClose={() => setBidOpen(false)} title="Submit sealed commercial offer" subtitle="Encrypted client-side at submission; hidden until authorized evaluation">
        <div className="stack-3">
          <Field label="Vendor name"><input className="input" value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="Vendor legal name" /></Field>
          <Field label="Fixed price (USD)"><input className="input num" type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
          <button className="btn primary" disabled={!vendorName || amount <= 0} onClick={() => { actions.submitBid(rfq.id, vendorName, amount); setVendorName(""); setBidOpen(false); }}>
            Seal and submit offer
          </button>
        </div>
      </Modal>

    </div>
  );
}
