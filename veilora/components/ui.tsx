"use client";
/* VEILORA / NOCTURNE component kit — every component derives styling from
   design tokens only (no arbitrary one-off colors). */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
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
          {t.action ? (
            <button
              className="btn sm ghost t-action"
              onClick={(e) => { e.stopPropagation(); t.action?.(); dismissToast(t.id); }}
            >Undo</button>
          ) : null}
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

/* ---------- Drawer (right slide-over) ---------- */
export function Drawer({ open, onClose, title, subtitle, children, width }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" style={{ justifyContent: "flex-end" }} onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="drawer" style={width ? { width } : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="spread" style={{ marginBottom: 14 }}>
          <div>
            <h3 style={{ fontSize: 16 }}>{title}</h3>
            {subtitle ? <div className="panel-sub">{subtitle}</div> : null}
          </div>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><IconX size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- Countdown (live, honest simulation clock) ---------- */
export function Countdown({ to, prefix }: { to: string; prefix?: string }) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  /* stable placeholder during SSR + first paint — avoids hydration mismatch */
  if (nowMs === null) return <span className="countdown num">--:--:--</span>;
  const ms = new Date(to).getTime() - nowMs;
  if (ms <= 0) return <span className="countdown expired">closed</span>;
  const d = Math.floor(ms / 864e5);
  const h = Math.floor((ms % 864e5) / 36e5);
  const m = Math.floor((ms % 36e5) / 6e4);
  const s = Math.floor((ms % 6e4) / 1000);
  const urgent = ms < 24 * 36e5;
  return (
    <span className={cn("countdown num", urgent && "urgent")}>
      {prefix ? `${prefix} ` : ""}{d > 0 ? `${d}d ` : ""}{String(h).padStart(2, "0")}:{String(m).padStart(2, "0")}:{String(s).padStart(2, "0")}
    </span>
  );
}

/* ---------- Stepper (execution trace) ---------- */
export function Stepper({ steps }: { steps: { label: string; note?: string; state: "done" | "active" | "pending" | "failed" }[] }) {
  return (
    <div className="stepper">
      {steps.map((s, i) => (
        <div key={i} className={cn("step", s.state)}>
          <div className="step-dot">{s.state === "done" ? "\u2713" : s.state === "failed" ? "\u00d7" : i + 1}</div>
          <div className="step-body">
            <div className="step-label">{s.label}</div>
            {s.note ? <div className="step-note">{s.note}</div> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Filter chips ---------- */
export function Chips({ options, value, onChange, allLabel }: {
  options: string[]; value: string; onChange: (v: string) => void; allLabel?: string;
}) {
  return (
    <div className="chips" role="group">
      <button className={cn("chip", value === "all" && "active")} onClick={() => onChange("all")}>{allLabel ?? "All"}</button>
      {options.map((o) => (
        <button key={o} className={cn("chip", value === o && "active")} onClick={() => onChange(o)}>{o}</button>
      ))}
    </div>
  );
}

/* ---------- Hold-to-confirm button (irreversible actions, touch-friendly) ---------- */
export function ConfirmHold({ label, doneLabel, onDone, danger }: {
  label: string; doneLabel?: string; onDone: () => void; danger?: boolean;
}) {
  const [pct, setPct] = useState(0);
  const raf = useRef<number | null>(null);
  const start = () => {
    const t0 = performance.now();
    const tick = () => {
      const p = Math.min(1, (performance.now() - t0) / 900);
      setPct(p);
      if (p >= 1) { stop(); onDone(); setPct(0); return; }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const stop = () => { if (raf.current) cancelAnimationFrame(raf.current); raf.current = null; setPct(0); };
  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);
  return (
    <button
      className={cn("hold-btn", danger && "danger")}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      aria-label={`${label} — hold to confirm`}
    >
      <i style={{ width: `${pct * 100}%` }} />
      <span>{pct > 0 ? "Keep holding…" : doneLabel ?? label}</span>
    </button>
  );
}
