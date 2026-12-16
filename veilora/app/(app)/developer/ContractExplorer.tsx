"use client";
/* fhEVM Contract Explorer — reads the real scaffold sources via /api/contracts.
   Honest by construction: shows what is actually in /contracts, with an
   explicit "not compiled / not deployed here" banner. */

import { useEffect, useMemo, useState } from "react";
import { Badge, Card, Empty, SimBadge } from "@/components/ui";
import { CONTRACT_REGISTRY } from "@/lib/fhevm";
import { IconDoc, IconProof } from "@/components/Icons";

interface FileEntry { path: string; content: string; size: number; }

export function ContractExplorer() {
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState("contracts/contracts/ConfidentialTreasuryVault.sol");

  useEffect(() => {
    fetch("/api/contracts")
      .then((r) => r.json())
      .then((d: { files: FileEntry[] }) => {
        setFiles(d.files);
        if (!d.files.some((f) => f.path === sel)) setSel(d.files[0]?.path ?? "");
      })
      .catch(() => setFailed(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active = useMemo(() => files?.find((f) => f.path === sel), [files, sel]);

  return (
    <div className="stack-4">
      <div className="sim-banner" style={{ background: "rgba(230,180,80,0.08)", borderColor: "rgba(230,180,80,0.4)", color: "var(--warning)" }}>
        <IconProof size={14} />
        <span>
          <strong>Scaffold honesty:</strong> these Solidity sources target Zama fhEVM (TFHE) on BNB Smart Chain. They are
          <strong> not compiled or deployed in this sandbox</strong> — no address below is a real deployment. Runtime behavior
          elsewhere in the app is simulated and badged <Badge variant="sim">SIM</Badge>.
        </span>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "280px 1fr", gap: 14 }}>
        <Card title="Scaffold tree" subtitle="contracts/ workspace">
          {failed ? <div style={{ fontSize: 12, color: "var(--critical)" }}>Explorer sources unavailable.</div> : files === null ? (
            <div className="skeleton" style={{ height: 300 }} />
          ) : (
            <div className="filetree">
              {files.map((f) => (
                <button key={f.path} className={f.path === sel ? "active" : ""} onClick={() => setSel(f.path)}>
                  <IconDoc size={13} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.path.replace("contracts/", "")}</span>
                  <span className="ft-size num">{(f.size / 1024).toFixed(1)}k</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card
          title={active ? active.path : "Source"}
          subtitle="Solidity 0.8.24 · fhevm 0.8-style FHE library + GatewayCaller"
          actions={active ? <Badge variant="default" className="num">{active.size.toLocaleString()} bytes</Badge> : undefined}
        >
          {active ? (
            <pre className="codeview">{active.content}</pre>
          ) : (
            <Empty icon={<IconDoc size={20} />} title="Select a file" body="Pick a scaffold source from the tree." />
          )}
        </Card>
      </div>

      <Card title="Contract registry" subtitle="Sandbox addresses are explicit placeholders — replaced only after a real deployment">
        <div style={{ overflowX: "auto" }}>
          <table className="tbl cardify">
            <thead><tr><th>Contract</th><th>Encrypted state</th><th>Key functions</th><th>Sandbox address</th></tr></thead>
            <tbody>
              {CONTRACT_REGISTRY.map((c) => (
                <tr key={c.id}>
                  <td data-label="Contract" style={{ fontWeight: 700 }}>{c.contract}<div style={{ fontSize: 10.5, color: "var(--text-muted)", fontWeight: 400, maxWidth: 280 }}>{c.purpose}</div></td>
                  <td data-label="Encrypted state" className="mono" style={{ fontSize: 10.5, color: "var(--iris)" }}>{c.encryptedState}</td>
                  <td data-label="Key functions">
                    <div className="stack-2">
                      {c.keyFns.slice(0, 3).map((f) => <code key={f} className="mono" style={{ fontSize: 10.5, color: "var(--text-secondary)" }}>{f}</code>)}
                    </div>
                  </td>
                  <td data-label="Sandbox address" className="mono" style={{ fontSize: 10.5, color: "var(--warning)", wordBreak: "break-all" }}>{c.sandboxAddress}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row mt-3" style={{ gap: 8 }}>
          <SimBadge />
          <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
            Payload choreography (client encrypt → contract call → gateway decrypt) is exercised through lib/fhevm.ts with AES-256-GCM stand-ins — every artifact SIM_-prefixed.
          </span>
        </div>
      </Card>
    </div>
  );
}
