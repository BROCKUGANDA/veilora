"use client";
/* Global application shell: collapsible sidebar, org & network switchers,
   simulated wallet connection, ⌘K command palette, notification center,
   approvals badge, security center, profile/preferences, and the persistent
   SIMULATION banner required by the honesty contract. */

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { cn, downloadJson, shortAddr } from "@/lib/format";
import { useWorkspace } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { can, canAccessRoute } from "@/lib/rbac";
import { Badge, Modal, Switch, Toasts } from "./ui";
import {
  VeilGlyph, IconOverview, IconTreasury, IconPayroll, IconGrants, IconProcurement,
  IconAgents, IconIntelligence, IconActivity, IconApprovals, IconDeveloper,
  IconOrganization, IconSearch, IconBell, IconWallet, IconChevronDown, IconMenu,
  IconShield, IconCommand, IconGlobe, IconUser, IconRefresh, IconSettings,
  IconEyeOff, IconZap, IconClock,
} from "./Icons";

const NAV = [
  { group: "Operate", items: [
    { href: "/command", label: "Command Center", Icon: IconOverview },
    { href: "/treasury", label: "Veil Treasury", Icon: IconTreasury },
    { href: "/payroll", label: "Payroll Studio", Icon: IconPayroll },
    { href: "/grants", label: "Veil Grants", Icon: IconGrants },
    { href: "/procurement", label: "Veil Procurement", Icon: IconProcurement },
  ]},
  { group: "Automate", items: [
    { href: "/agents", label: "Agent Control Room", Icon: IconAgents },
  ]},
  { group: "Observe", items: [
    { href: "/intelligence", label: "Privacy Observatory", Icon: IconIntelligence },
    { href: "/activity", label: "Activity & Evidence", Icon: IconActivity },
    { href: "/approvals", label: "Approvals", Icon: IconApprovals },
  ]},
  { group: "Platform", items: [
    { href: "/developer", label: "Developer", Icon: IconDeveloper },
    { href: "/organization", label: "Organization", Icon: IconOrganization },
    { href: "/live", label: "Live Mode (BSC)", Icon: IconGlobe },
  ]},
];

const PALETTE_ACTIONS = [
  { id: "act-connect", label: "Connect demo wallet", group: "Action" },
  { id: "act-dec-batch", label: "Payroll: run guided demo (encrypt → policy → approve → settle)", group: "Action" },
  { id: "act-demo-here", label: "Run guided demo from Command Center", group: "Action" },
  { id: "act-approval", label: "Go to pending approvals", group: "Action" },
  { id: "act-pause", label: "Security: toggle emergency pause", group: "Action" },
  { id: "act-veil", label: "Privacy veil: blur every encrypted reference", group: "Action" },
  { id: "act-shortcuts", label: "Keyboard shortcuts — help overlay", group: "Action" },
  { id: "act-pricing", label: "Plans, trial & billing", group: "Account" },
  { id: "act-signout", label: "Sign out of the demo session", group: "Account" },
  { id: "act-export", label: "Export activity & evidence pack (JSON)", group: "Action" },
  { id: "act-reset", label: "Reset demo workspace to seed state", group: "Action" },
];

const SHORTCUTS: [string, string][] = [
  ["⌘K / Ctrl+K", "Open command palette"],
  ["?", "This shortcuts overlay"],
  ["Esc", "Close palette / dialogs"],
  ["↑ ↓", "Navigate palette results"],
  ["Enter", "Run selected palette item"],
  ["S", "Toggle sidebar collapse"],
  ["V", "Toggle privacy veil"],
  ["G then C", "Go to Command Center"],
  ["G then P", "Go to Payroll Studio"],
  ["G then A", "Go to Approvals queue"],
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const ws = useWorkspace();
  const auth = useAuth();
  const { state, actions, currentUser } = ws;
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const [dd, setDd] = useState<"none" | "org" | "net" | "notif" | "profile">("none");
  const [simDismissed, setSimDismissed] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const ddRef = useRef<HTMLDivElement | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const veilRef = useRef(false);
  veilRef.current = ws.state.prefs.veil;

  useEffect(() => {
    const saved = window.localStorage.getItem("veilora.sidebar");
    if (saved) setCollapsed(saved === "1");
    const sd = window.localStorage.getItem("veilora.simdismiss");
    if (sd === "1") setSimDismissed(true);
  }, []);
  useEffect(() => {
    window.localStorage.setItem("veilora.sidebar", collapsed ? "1" : "0");
  }, [collapsed]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((v) => !v); }
      if (e.key === "Escape") { setPaletteOpen(false); setShortcutsOpen(false); setMoreOpen(false); }
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (!typing && e.key === "?") setShortcutsOpen((v) => !v);
      if (!typing && e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) setCollapsed((v) => !v);
      if (!typing && e.key.toLowerCase() === "v" && !e.metaKey && !e.ctrlKey) actions.setPref("veil", !veilRef.current);
      if (!typing && e.key.toLowerCase() === "g" && !e.metaKey && !e.ctrlKey) {
        const once = (ev: KeyboardEvent) => {
          window.removeEventListener("keydown", once, true);
          if (ev.key === "c") router.push("/command");
          if (ev.key === "p") router.push("/payroll");
          if (ev.key === "a") router.push("/approvals");
        };
        window.addEventListener("keydown", once, true);
        window.setTimeout(() => window.removeEventListener("keydown", once, true), 1400);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  /* connectivity indicator (honest UX for an offline-first finance console) */
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  /* edge-swipe opens the drawer on touch devices */
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touchStart.current;
    touchStart.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    if (s.x < 32 && t.clientX - s.x > 64 && Math.abs(t.clientY - s.y) < 60) setMobileOpen(true);
  };

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ddRef.current && !ddRef.current.contains(e.target as Node)) setDd("none");
    };
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, []);

  const pending = state.approvals.filter((a) => a.status === "pending").length;
  const unread = state.notifs.filter((n) => !n.read).length;

  /* RBAC: navigation shows only modules the current role may open */
  const navForRole = useMemo(() => NAV
    .map((g) => ({ ...g, items: g.items.filter((i) => canAccessRoute(currentUser.role, i.href)) }))
    .filter((g) => g.items.length > 0),
  [currentUser.role]);

  const paletteItems = useMemo(() => {
    const nav = NAV.flatMap((g) => g.items.map((i) => ({ id: i.href, label: i.label, group: "Navigate" })));
    const all = [...PALETTE_ACTIONS, ...nav];
    const q = query.trim().toLowerCase();
    return q ? all.filter((i) => i.label.toLowerCase().includes(q)) : all;
  }, [query]);

  const runPalette = (id: string) => {
    setPaletteOpen(false); setQuery("");
    if (id.startsWith("/")) {
      /* navigate only where the role may go; the RouteGuard explains denials */
      router.push(id);
      return;
    }
    /* action-level RBAC: the palette respects the same matrix as the buttons */
    const deny = (what: string) => ws.pushToast({
      kind: "warning",
      title: "Not available for your role",
      body: `${what} is outside the ${currentUser.role} role. Switch identity from your profile to try it.`,
    });
    if (id === "act-connect") actions.connectWallet();
    if (id === "act-approval") router.push("/approvals");
    if (id === "act-pause") {
      if (can(currentUser.role, "act:security.pause")) actions.toggleEmergencyPause();
      else deny("The emergency pause");
    }
    if (id === "act-dec-batch") router.push("/payroll?demo=1");
    if (id === "act-demo-here") {
      if (can(currentUser.role, "act:payroll.create")) actions.guidedPayrollDemo();
      else deny("Running the guided demo");
    }
    if (id === "act-veil") actions.setPref("veil", !ws.state.prefs.veil);
    if (id === "act-shortcuts") setShortcutsOpen(true);
    if (id === "act-pricing") router.push("/pricing");
    if (id === "act-signout") { auth.signOut(); router.replace("/signin"); }
    if (id === "act-reset") actions.resetWorkspace();
    if (id === "act-export") {
      if (can(currentUser.role, "act:evidence.export")) downloadJson("veilora-evidence-pack.json", {
        exportedAt: new Date().toISOString(),
        simulationNotice: "Sandbox export — all references are SIM_-prefixed simulation artifacts.",
        org: ws.state.org.name,
        operations: ws.state.operations,
        audit: ws.state.audit.slice(0, 200),
        disclosures: ws.state.disclosures,
      });
      else deny("Evidence pack export");
    }
  };

  const walletBtn = state.wallet.connected ? (
    <button className="btn sm verified" onClick={actions.disconnectWallet} title="Simulated demo wallet — click to disconnect">
      <span className="dot" style={{ width: 7, height: 7, borderRadius: 99, background: "var(--verified)" }} />
      <span className="num">{shortAddr(state.wallet.address)}</span>
    </button>
  ) : (
    <button className="btn sm primary" onClick={actions.connectWallet}>
      <IconWallet size={14} /> Connect wallet
    </button>
  );

  return (
    <div className={cn("shell", ws.state.prefs.veil && "veil-mode", ws.state.prefs.compact && "compact")}>
      <aside className={cn("sidebar", collapsed && "collapsed", mobileOpen && "mobile-open")} aria-label="Primary">
        <div className="brand">
          <VeilGlyph size={30} />
          <div className="brand-name-wrap">
            <div className="brand-name">VEILORA</div>
            <div className="brand-sub">Confidential finance OS</div>
          </div>
        </div>

        <div
          className="orgbox"
          onClick={() => setDd(dd === "org" ? "none" : "org")}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setDd(dd === "org" ? "none" : "org"); } }}
          role="button"
          tabIndex={0}
          aria-label="Switch organization"
          aria-expanded={dd === "org"}
          style={{ position: "relative" }}
        >
          <div className="orgmark">A</div>
          <div className="orgbox-text" style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{state.org.name}</div>
            <div style={{ fontSize: 10, color: "var(--text-muted)" }}>{state.org.parent} · workspace</div>
          </div>
          <IconChevronDown size={14} style={{ color: "var(--text-faint)", marginLeft: "auto" }} />
          {dd === "org" ? (
            <div className="dropdown" onClick={(e) => e.stopPropagation()}>
              <div className="dd-head">Organizations <Badge variant="info">1 active</Badge></div>
              <div className="dd-item">
                <div className="orgmark">A</div>
                <div><div style={{ fontWeight: 600 }}>{state.org.name}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Owner workspace · BNB testnet</div></div>
                <IconApprovals size={15} style={{ marginLeft: "auto", color: "var(--verified)" }} />
              </div>
              <div className="dd-item" style={{ opacity: 0.55, cursor: "default" }}>
                <div className="orgmark" style={{ background: "var(--surface-3)" }}>F</div>
                <div><div>Azimara Foundation</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Multi-org tenancy — planned</div></div>
                <Badge variant="default">soon</Badge>
              </div>
            </div>
          ) : null}
        </div>

        <nav className="sidebar-main">
          {navForRole.map((g) => (
            <div key={g.group}>
              <div className="nav-section">{g.group}</div>
              {g.items.map(({ href, label, Icon }) => {
                const active = pathname === href;
                return (
                  <Link key={href} href={href} className={cn("nav-item", active && "active")} onClick={() => setMobileOpen(false)}>
                    <Icon size={17} />
                    <span className="nav-label">{label}</span>
                    {href === "/approvals" && pending > 0 ? <span className="nbadge num">{pending}</span> : null}
                  </Link>
                );
              })}
            </div>
          ))}
          <div style={{ flex: 1 }} />
          <button className="nav-item" onClick={() => setCollapsed(!collapsed)} aria-label="Toggle sidebar">
            <IconMenu size={17} />
            <span className="nav-label">Collapse</span>
          </button>
        </nav>
      </aside>

      {mobileOpen ? <div className="scrim" onClick={() => setMobileOpen(false)} /> : null}

      <div className="main-col" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="topbar" ref={ddRef}>
          <button className="iconbtn mob-toggle" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><IconMenu size={16} /></button>

          <button className="topsearch" onClick={() => setPaletteOpen(true)} aria-label="Open command palette">
            <IconSearch size={14} />
            <span>Search organizations, operations, evidence…</span>
            <kbd>⌘K</kbd>
          </button>

          <div style={{ flex: 1 }} />

          <button className="btn sm ghost" onClick={() => setDd(dd === "net" ? "none" : "net")} aria-label="Network">
            <IconGlobe size={14} /> BNB Testnet <IconChevronDown size={12} />
          </button>
          {dd === "net" ? (
            <div className="dropdown" style={{ right: 130, minWidth: 340 }}>
              <div className="dd-head">Network <Badge variant="sim">simulated RPC</Badge></div>
              <div className="dd-item">
                <IconZap size={16} style={{ color: "var(--verified)" }} />
                <div>
                  <div style={{ fontWeight: 600 }}>BNB Smart Chain Testnet · Chain 97</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }} className="mono">RPC: sandbox-simulated endpoint</div>
                </div>
              </div>
              <div className="dd-item" style={{ opacity: 0.55, cursor: "default" }}>
                <IconGlobe size={16} />
                <div>
                  <div>Ethereum Sepolia</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Chain adapter — planned, not configured</div>
                </div>
                <Badge variant="default">planned</Badge>
              </div>
            </div>
          ) : null}

          {auth.planState === "trial" && auth.trial.daysLeft <= 2 ? (
            <Link href="/pricing" className={cn("trial-chip", auth.trial.daysLeft === 0 && "urgent")} style={{ textDecoration: "none" }}>
              <IconClock size={12} />
              {auth.trial.daysLeft > 0 ? `${auth.trial.daysLeft} day${auth.trial.daysLeft === 1 ? "" : "s"} of trial left` : `${auth.trial.hoursLeft}h of trial left`}
            </Link>
          ) : null}

          {walletBtn}

          <button className="iconbtn" onClick={() => setDd(dd === "notif" ? "none" : "notif")} aria-label="Notifications">
            <IconBell size={16} />
            {unread > 0 ? <span className="count-dot num">{unread}</span> : null}
          </button>
          {dd === "notif" ? (
            <div className="dropdown">
              <div className="dd-head">
                Notifications
                <button className="btn sm ghost" onClick={actions.markAllNotifsRead}>Mark all read</button>
              </div>
              <div style={{ maxHeight: 320, overflowY: "auto" }}>
                {state.notifs.slice(0, 8).map((n) => (
                  <button type="button" key={n.id} className="dd-item" onClick={() => actions.dismissNotif(n.id)} style={{ opacity: n.read ? 0.55 : 1 }}>
                    <span className="dot" style={{ width: 8, height: 8, borderRadius: 99, background: n.kind === "critical" ? "var(--critical)" : n.kind === "warning" ? "var(--warning)" : n.kind === "success" ? "var(--verified)" : "var(--information)", marginTop: 5, flex: "none" }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{n.title}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{n.body}</div>
                    </div>
                  </button>
                ))}
                {state.notifs.length === 0 ? <div className="dd-item" style={{ color: "var(--text-muted)" }}>No notifications.</div> : null}
              </div>
            </div>
          ) : null}

          <Link href="/intelligence" className="iconbtn" aria-label="Security center" title="Security center"><IconShield size={16} /></Link>

          <button className="iconbtn" onClick={() => setDd(dd === "profile" ? "none" : "profile")} aria-label="Profile">
            <span className="orgmark" style={{ width: 24, height: 24, borderRadius: 7, fontSize: 11 }}>{currentUser.name.split(" ").map((s) => s[0]).slice(0, 2).join("")}</span>
          </button>
          {dd === "profile" ? (
            <div className="dropdown" style={{ minWidth: 300 }}>
              <div className="dd-head">
                Demo session
                {auth.planState === "trial" ? (
                  <Badge variant={auth.trial.daysLeft <= 2 ? "warning" : "info"}>{auth.trial.daysLeft}d {auth.trial.hoursLeft % 24}h left in trial</Badge>
                ) : auth.planState === "subscribed" ? (
                  <Badge variant="verified">{auth.subscription?.planId} plan</Badge>
                ) : (
                  <Badge variant="critical">trial ended</Badge>
                )}
              </div>
              <div className="dd-item" style={{ cursor: "default" }}>
                <IconUser size={16} />
                <div>
                  <div style={{ fontWeight: 600 }}>{currentUser.name}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{currentUser.role} · acting identity</div>
                </div>
              </div>

              <div className="dd-section">Switch demo identity (RBAC)</div>
              <div style={{ maxHeight: 200, overflowY: "auto" }}>
                {state.members.filter((m) => m.status === "active" && m.id !== currentUser.id).slice(0, 7).map((m) => (
                  <button type="button" key={m.id} className="dd-item" onClick={() => { actions.switchPersona(m.id); setDd("none"); }}>
                    <span className="orgmark" style={{ width: 22, height: 22, borderRadius: 6, fontSize: 10 }}>{m.name.split(" ").map((s) => s[0]).slice(0, 2).join("")}</span>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{m.name}</div>
                      <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>{m.role}</div>
                    </div>
                  </button>
                ))}
              </div>

              <div className="dd-section">Preferences</div>
              <div className="dd-item" style={{ cursor: "default", display: "block" }}>
                <div className="stack-3" style={{ marginTop: 4 }}>
                  <Switch on={state.prefs.motion} onChange={(v) => actions.setPref("motion", v)} label="Motion & 3D animation" />
                  <Switch on={state.prefs.sound} onChange={(v) => actions.setPref("sound", v)} label="Audio cues (optional)" />
                  <Switch on={state.prefs.haptics} onChange={(v) => actions.setPref("haptics", v)} label="Haptic feedback (where supported)" />
                  <Switch on={state.prefs.compact} onChange={(v) => actions.setPref("compact", v)} label="Compact density" />
                  <Switch on={state.prefs.veil} onChange={(v) => actions.setPref("veil", v)} label="Privacy veil (blur encrypted refs)" />
                </div>
              </div>
              <button type="button" className="dd-item" onClick={() => { router.push("/pricing"); setDd("none"); }}>
                <IconZap size={16} /><span>Plans, trial & billing</span>
              </button>
              {auth.planState !== "expired" ? (
                <button type="button" className="dd-item" onClick={() => { auth.simulateTrialExpiry(); setDd("none"); }}>
                  <IconClock size={16} /><span>Preview the end-of-trial gate (demo)</span>
                </button>
              ) : null}
              <button type="button" className="dd-item" onClick={() => { router.push("/organization"); setDd("none"); }}>
                <IconSettings size={16} /><span>Organization settings</span>
              </button>
              <button type="button" className="dd-item" onClick={() => { actions.resetWorkspace(); setDd("none"); }}>
                <IconRefresh size={16} /><span>Reset demo workspace</span>
              </button>
              <button type="button" className="dd-item danger" onClick={() => { auth.signOut(); router.replace("/signin"); }}>
                <IconUser size={16} /><span>Sign out</span>
              </button>
            </div>
          ) : null}
        </div>

        {!online ? (
          <div className="sim-banner" style={{ background: "rgba(230,180,80,0.1)", borderColor: "rgba(230,180,80,0.4)", color: "var(--warning)" }}>
            <IconZap size={14} />
            <span><strong>Offline.</strong> You are viewing cached state. Draft inputs are kept locally; settlement actions will queue until connectivity returns.</span>
          </div>
        ) : null}

        {state.emergencyPaused ? (
          <div className="sim-banner" style={{ background: "rgba(240, 97, 109, 0.12)", borderColor: "rgba(240, 97, 109, 0.4)", color: "var(--critical)" }}>
            <IconShield size={14} />
            <strong>Emergency pause engaged.</strong>&nbsp;All financial operations are blocked pending security review. Resume from Organization → Security.
          </div>
        ) : !simDismissed ? (
          <div className="sim-banner">
            <IconEyeOff size={14} />
            <span>
              <strong>Sandbox build.</strong> Cryptography (AES-GCM stand-in, not FHE), chain settlement, balances and identities are explicitly simulated.
              Production path targets <strong>Zama fhEVM on BNB Smart Chain</strong> — every simulated surface is badged <Badge variant="sim">SIM</Badge>.
            </span>
            <button className="btn sm ghost" style={{ marginLeft: "auto", flex: "none" }} onClick={() => { setSimDismissed(true); window.localStorage.setItem("veilora.simdismiss", "1"); }}>
              Dismiss
            </button>
          </div>
        ) : null}

        <main style={{ flex: 1, minWidth: 0 }}>{children}</main>
      </div>

      {paletteOpen ? (
        <>
          <div className="overlay" style={{ alignItems: "flex-start", background: "rgba(4,5,8,0.5)" }} onClick={() => setPaletteOpen(false)} />
          <AnimatePresence>
            <motion.div
              className="palette"
              initial={{ opacity: 0, y: -10, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.99 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <input
              autoFocus
              placeholder="Type a command or search…"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setSel(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, paletteItems.length - 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
                if (e.key === "Enter" && paletteItems[sel]) runPalette(paletteItems[sel].id);
              }}
              aria-label="Command palette"
            />
            <div className="palette-list" role="listbox" aria-label="Commands and search results">
              {paletteItems.map((it, i) => (
                <div key={it.id} role="option" aria-selected={i === sel} className={cn("palette-item", i === sel && "sel")} onClick={() => runPalette(it.id)} onMouseEnter={() => setSel(i)}>
                  {it.group === "Navigate" ? <IconCommand size={15} /> : <IconZap size={15} style={{ color: "var(--iris)" }} />}
                  {it.label}
                  <span className="pi-group">{it.group}</span>
                </div>
              ))}
              {paletteItems.length === 0 ? <div className="palette-item" style={{ color: "var(--text-muted)" }}>No matches.</div> : null}
            </div>
            </motion.div>
          </AnimatePresence>
        </>
      ) : null}

      <Toasts />

      {/* ---- mobile bottom navigation (touch-first, RBAC-scoped) ---- */}
      <nav className="bottomnav" aria-label="Mobile navigation">
        {([
          { href: "/command", label: "Command", Icon: IconOverview },
          { href: "/treasury", label: "Treasury", Icon: IconTreasury },
          { href: "/payroll", label: "Payroll", Icon: IconPayroll },
        ] as const).filter((i) => canAccessRoute(currentUser.role, i.href)).map(({ href, label, Icon }) => (
          <Link key={href} href={href} className={cn("bn-item", pathname === href && "active")}>
            <Icon size={20} />
            <span>{label}</span>
          </Link>
        ))}
        {canAccessRoute(currentUser.role, "/approvals") ? (
          <Link href="/approvals" className={cn("bn-item", pathname === "/approvals" && "active")}>
            <IconApprovals size={20} />
            <span>Approvals</span>
            {pending > 0 ? <span className="bn-badge num">{pending}</span> : null}
          </Link>
        ) : null}
        <button className={cn("bn-item", moreOpen && "active")} onClick={() => setMoreOpen(true)}>
          <IconMenu size={20} />
          <span>More</span>
        </button>
      </nav>
      {moreOpen ? (
        <>
          <div className="scrim" onClick={() => setMoreOpen(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="All modules">
            <div className="sheet-grab" />
            <div className="dd-head">All modules <Badge variant="sim">simulated workspace</Badge></div>
            {navForRole.flatMap((g) => g.items).filter((i) => ![
              "/command", "/treasury", "/payroll", "/approvals",
            ].includes(i.href)).map(({ href, label, Icon }) => (
              <Link key={href} href={href} className="dd-item" onClick={() => setMoreOpen(false)}>
                <Icon size={17} /><span>{label}</span>
                {href === "/approvals" && pending > 0 ? <span className="nbadge num" style={{ marginLeft: "auto" }}>{pending}</span> : null}
              </Link>
            ))}
            <div style={{ height: 1, background: "var(--border)", margin: "10px 0" }} />
            {state.wallet.connected ? (
              <button className="dd-item" onClick={() => { actions.disconnectWallet(); setMoreOpen(false); }}>
                <IconWallet size={17} /><span>Disconnect {shortAddr(state.wallet.address)}</span>
              </button>
            ) : (
              <button className="dd-item" onClick={() => { actions.connectWallet(); setMoreOpen(false); }}>
                <IconWallet size={17} /><span>Connect demo wallet</span>
              </button>
            )}
            <button className="dd-item" onClick={() => { setMoreOpen(false); setShortcutsOpen(true); }}>
              <IconCommand size={17} /><span>Keyboard shortcuts</span>
            </button>
          </div>
        </>
      ) : null}

      {/* ---- keyboard shortcuts overlay ---- */}
      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts" subtitle="Designed for one-hand operation — everything is reachable without the mouse">
        <div className="stack-2">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="spread" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
              <kbd className="kbd" style={{ fontSize: 12 }}>{k}</kbd>
              <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{d}</span>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
