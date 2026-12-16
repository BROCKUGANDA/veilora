"use client";
/* VEILORA / NOCTURNE component kit — every component derives styling from
   design tokens only (no arbitrary one-off colors). */

import { useEffect, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/format";
import type { OpState } from "@/lib/types";
import { useWorkspace } from "@/lib/store";
import { IconX, IconLock } from "./Icons";

/* ---------- Badge ---------- */
export type BadgeVariant = "default" | "encrypted" | "fhe" | "public" | "verified" | "success" | "warning" | "critical" | "info" | "sim";
export function Badge({ variant = "default", children, pulse, className, style }: { variant?: BadgeVariant; children: ReactNode; pulse?: boolean; className?: string; style?: CSSProperties }) {
  return (
    <span className={cn("badge", variant !== "default" && variant, className)} style={style}>
      {pulse ? <span className="dot pulse" /> : null}
      {children}
    </span>
  );
}

export function SimBadge({ label = "SIM" }: { label?: string }) {
  return <Badge variant="sim">{label}</Badge>;
}

export function PrivacyBadge({ classification }: { classification: string }) {
  const v: BadgeVariant =
    classification === "ENCRYPTED" ? "encrypted" : classification === "RESTRICTED" ? "warning" : classification === "SIMULATED" ? "sim" : "public";
  return <Badge variant={v}>{classification}</Badge>;
}

/* ---------- Operation state chip ---------- */
const STATE_MAP: Record<OpState, BadgeVariant> = {
  DRAFT: "default", VALIDATING: "info", ENCRYPTING: "fhe", READY_FOR_APPROVAL: "info",
  PENDING_APPROVAL: "warning", APPROVED: "verified", SUBMITTED: "info", CONFIRMED: "info",
  SETTLED: "success", FAILED: "critical", EXPIRED: "default", CANCELLED: "default",
};
export function StateChip({ state }: { state: OpState }) {
  return <Badge variant={STATE_MAP[state] ?? "default"} pulse={state === "ENCRYPTING" || state === "SUBMITTED" || state === "CONFIRMED"}>{state.replace(/_/g, " ")}</Badge>;
}

/* ---------- Card ---------- */
export function Card({ title, subtitle, actions, children, className, hoverable, accent }: {
  title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode;
  className?: string; hoverable?: boolean; accent?: boolean;
}) {
  return (
    <div className={cn("card", hoverable && "hoverable", accent && "accent-top", className)}>
      {(title || actions) && (
        <div className="spread" style={{ marginBottom: 14 }}>
          <div style={{ minWidth: 0 }}>
            <div className="panel-title">{title}</div>
            {subtitle ? <div className="panel-sub">{subtitle}</div> : null}
          </div>
          {actions ? <div className="row" style={{ flex: "none", flexWrap: "wrap" }}>{actions}</div> : null}
        </div>
      )}
      {children}
    </div>
  );
}

/* ---------- Stat ---------- */
export function Stat({ label, value, delta, children }: { label: string; value: ReactNode; delta?: ReactNode; children?: ReactNode }) {
  return (
    <div className="card hoverable kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {delta ? <div className="kpi-delta">{delta}</div> : null}
      {children}
    </div>
  );
}

/* ---------- Tabs ---------- */
export function Tabs({ tabs, active, onChange }: { tabs: { id: string; label: string; count?: number }[]; active: string; onChange: (id: string) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={active === t.id} className={cn("tab", active === t.id && "active")} onClick={() => onChange(t.id)}>
          {t.label}
          {typeof t.count === "number" ? <span className="count num">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* ---------- Field ---------- */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label className="field-label">{label}</label>
      {children}
      {hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

/* ---------- Modal ---------- */
export function Modal({ open, onClose, title, subtitle, children, wide }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className={cn("modal", wide && "wide")} onClick={(e) => e.stopPropagation()}>
        <div className="spread" style={{ marginBottom: 16 }}>
          <div>
            <h3 style={{ fontSize: 18 }}>{title}</h3>
            {subtitle ? <div className="panel-sub">{subtitle}</div> : null}
          </div>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><IconX size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- Switch / Segmented ---------- */
export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <div className="row" style={{ gap: 8 }}>
      <button type="button" role="switch" aria-checked={on} className={cn("switch", on && "on")} onClick={() => onChange(!on)} aria-label={label || "toggle"} />
      {label ? <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{label}</span> : null}
    </div>
  );
}

export function Seg({ options, value, onChange }: { options: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button key={o.id} role="tab" aria-selected={value === o.id} className={value === o.id ? "active" : ""} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

/* ---------- Progress ---------- */
export function Progress({ value, max = 100, tone }: { value: number; max?: number; tone?: "verified" | "critical" }) {
  const pct = Math.min(100, Math.round((value / max) * 1000) / 10);
  const t = tone ?? (pct >= 95 ? "critical" : pct >= 80 ? "verified" : undefined);
  return (
    <div className={cn("progress", t)} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ---------- Timeline ---------- */
export function Timeline({ items }: { items: { title: string; note?: string; time?: string; tone: "done" | "active" | "failed" | "pending" }[] }) {
  return (
    <div className="timeline">
      {items.map((it, i) => (
        <div key={i} className={cn("tl-item", it.tone === "done" && "done", it.tone === "active" && "active", it.tone === "failed" && "failed")}>
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{it.title}</div>
          {it.note ? <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{it.note}</div> : null}
          {it.time ? <div className="num" style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 2 }}>{it.time}</div> : null}
        </div>
      ))}
    </div>
  );
}

/* ---------- KV ---------- */
export function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="kv">
      {rows.map(([k, v], i) => (
        <div key={i} style={{ display: "contents" }}>
          <div className="k">{k}</div>
          <div className="v">{v}</div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Empty ---------- */
export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <div style={{ fontWeight: 700, fontSize: 13 }}>{title}</div>
      {body ? <div style={{ maxWidth: 420 }}>{body}</div> : null}
      {action}
    </div>
  );
}

/* ---------- Encrypted value cell ---------- */
export function EncCell({ encRef, shimmer }: { encRef: string; shimmer?: boolean }) {
  return (
    <span className={cn("enc-val", shimmer && "shimmer")}>
      <IconLock size={12} />
      {encRef}
    </span>
  );
}

/* ---------- Toasts ---------- */
export function Toasts() {
  const { toasts, dismissToast } = useWorkspace();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={cn("toast", t.kind)} onClick={() => dismissToast(t.id)} role="status">
          <div className="t-title">{t.title}</div>
          {t.body ? <div className="t-body">{t.body}</div> : null}
        </div>
      ))}
    </div>
  );
}

/* ---------- Page header ---------- */
export function PageHead({ title, sub, actions, badge }: { title: string; sub?: string; actions?: ReactNode; badge?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <div className="row-wrap">
          <h1 className="page-title">{title}</h1>
          {badge}
        </div>
        {sub ? <div className="page-sub">{sub}</div> : null}
      </div>
      {actions ? <div className="row-wrap">{actions}</div> : null}
    </div>
  );
}
