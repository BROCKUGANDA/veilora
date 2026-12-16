/* Identity & notification slice: simulated wallet, preferences, demo persona switching, notifications. */
import type { ActionCtx } from "../context";
import { nowIso } from "../context";
import type { Actions } from "../types";
import * as D from "../../data";

export function createIdentityActions(ctx: ActionCtx): Pick<Actions,
  "connectWallet" | "disconnectWallet" | "setPref" | "switchPersona" | "markAllNotifsRead" | "dismissNotif"
> {
  const connectWallet: Actions["connectWallet"] = () => {
    const u = ctx.currentUser();
    ctx.commit((p) => ({
      ...p,
      wallet: { connected: true, address: D.fakeAddr("demo-wallet"), provider: "Demo wallet — sandbox simulation (live mode uses wagmi + SIWE)", simulated: true },
    }));
    ctx.audit("identity", u.name, "wallet.connected", "Simulated demo wallet connected in sandbox mode. Live mode (/live) uses wagmi + SIWE on BNB Smart Chain testnet.", "PUBLIC");
    ctx.toast({ kind: "success", title: "Demo wallet connected", body: "Simulated identity — no real chain connection in this sandbox." });
    ctx.knotPulse(1);
  };

  const disconnectWallet: Actions["disconnectWallet"] = () => {
    const u = ctx.currentUser();
    ctx.commit((p) => ({
      ...p,
      wallet: { connected: false, address: "", provider: "", simulated: true },
    }));
    ctx.audit("identity", u.name, "wallet.disconnected", "Simulated wallet disconnected. Draft state preserved.", "PUBLIC");
  };

  const setPref: Actions["setPref"] = (k, v) => {
    ctx.commit((p) => ({ ...p, prefs: { ...p.prefs, [k]: v } }));
  };

  const switchPersona: Actions["switchPersona"] = (memberId) => {
    const state = ctx.getState();
    const target = state.members.find((m) => m.id === memberId);
    if (!target || target.id === state.personaId) return;
    if (target.status !== "active") {
      ctx.toast({ kind: "warning", title: "Cannot switch identity", body: `${target.name} is ${target.status}.` });
      return;
    }
    const from = ctx.currentUser();
    ctx.commit((p) => ({ ...p, personaId: target.id }));
    ctx.syncPersona(target.id);
    ctx.audit("identity", `${from.name} → ${target.name}`, "identity.switched", `Demo identity switched to ${target.name} (${target.role}). Access scope re-evaluated.`, "PUBLIC", target.id);
    ctx.toast({ kind: "info", title: `Now acting as ${target.name}`, body: `${target.role} — modules and actions re-scoped by RBAC.` });
  };

  const markAllNotifsRead: Actions["markAllNotifsRead"] = () => {
    ctx.commit((p) => ({ ...p, notifs: p.notifs.map((n) => ({ ...n, read: true })) }));
  };

  const dismissNotif: Actions["dismissNotif"] = (id) => {
    ctx.commit((p) => ({ ...p, notifs: p.notifs.filter((n) => n.id !== id) }));
  };

  void nowIso;
  return { connectWallet, disconnectWallet, setPref, switchPersona, markAllNotifsRead, dismissNotif };
}
