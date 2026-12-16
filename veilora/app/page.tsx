import Link from "next/link";
import { LandingClient } from "./landing-client";

export default function Landing() {
  return (
    <div>
      <header style={{ borderBottom: "1px solid var(--border)", background: "rgba(8,9,13,0.6)", backdropFilter: "blur(10px)", position: "sticky", top: 0, zIndex: 100 }}>
        <nav className="lnav">
          <Link href="/" style={{ display: "flex", alignItems: "center", gap: 10, marginRight: 8 }}>
            <LandingGlyph />
            <span className="display" style={{ fontWeight: 700, letterSpacing: "0.16em", fontSize: 15, color: "var(--text-primary)" }}>VEILORA</span>
          </Link>
          <a href="#systems">Product systems</a>
          <a href="#engine">Confidential execution</a>
          <a href="#privacy">Privacy model</a>
          <Link href="/pricing">Pricing</Link>
          <Link href="/live">Live on BSC testnet</Link>
          <div style={{ flex: 1 }} />
          <Link href="/signin" className="btn ghost sm" style={{ textDecoration: "none" }}>Sign in</Link>
          <Link href="/signup?next=%2Fcommand" className="btn primary sm" style={{ textDecoration: "none" }}>Start free trial →</Link>
        </nav>
      </header>

      <LandingClient />
    </div>
  );
}

function LandingGlyph() {
  return (
    <svg width={30} height={30} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="lg1" x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f2f4fa" /><stop offset="0.35" stopColor="#b9bdd0" />
          <stop offset="0.62" stopColor="#6d7389" /><stop offset="1" stopColor="#d6d9e5" />
        </linearGradient>
      </defs>
      <g strokeLinecap="round" fill="none">
        <ellipse cx="24" cy="24" rx="17" ry="8.5" stroke="url(#lg1)" strokeWidth="3.4" transform="rotate(25 24 24)" />
        <ellipse cx="24" cy="24" rx="17" ry="8.5" stroke="url(#lg1)" strokeWidth="3.4" transform="rotate(145 24 24)" />
        <ellipse cx="24" cy="24" rx="17" ry="8.5" stroke="url(#lg1)" strokeWidth="3.4" transform="rotate(265 24 24)" />
        <path d="M12.5 14.5c3-3.4 7.1-5.5 11.5-5.5" stroke="#8b5cf6" strokeWidth="3.6" />
        <path d="M35.5 14.5c2.4 2.7 4 6.1 4.4 9.8" stroke="#b9a0ff" strokeWidth="3.6" />
        <path d="M31 38.4c-2.2 1-4.6 1.6-7 1.6-2 0-4-.4-5.8-1.1" stroke="#8b5cf6" strokeWidth="3.6" />
      </g>
    </svg>
  );
}
