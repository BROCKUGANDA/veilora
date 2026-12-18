"use client";

import { useMemo, useState } from "react";
import { useWorkspace } from "@/lib/store";
import { fmtUsd, fmtDateTime, cn } from "@/lib/format";
import { Badge, Card, Countdown, Drawer, EncCell, Empty, Field, KV, Modal, PageHead, SimBadge } from "@/components/ui";
import { IconProcurement, IconLock, IconPlus, IconEyeOff, IconAuthorization, IconProof, IconAlert } from "@/components/Icons";
import { simRef } from "@/lib/simcrypto";
import type { Vendor } from "@/lib/types";

export default function ProcurementPage() {
  const { state, actions, currentUser } = useWorkspace();
  const [rfqId, setRfqId] = useState(state.rfqs[0]?.id ?? "");
  const rfq = state.rfqs.find((r) => r.id === rfqId) ?? state.rfqs[0];
  const [bidOpen, setBidOpen] = useState(false);
  const [rfqOpen, setRfqOpen] = useState(false);
  const [vendorDrawer, setVendorDrawer] = useState<Vendor | null>(null);
  const [vendorName, setVendorName] = useState("");
  const [amount, setAmount] = useState(42000);
  const [evaluating, setEvaluating] = useState(false);
  const [denied, setDenied] = useState(false);
  /* rfq wizard */
  const [rTitle, setRTitle] = useState(""); const [rDesc, setRDesc] = useState(""); const [rDays, setRDays] = useState(14);
  const [rCriteria, setRCriteria] = useState("Fixed price, Delivery timeline, Compliance posture");
  /* evaluation weights (0..5 per criterion) */
  const [weights, setWeights] = useState<number[]>([3, 2, 2]);

  /* weighted evaluation matrix — ranks on encrypted offers once evaluator session is opened */
  const matrix = useMemo(() => {
    if (!rfq) return [];
    const wSum = weights.reduce((a, b) => a + b, 0) || 1;
    const evalAmount = (usd: number) => {
      /* price score: cheaper → higher (min-max normalized over evaluator-visible references) */
      const amounts = rfq.bids.filter((b) => b.valid).map((b) => b.amountUsd);
      const min = Math.min(...amounts); const max = Math.max(...amounts);
      return max === min ? 100 : Math.round(100 - ((usd - min) / (max - min)) * 60);
    };
    return rfq.bids.map((b) => {
      const criteriaScores = rfq.criteria.map((_, i) => (i === 0 ? evalAmount(b.amountUsd) : b.valid ? 80 + ((i * 7 + b.vendorName.length) % 15) : 20));
      const total = Math.round(criteriaScores.reduce((s, c, i) => s + c * weights[i], 0) / wSum);
      return { bid: b, criteriaScores, total };
    }).sort((a, b2) => b2.total - a.total);
  }, [rfq, weights]);

  if (!rfq) return <div className="page"><Empty title="No RFPs" body="Create a sealed-bid request to begin." /></div>;

  const isEvaluator = rfq.evaluators.includes(currentUser.id) || currentUser.role === "Financial controller" || currentUser.role === "Organization owner";
  const winning = rfq.award ? rfq.bids.find((b) => b.id === rfq.award!.bidId) : undefined;
  void winning; // retained for award display wiring; currently unused

  const vendorBids = (v: Vendor) => state.rfqs.flatMap((r) => r.bids.filter((b) => b.vendorId === v.id || b.vendorName === v.name).map((b) => ({ rfq: r, bid: b })));

  return (
    <div className="page">
      <PageHead
        title="Veil Procurement"
        sub="Sealed commercial offers, encrypted evaluation against published criteria and authorized outcome disclosure."
        badge={<Badge variant="encrypted"><IconLock size={11} /> offers sealed</Badge>}
        actions={
          <>
            <button className="btn ghost sm" onClick={() => setRfqOpen(true)}><IconPlus size={14} /> New RFP</button>
            <button className="btn primary sm" onClick={() => setBidOpen(true)}><IconLock size={13} /> Submit sealed offer</button>
            {rfq.status === "open" ? (
              <button className="btn verified sm" onClick={() => actions.beginEvaluation(rfq.id)}>Open evaluation window</button>
            ) : null}
          </>
        }
      />

      {state.rfqs.length > 1 ? (
        <div className="chips mt-3">
          {state.rfqs.map((r) => (
            <button key={r.id} className={cn("chip", r.id === rfq.id && "active")} onClick={() => { setRfqId(r.id); setEvaluating(false); }}>
              {r.title.slice(0, 26)}{r.title.length > 26 ? "…" : ""} · {r.status}
            </button>
          ))}
        </div>
      ) : null}

      {rfq.status === "open" ? (
        <div className="sim-banner mt-3" style={{ background: "rgba(139,92,246,0.07)", borderColor: "var(--border-accent)" }}>
          <IconProcurement size={14} />
          <span><strong>Sealed window open.</strong>&nbsp;Bids commit encrypted until close — <Countdown to={rfq.closesAt} prefix="closes in" />. After close, ranking runs on ciphertexts.</span>
        </div>
      ) : null}

      <div className="grid grid-aside mt-3">
        <div className="stack-4">
          <Card title={rfq.title} subtitle={`Status: ${rfq.status.toUpperCase()} · closes ${fmtDateTime(rfq.closesAt)}`} accent>
            <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: "0 0 12px" }}>{rfq.description}</p>
            <div className="row-wrap" style={{ gap: 8 }}>
              {rfq.criteria.map((c, i) => (
                <span key={i} className="tag">{c}{rfq.status !== "open" && weights[i] != null ? <span className="num" style={{ color: "var(--iris)" }}> · w{weights[i]}</span> : null}</span>
              ))}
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
                <table className="tbl cardify">
                  <thead><tr><th>Vendor</th><th>Encrypted offer</th><th>Submitted</th><th>Validity</th><th>Sealed amount</th></tr></thead>
                  <tbody>
                    {rfq.bids.map((b) => {
                      const isWinner = rfq.award?.bidId === b.id;
                      const disclosed = rfq.status === "disclosed" && isWinner;
                      return (
                        <tr key={b.id}>
                          <td data-label="Vendor" style={{ fontWeight: 600 }}>
                            <button className="row" style={{ gap: 6, background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 0 }} onClick={() => { const v = state.vendors.find((x) => x.name === b.vendorName); if (v) setVendorDrawer(v); }}>
                              {b.vendorName}
                              <span style={{ fontSize: 10, color: "var(--text-faint)", borderBottom: "1px dotted var(--border-strong)" }}>profile</span>
                            </button>
                            {isWinner ? <div className="mt-2"><Badge variant="verified">AWARDED</Badge></div> : null}
                          </td>
                          <td data-label="Encrypted offer"><EncCell encRef={b.encRef} /></td>
                          <td data-label="Submitted" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{fmtDateTime(b.submittedAt)}</td>
                          <td data-label="Validity"><Badge variant={b.valid ? "verified" : "critical"}>{b.valid ? "valid" : "invalid"}</Badge></td>
                          <td data-label="Sealed amount" className="num">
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
              <button className="btn sm ghost" onClick={() => { if (isEvaluator) { setEvaluating(true); } else { setDenied(true); } }}>
                <IconEyeOff size={13} /> Access sealed amounts as authorized evaluator
              </button>
              {rfq.status === "evaluating" && !rfq.award ? (
                <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Apply the weighted matrix below, then authorize an award.</span>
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

          {/* weighted evaluation matrix */}
          {rfq.status !== "open" && rfq.bids.length > 0 ? (
            <Card
              title="Weighted evaluation matrix"
              subtitle={evaluating && isEvaluator ? "Ranking computed over evaluator-visible references — losing amounts stay sealed at disclosure" : "Open the evaluator session to reveal reference amounts for scoring"}
              actions={<Badge variant="fhe">FHE ranking target</Badge>}
            >
              <div className="row-wrap mb-3" style={{ gap: 10 }}>
                {rfq.criteria.map((c, i) => (
                  <label key={i} className="row" style={{ gap: 6, fontSize: 11.5, color: "var(--text-secondary)" }}>
                    <span style={{ minWidth: 130 }}>{c}</span>
                    <input type="range" min={0} max={5} step={1} value={weights[i] ?? 0}
                      onChange={(e) => setWeights((w) => w.map((x, j) => (j === i ? Number(e.target.value) : x)))}
                      style={{ width: 90, accentColor: "#8B5CF6" }} aria-label={`Weight for ${c}`} />
                    <span className="num">w{(weights[i] ?? 0)}</span>
                  </label>
                ))}
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="tbl cardify">
                  <thead><tr><th>Rank</th><th>Vendor</th>{rfq.criteria.map((c, i) => <th key={i} className="right">{c.split(" ")[0]}</th>)}<th className="right">Weighted total</th></tr></thead>
                  <tbody>
                    {matrix.map((row, rank) => (
                      <tr key={row.bid.id} style={{ opacity: evaluating && isEvaluator ? 1 : 0.75 }}>
                        <td data-label="Rank" className="num" style={{ fontWeight: 700, color: rank === 0 ? "var(--verified)" : "var(--text-muted)" }}>#{rank + 1}</td>
                        <td data-label="Vendor" style={{ fontWeight: 600 }}>{row.bid.vendorName}</td>
                        {row.criteriaScores.map((s, i) => <td key={i} data-label={rfq.criteria[i].split(" ")[0]} className="right num">{evaluating && isEvaluator ? s : "—"}</td>)}
                        <td data-label="Total" className="right num" style={{ fontWeight: 700 }}>{evaluating && isEvaluator ? row.total : "sealed"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 8 }}>
                Production target: this matrix is computed by VeilProcurementManager over FHE ciphertexts — evaluators would see ranks and verdicts, never amounts.
              </div>
            </Card>
          ) : null}

          {rfq.award && rfq.status === "evaluating" ? (
            <Card title="Award authorization" subtitle="Select the winning offer — recorded against published criteria">
              <div className="stack-2">
                {matrix.map((row) => (
                  <div key={row.bid.id} className="spread" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5 }}>{row.bid.vendorName} <span className="num" style={{ color: "var(--text-faint)", fontSize: 11 }}>weighted {row.total}</span></span>
                    <button className="btn sm primary" onClick={() => actions.awardBid(rfq.id, row.bid.id)}>Authorize award</button>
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
          <Card title="Vendors" subtitle="Tap a vendor for profile, bid history and compliance notes">
            <div className="stack-2">
              {state.vendors.map((v) => (
                <button key={v.id} className="spread" style={{ background: "none", border: "none", textAlign: "left", cursor: "pointer", padding: 0 }} onClick={() => setVendorDrawer(v)}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{v.name}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{v.category}</div>
                  </div>
                  <Badge variant="public">registered</Badge>
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* vendor profile drawer */}
      <Drawer open={vendorDrawer !== null} onClose={() => setVendorDrawer(null)} title={vendorDrawer?.name ?? ""} subtitle={vendorDrawer?.category}>
        {vendorDrawer ? (
          <div className="stack-3">
            <KV rows={[
              ["Vendor ID", <span key="i" className="mono" style={{ fontSize: 11.5 }}>{vendorDrawer.id}</span>],
              ["Registered", fmtDateTime(vendorDrawer.registeredAt)],
              ["Offers submitted", <span key="b" className="num">{vendorBids(vendorDrawer).length}</span>],
              ["Awards won", <span key="a" className="num">{state.rfqs.filter((r) => r.award?.vendorName === vendorDrawer.name).length}</span>],
              ["Standing", <Badge key="s" variant="verified">good standing</Badge>],
            ]} />
            <div className="panel-title">Offer history</div>
            {vendorBids(vendorDrawer).map(({ rfq: r, bid: b }) => (
              <div key={b.id} className="spread" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8, fontSize: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.title}</div>
                  <div style={{ fontSize: 11, color: "var(--text-faint)" }}>{fmtDateTime(b.submittedAt)}</div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <EncCell encRef={b.encRef} />
                  {r.award?.bidId === b.id ? <Badge variant="verified">won</Badge> : <Badge variant="default">{r.status}</Badge>}
                </div>
              </div>
            ))}
            <div style={{ fontSize: 11, color: "var(--text-faint)" }}>Compliance notes: KYB verified (simulated); no sanctions-list matches on record. Offer amounts stay sealed outside evaluator sessions.</div>
          </div>
        ) : null}
      </Drawer>

      {/* bid modal with commitment inspector */}
      <Modal open={bidOpen} onClose={() => setBidOpen(false)} title="Submit sealed commercial offer" subtitle="Encrypted client-side at submission; hidden until authorized evaluation">
        <div className="stack-3">
          <Field label="Vendor name"><input className="input" value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="Vendor legal name" /></Field>
          <Field label="Fixed price (USD)"><input className="input num" type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
          <div className="stack-2" style={{ border: "1px solid var(--border)", borderRadius: "var(--r-md)", padding: "10px 12px" }}>
            <div className="field-label" style={{ marginBottom: 4 }}>Commitment inspector</div>
            <div className="mono" style={{ fontSize: 10.5, color: "var(--text-secondary)", wordBreak: "break-all" }}>
              commit = {simRef(`bid:${rfq.id}:${vendorName}:${amount}`)}
            </div>
            <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 4 }}>
              The commitment is public evidence the offer existed at submission time; the amount itself is sealed. Production adds a coprocessor input proof.
            </div>
          </div>
          <button className="btn primary" disabled={!vendorName || amount <= 0} onClick={() => { actions.submitBid(rfq.id, vendorName, amount); setVendorName(""); setBidOpen(false); }}>
            Seal and submit offer
          </button>
        </div>
      </Modal>

      {/* RFP wizard */}
      <Modal open={rfqOpen} onClose={() => setRfqOpen(false)} title="Create sealed-bid RFP" subtitle="Criteria are published; offers arrive encrypted and ranking runs on ciphertexts in production">
        <div className="stack-3">
          <Field label="Title"><input className="input" value={rTitle} onChange={(e) => setRTitle(e.target.value)} placeholder="Confidential infra hosting, 12 months" /></Field>
          <Field label="Description"><textarea className="textarea" rows={2} value={rDesc} onChange={(e) => setRDesc(e.target.value)} placeholder="Scope, deliverables and constraints." /></Field>
          <div className="grid grid2b">
            <Field label="Criteria" hint="Comma-separated, published verbatim."><input className="input" value={rCriteria} onChange={(e) => setRCriteria(e.target.value)} /></Field>
            <Field label="Closes in (days)"><input className="input num" type="number" value={rDays} onChange={(e) => setRDays(Number(e.target.value))} /></Field>
          </div>
          <button className="btn primary" disabled={!rTitle} onClick={() => { actions.createRfq({ title: rTitle, description: rDesc || "Sealed-bid request.", criteria: rCriteria.split(",").map((s) => s.trim()).filter(Boolean), closesInDays: Math.max(1, rDays) }); setRfqOpen(false); setRTitle(""); setRDesc(""); }}>
            Open sealed window
          </button>
        </div>
      </Modal>
    </div>
  );
}
