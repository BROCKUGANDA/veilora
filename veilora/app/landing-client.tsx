"use client";

import Link from "next/link";
import { useState } from "react";
import { KnotCanvas } from "@/components/KnotCanvas";
import { FlowGraph } from "@/components/charts";
import { Badge, Field, Modal } from "@/components/ui";
import {
  IconTreasury, IconPayroll, IconGrants, IconProcurement, IconAgents,
  IconIntelligence, IconLock, IconEyeOff, IconArrowRight, IconShield, IconGlobe, IconBoundary, IconZap,
} from "@/components/Icons";

const SYSTEMS = [
  { n: "01", name: "Veil Treasury", Icon: IconTreasury, d: "Encrypted balances, spending policies, budget allocations, controlled approvals and disbursements." },
  { n: "02", name: "Veil Payroll", Icon: IconPayroll, d: "Salary computation, encrypted payment batches, employee-level access policies and aggregate budget verification." },
  { n: "03", name: "Veil Grants", Icon: IconGrants, d: "Private applications, encrypted allocations, milestone-based disbursement and selective verification." },
  { n: "04", name: "Veil Procurement", Icon: IconProcurement, d: "Sealed vendor offers, encrypted evaluation and authorized outcome disclosure." },
  { n: "05", name: "Veil Agents", Icon: IconAgents, d: "Policy-bound autonomous agents that prepare and initiate workflows without unrestricted access to confidential data." },
  { n: "06", name: "Veil Intelligence", Icon: IconIntelligence, d: "Policy monitoring, encrypted-computation analytics, compliance evidence and privacy-risk monitoring." },
];

const MATRIX: [string, string][] = [
  ["Compensation amounts", "Encrypted (FHE)"],
  ["Confidential budget values", "Encrypted (FHE)"],
  ["Private financial calculations", "FHE computation on-chain"],
  ["Employee authorization", "Role-based access control"],
  ["Approval records", "Verifiable records"],
  ["Public contract execution", "Visible on-chain"],
  ["Wallet addresses", "Potentially public"],
  ["Transaction timing", "Potentially public"],
  ["Authorized decrypted outputs", "Restricted disclosure"],
];

const CUSTOMERS = [
  ["Enterprises", "Confidential payroll and treasury"],
  ["NGOs", "Private grants and aid distribution"],
  ["DAOs", "Confidential contributor compensation"],
  ["Foundations", "Private grant allocation"],
  ["Suppliers", "Confidential procurement"],
  ["Web3 protocols", "Private financial operations"],
  ["AI agents", "Policy-controlled confidential payments"],
  ["Fin. infrastructure", "Privacy-enabled workflow APIs"],
];

const PRICING = [
  { name: "STARTER", price: "$199", per: "per month · $1,908/yr", d: "Small teams, first confidential workflows — Payroll + Treasury, 5 seats.", cta: "Choose Starter", href: "/pricing" },
  { name: "GROWTH", price: "$549", per: "per month · $5,270/yr", d: "Every module, unlimited encrypted operations, approval workflows and evidence packs.", cta: "Choose Growth", href: "/pricing", featured: true },
  { name: "SCALE", price: "$1,490", per: "per month · custom fhEVM deployment", d: "Dedicated fhEVM deployment on BNB Smart Chain, auditor seats, SLA-backed support.", cta: "Choose Scale", href: "/pricing" },
];

export function LandingClient() {
  const [walkOpen, setWalkOpen] = useState(false);
  const [walkSent, setWalkSent] = useState(false);
  const [wName, setWName] = useState(""); const [wOrg, setWOrg] = useState(""); const [wEmail, setWEmail] = useState("");
  return (
    <>
      {/* HERO */}
      <section className="hero bg-blueprint">
        <div className="row" style={{ justifyContent: "center", gap: 8, flexWrap: "wrap", marginBottom: 22 }}>
          <Badge variant="info">BNB Privacy Hackathon</Badge>
          <Badge variant="fhe">Zama fhEVM track</Badge>
          <Badge variant="public">BNB Smart Chain</Badge>
        </div>
        <h1>
          Your financial operations.<br />
          <span className="grad-text">Your rules. Your privacy.</span>
        </h1>
        <p className="tagline">
          VEILORA is confidential financial operations infrastructure — organizations coordinate payroll,
          treasury, grants and procurement on public blockchains without exposing the sensitive economic
          information that makes their operations vulnerable.
        </p>
        <div className="row" style={{ justifyContent: "center", gap: 12, marginTop: 28 }}>
          <Link href="/signup?next=%2Fcommand" className="btn primary lg" style={{ textDecoration: "none" }}>
            Start the 7-day free trial <IconArrowRight size={15} />
          </Link>
          <Link href="/signin" className="btn ghost lg" style={{ textDecoration: "none" }}>Sign in</Link>
          <a href="#engine" className="btn ghost lg" style={{ textDecoration: "none" }}>How confidential execution works</a>
        </div>
        <div className="hero-knot" style={{ maxWidth: 640, margin: "10px auto 0" }}>
          <KnotCanvas height={360} interactive />
        </div>
        <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: -6 }}>
          Living emblem — reacts to real operations in the platform (settlements, approvals, incidents)
        </div>
      </section>

      {/* THE DISTINCTION */}
      <section className="lsection" id="distinction">
        <h2>Privacy is an operational capability</h2>
        <p className="lsub">
          A private payment hides a transaction amount. VEILORA makes entire financial workflows
          programmable under confidentiality.
        </p>
        <div className="lgrid">
          <div className="card hoverable">
            <Badge variant="public">Ordinary privacy tool</Badge>
            <h3 style={{ marginTop: 12, fontSize: 17 }}>Hides one number</h3>
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
              A concealed transfer. The workflow around it — who is paid, what policy applied, who approved,
              whether the budget held — remains exposed or centralized.
            </p>
          </div>
          <div className="card hoverable accent-top">
            <Badge variant="fhe">VEILORA</Badge>
            <h3 style={{ marginTop: 12, fontSize: 17 }}>Runs the whole workflow encrypted</h3>
            <p style={{ color: "var(--text-secondary)", fontSize: 13 }}>
              A confidential payroll system computes, validates and distributes compensation without exposing
              salaries. Procurement evaluates sealed offers and discloses only the outcome. Grants enforce
              eligibility and limits without publishing beneficiary circumstances.
            </p>
          </div>
        </div>
      </section>

      {/* SIX SYSTEMS */}
      <section className="lsection" id="systems">
        <h2>Six product systems. One confidential operating system.</h2>
        <p className="lsub">
          Shared identity, organization model, policy engine, confidentiality layer, approval engine,
          audit infrastructure and financial execution — not six disconnected applications.
        </p>
        <div className="lgrid">
          {SYSTEMS.map((s) => (
            <div key={s.n} className="card hoverable">
              <div className="spread">
                <span style={{ color: "var(--iris)" }}><s.Icon size={22} /></span>
                <span className="mono" style={{ color: "var(--text-faint)", fontSize: 12 }}>{s.n}</span>
              </div>
              <h3 style={{ fontSize: 16.5, margin: "12px 0 6px" }}>{s.name}</h3>
              <p style={{ color: "var(--text-muted)", fontSize: 12.5, margin: 0 }}>{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ENGINE */}
      <section className="lsection" id="engine">
        <h2>Confidential Policy Execution</h2>
        <p className="lsub">
          The signature capability: an organization with a confidential $80,000 monthly budget pays 24
          contributors — totals checked, caps enforced, officers approve, payroll executes — and verifiable
          evidence is produced without publishing anyone&apos;s compensation.
        </p>
        <div className="card" style={{ marginTop: 24 }}>
          <FlowGraph />
        </div>
        <div className="card mt-4" style={{ background: "linear-gradient(180deg, rgba(139,92,246,0.07), var(--surface-1))" }}>
          <div className="row" style={{ alignItems: "flex-start", gap: 14 }}>
            <span style={{ color: "var(--warning)", flex: "none", marginTop: 2 }}><IconBoundary size={20} /></span>
            <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
              <strong style={{ color: "var(--text-primary)" }}>Honest cryptographic boundaries.</strong>{" "}
              FHE does not automatically conceal every aspect of a blockchain transaction. Public addresses,
              transaction timing, gas usage and contract interactions can still reveal information. VEILORA&apos;s
              privacy matrix states exactly what is protected, what remains public, and where additional
              privacy infrastructure is required — no overclaiming.
            </div>
          </div>
        </div>
      </section>

      {/* PRIVACY MATRIX */}
      <section className="lsection" id="privacy">
        <h2>The privacy model, in plain terms</h2>
        <p className="lsub">A formal confidentiality model accompanies every workflow.</p>
        <div className="card mt-4" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ maxHeight: 420, overflow: "auto" }}>
            <table className="tbl">
              <thead><tr><th>Information</th><th>Protection</th></tr></thead>
              <tbody>
                {MATRIX.map(([a, b], i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600 }}>{a}</td>
                    <td>
                      {b.startsWith("Encrypted") || b.startsWith("FHE") ? <Badge variant="encrypted">{b}</Badge>
                        : b.startsWith("Restricted") ? <Badge variant="warning">{b}</Badge>
                        : <Badge variant="public">{b}</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* CUSTOMERS */}
      <section className="lsection">
        <h2>Built for organizations that operate under confidentiality</h2>
        <div className="lgrid mt-4">
          {CUSTOMERS.map(([who, what], i) => (
            <div key={i} className="row" style={{ alignItems: "flex-start", gap: 12, padding: "14px 16px", border: "1px solid var(--border)", borderRadius: "var(--r-md)" }}>
              <span style={{ color: "var(--amethyst)", flex: "none", marginTop: 2 }}><IconLock size={16} /></span>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{who}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{what}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* PRICING */}
      <section className="lsection" id="pricing">
        <h2>Commercial architecture</h2>
        <p className="lsub">Start free for 7 days — no card required. Pay by card (Stripe) or on-chain (BNB Smart Chain).</p>
        <div className="lgrid mt-4">
          {PRICING.map((p) => (
            <div key={p.name} className={`card hoverable price-card ${p.featured ? "accent-top" : ""}`} style={p.featured ? { borderColor: "var(--border-accent)", boxShadow: "var(--shadow-1), var(--glow-amethyst)" } : {}}>
              <Badge variant={p.featured ? "fhe" : "public"}>{p.name}</Badge>
              <div className="price">{p.price} <small>{p.per}</small></div>
              <p style={{ color: "var(--text-muted)", fontSize: 12.5, minHeight: 48 }}>{p.d}</p>
              <Link href={p.href} className={`btn ${p.featured ? "primary" : "ghost"} sm`} style={{ textDecoration: "none" }}>{p.cta}</Link>
            </div>
          ))}
        </div>
        <div className="row mt-3" style={{ gap: 8 }}>
          <Badge variant="sim">Sandbox build</Badge>
          <span style={{ fontSize: 12, color: "var(--text-faint)" }}>
            This preview simulates cryptography (AES-GCM stand-in, not FHE), settlement and balances. Production integration targets Zama fhEVM contracts on BNB Smart Chain testnet.
          </span>
        </div>
      </section>

      {/* CLOSING */}
      <section className="lsection" style={{ textAlign: "center" }}>
        <span style={{ color: "var(--iris)" }}><IconShield size={30} /></span>
        <h2 style={{ marginTop: 12 }}>Private by architecture. Verifiable by design.</h2>
        <p className="lsub" style={{ margin: "10px auto 0" }}>
          VEILORA is developed by <strong style={{ color: "var(--text-primary)" }}>AI Azimara</strong> for the BNB Privacy Hackathon —
          confidential financial infrastructure, not another anonymous wallet.
        </p>
        <div className="row" style={{ justifyContent: "center", marginTop: 24 }}>
          <Link href="/signup?next=%2Fcommand" className="btn primary lg" style={{ textDecoration: "none" }}>
            Launch the platform <IconArrowRight size={15} />
          </Link>
          <button className="btn ghost lg" onClick={() => { setWalkOpen(true); setWalkSent(false); }}>Book a walkthrough</button>
        </div>
        <div className="row" style={{ justifyContent: "center", gap: 18, marginTop: 18, fontSize: 12, color: "var(--text-faint)" }}>
          <span className="row" style={{ gap: 6 }}><IconEyeOff size={13} /> Concealment</span>
          <span className="row" style={{ gap: 6 }}><IconZap size={13} /> Precision</span>
          <span className="row" style={{ gap: 6 }}><IconGlobe size={13} /> Depth</span>
          <span className="row" style={{ gap: 6 }}><IconShield size={13} /> Trust</span>
        </div>
      </section>

      <footer className="lfooter">
        VEILORA · Confidential Financial Operations Infrastructure · NOCTURNE design language<br />
        Sandbox preview — simulated cryptography, settlement and data. BNB Smart Chain · Zama fhEVM · AI Azimara.
      </footer>

      {/* walkthrough request modal */}
      <Modal
        open={walkOpen}
        onClose={() => setWalkOpen(false)}
        title={walkSent ? "Walkthrough requested" : "Book a walkthrough"}
        subtitle={walkSent ? "Nothing was transmitted — this sandbox runs entirely client-side. You can explore the platform right now." : "Tell us who you are — the request stays on your device in this sandbox demo."}
      >
        {walkSent ? (
          <div className="stack-3">
            <div style={{ border: "1px solid var(--border-verified)", background: "rgba(64,217,177,0.06)", borderRadius: "var(--r-md)", padding: "14px 16px", fontSize: 12.5, color: "var(--text-secondary)" }}>
              Reference <span className="mono" style={{ color: "var(--iris)" }}>wlk_{Math.abs(wName.length * 7919 + wOrg.length * 31).toString(16)}</span> recorded locally. In production this reaches the VEILORA team by encrypted relay.
            </div>
            <Link href="/command" className="btn primary" style={{ textDecoration: "none" }}>Explore the platform now <IconArrowRight size={14} /></Link>
            <Link href="/pricing" className="btn ghost" style={{ textDecoration: "none" }}>See plans & pricing</Link>
          </div>
        ) : (
          <div className="stack-3">
            <div className="grid grid2b">
              <Field label="Name"><input className="input" value={wName} onChange={(e) => setWName(e.target.value)} placeholder="Ada Lovelace" /></Field>
              <Field label="Organization"><input className="input" value={wOrg} onChange={(e) => setWOrg(e.target.value)} placeholder="Azimara Foundation" /></Field>
            </div>
            <Field label="Work email"><input className="input" value={wEmail} onChange={(e) => setWEmail(e.target.value)} placeholder="ada@example.org" /></Field>
            <button className="btn primary" disabled={!wName || !wEmail} onClick={() => setWalkSent(true)}>Request walkthrough</button>
            <div style={{ fontSize: 11, color: "var(--text-faint)" }}>Honesty note: this demo form performs no network request — the data never leaves your browser.</div>
          </div>
        )}
      </Modal>
    </>
  );
}
