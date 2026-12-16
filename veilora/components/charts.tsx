"use client";
/* Lightweight SVG visualization set — NOCTURNE palette, no chart dependencies. */

export function Sparkline({ data, width = 220, height = 48, color = "#8B5CF6" }: { data: number[]; width?: number; height?: number; color?: string }) {
  if (data.length < 2) return null;
  const min = Math.min(...data); const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * (width - 4) + 2, height - 3 - ((v - min) / span) * (height - 8)]);
  const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const area = `${d} L${pts[pts.length - 1][0].toFixed(1)},${height} L${pts[0][0].toFixed(1)},${height} Z`;
  const gid = `sg${Math.abs(data.reduce((a, b) => a + b, 0) * 1000).toFixed(0)}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.4" fill={color} />
    </svg>
  );
}

export function Bars({ items, unit = "" }: { items: { label: string; value: number; color?: string }[]; unit?: string }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="stack-3">
      {items.map((it, i) => (
        <div key={i} className="row" style={{ gap: 10 }}>
          <div style={{ width: 130, fontSize: 11.5, color: "var(--text-secondary)", flex: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={it.label}>{it.label}</div>
          <div className="progress" style={{ flex: 1 }}><i style={{ width: `${(it.value / max) * 100}%`, background: it.color ?? "var(--grad-amethyst)" }} /></div>
          <div className="num" style={{ width: 76, textAlign: "right", fontSize: 11.5, color: "var(--text-primary)" }}>{it.value.toLocaleString()}{unit}</div>
        </div>
      ))}
    </div>
  );
}

export function Donut({ segments, size = 132, thickness = 15, center }: { segments: { label: string; value: number; color: string }[]; size?: number; thickness?: number; center?: React.ReactNode }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="row" style={{ gap: 18 }}>
      <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={thickness} />
          {segments.map((s, i) => {
            const frac = s.value / total;
            const off = c * acc;
            acc += frac;
            return (
              <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={thickness}
                strokeDasharray={`${(frac * c).toFixed(2)} ${c.toFixed(2)}`} strokeDashoffset={-off}
                transform={`rotate(-90 ${size / 2} ${size / 2})`} strokeLinecap="butt" />
            );
          })}
        </svg>
        {center ? <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>{center}</div> : null}
      </div>
      <div className="stack-2" style={{ fontSize: 12 }}>
        {segments.map((s, i) => (
          <div key={i} className="row" style={{ gap: 8 }}>
            <span style={{ width: 9, height: 9, borderRadius: 3, background: s.color, flex: "none" }} />
            <span style={{ color: "var(--text-secondary)" }}>{s.label}</span>
            <span className="num" style={{ marginLeft: "auto", color: "var(--text-primary)" }}>{Math.round((s.value / total) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The signature confidential-execution flow: policy → encryption → authorization → execution → evidence. */
export function FlowGraph({ compact }: { compact?: boolean }) {
  const steps = [
    { t: "Confidential input", d: "Encrypted client-side before submission" },
    { t: "Policy evaluation", d: "FHE ops on encrypted state" },
    { t: "Authorization", d: "Org policies gate approve / execute" },
    { t: "Execution", d: "Approved settlement on-chain" },
    { t: "Evidence", d: "Verifiable, non-disclosing record" },
  ];
  return (
    <div className="flow">
      {steps.map((s, i) => (
        <div key={i} style={{ display: "contents" }}>
          <div className="flow-node" style={compact ? { padding: 10 } : undefined}>
            <div className="fn-t">{String(i + 1).padStart(2, "0")} · {s.t}</div>
            <div className="fn-d">{s.d}</div>
          </div>
          {i < steps.length - 1 ? (
            <div className="flow-arrow" aria-hidden="true">
              <svg width="26" height="12" viewBox="0 0 26 12">
                <line className="flow-line" x1="1" y1="6" x2="20" y2="6" stroke="var(--amethyst)" strokeWidth="1.6" />
                <path d="M20 2.5 25 6l-5 3.5" fill="none" stroke="var(--amethyst)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function Gauge({ value, max, label, sub }: { value: number; max: number; label: string; sub?: string }) {
  const pct = Math.min(1, value / max);
  const r = 52; const c = Math.PI * r;
  return (
    <div style={{ textAlign: "center" }}>
      <svg width="140" height="86" viewBox="0 0 140 86">
        <path d={`M18 74 A ${r} ${r} 0 0 1 122 74`} fill="none" stroke="var(--surface-3)" strokeWidth="12" strokeLinecap="round" />
        <path d={`M18 74 A ${r} ${r} 0 0 1 122 74`} fill="none" stroke="url(#gg)" strokeWidth="12" strokeLinecap="round"
          strokeDasharray={`${(pct * c).toFixed(1)} ${c.toFixed(1)}`} />
        <defs>
          <linearGradient id="gg" x1="0" y1="0" x2="140" y2="0">
            <stop offset="0" stopColor="#8B5CF6" />
            <stop offset="1" stopColor="#40D9B1" />
          </linearGradient>
        </defs>
      </svg>
      <div className="num" style={{ fontSize: 22, fontWeight: 600, marginTop: -18 }}>{Math.round(pct * 100)}%</div>
      <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{label}</div>
      {sub ? <div style={{ fontSize: 10.5, color: "var(--text-faint)" }}>{sub}</div> : null}
    </div>
  );
}

/** 24-column histogram — encrypted-ops volume per hour. */
export function Histogram({ data, labels, color = "#8B5CF6", height = 90 }: { data: number[]; labels?: string[]; color?: string; height?: number }) {
  const max = Math.max(...data, 1);
  return (
    <div className="histo" style={{ height }} role="img" aria-label="Histogram of encrypted operations by hour">
      {data.map((v, i) => (
        <div key={i} className="histo-col" title={labels ? `${labels[i]}: ${v}` : `${v}`}>
          <i style={{ height: `${Math.max(3, (v / max) * (height - 22))}px`, background: v === max ? "var(--verified)" : color }} />
          {labels && (i % 4 === 0 || i === data.length - 1) ? <span className="num">{labels[i]}</span> : <span className="num" style={{ visibility: "hidden" }}>0</span>}
        </div>
      ))}
    </div>
  );
}
