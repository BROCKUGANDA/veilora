"use client";
/* Role-based route guard + permission hook. The matrix lives in lib/rbac.ts.
   Denied routes render an explanatory panel (never a blank screen) with the
   roles that would unlock the page and a one-click persona switch for demo. */

import { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWorkspace } from "@/lib/store";
import { can, canAccessRoute, PERM_LABELS, rolesWithRoute, type Perm } from "@/lib/rbac";
import { Badge } from "./ui";
import { IconLock, IconUser } from "./Icons";

/** Permission gate for action buttons: renders children only when permitted. */
export function Permitted({ perm, children, fallback = null }: { perm: Perm; children: ReactNode; fallback?: ReactNode }) {
  const ws = useWorkspace();
  return <>{can(ws.currentUser.role, perm) ? children : fallback}</>;
}

/** Hook form for inline conditionals. */
export function usePerm(): (perm: Perm) => boolean {
  const ws = useWorkspace();
  return (perm: Perm) => can(ws.currentUser.role, perm);
}

export function RouteGuard({ children }: { children: ReactNode }) {
  const ws = useWorkspace();
  const pathname = usePathname();
  const role = ws.currentUser?.role;
  /* find the module root that matches the current path */
  const root = "/" + (pathname.split("/")[1] ?? "");
  const allowed = role ? canAccessRoute(role, root) : false;

  if (allowed) return <>{children}</>;

  const unlockers = role ? rolesWithRoute(root) : [];

  return (
    <div className="page">
      <div className="denied-panel card" role="alert">
        <div className="denied-icon"><IconLock size={22} /></div>
        <h2 style={{ fontSize: 18, margin: "0 0 6px" }}>This area is outside your role</h2>
        <p style={{ margin: "0 0 4px", color: "var(--text-secondary)", fontSize: 13.5 }}>
          You are acting as <strong>{ws.currentUser?.name}</strong> — <strong>{role}</strong>. Role-based access control keeps
          financial actions with the people who own them.
        </p>
        <p style={{ margin: "0 0 18px", color: "var(--text-muted)", fontSize: 12.5 }}>
          {role && unlockers.length > 0
            ? "A different demo identity can open this module — switch below to explore how RBAC scopes each role."
            : "Ask an organization owner for access."}
        </p>

        <div className="denied-roles">
          {unlockers.slice(0, 6).map((r) => (
            <span key={r} className="badge default">{r}</span>
          ))}
        </div>

        <div className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap" }}>
          {ws.state.members
            .filter((m) => m.status === "active" && canAccessRoute(m.role, root) && m.id !== ws.currentUser?.id)
            .slice(0, 3)
            .map((m) => (
              <button key={m.id} className="btn sm primary" onClick={() => ws.actions.switchPersona(m.id)}>
                <IconUser size={13} /> Continue as {m.name.split(" ")[0]} ({m.role})
              </button>
            ))}
          <Link href="/command" className="btn sm ghost" style={{ textDecoration: "none" }}>Back to Command Center</Link>
        </div>

        <div className="kv mt-4" style={{ maxWidth: 520 }}>
          {(["act:payroll.execute", "act:approval.decide", "act:security.pause"] as Perm[]).map((p) => (
            <div key={p} className="spread" style={{ padding: "5px 0", borderBottom: "1px solid var(--border)" }}>
              <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{PERM_LABELS[p]}</span>
              <Badge variant={role && can(role, p) ? "verified" : "default"}>{role && can(role, p) ? "allowed" : "not for your role"}</Badge>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
