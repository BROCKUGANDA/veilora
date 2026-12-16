"use client";
/* VEILORA original icon family — consistent 24px geometry, 1.6 stroke.
   The glyph is an original SVG interpretation of the brand direction:
   three interwoven structures (confidential information, authorization,
   financial execution) with a violet-lit interruption. */

import { useId, type SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

function I({ children, size = 20, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

/** Primary VEILORA glyph — three interlocking loops + amethyst interruption. */
export function VeilGlyph({ size = 28, glow = true }: { size?: number; glow?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-label="VEILORA emblem">
      <defs>
        <linearGradient id={`m${id}`} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f2f4fa" />
          <stop offset="0.35" stopColor="#b9bdd0" />
          <stop offset="0.62" stopColor="#6d7389" />
          <stop offset="1" stopColor="#d6d9e5" />
        </linearGradient>
        <linearGradient id={`v${id}`} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#b9a0ff" />
        </linearGradient>
      </defs>
      <g strokeLinecap="round" fill="none">
        <ellipse cx="24" cy="24" rx="17" ry="8.5" stroke={`url(#m${id})`} strokeWidth="3.4"
          transform="rotate(25 24 24)" />
        <ellipse cx="24" cy="24" rx="17" ry="8.5" stroke={`url(#m${id})`} strokeWidth="3.4"
          transform="rotate(145 24 24)" />
        <ellipse cx="24" cy="24" rx="17" ry="8.5" stroke={`url(#m${id})`} strokeWidth="3.4"
          transform="rotate(265 24 24)" />
        {glow && (
          <>
            <path d="M12.5 14.5c3-3.4 7.1-5.5 11.5-5.5" stroke={`url(#v${id})`} strokeWidth="3.6"
              transform="rotate(0 24 24)" />
            <path d="M35.5 14.5c2.4 2.7 4 6.1 4.4 9.8" stroke={`url(#v${id})`} strokeWidth="3.6" />
            <path d="M31 38.4c-2.2 1-4.6 1.6-7 1.6-2 0-4-.4-5.8-1.1" stroke={`url(#v${id})`} strokeWidth="3.6" />
          </>
        )}
      </g>
    </svg>
  );
}

/* ---------------- Navigation ---------------- */
export const IconOverview = (p: P) => <I {...p}><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></I>;
export const IconTreasury = (p: P) => <I {...p}><path d="M4 10h16v9.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V10Z" /><path d="M3 10 5.5 4.5h13L21 10" /><circle cx="12" cy="15" r="2.4" /></I>;
export const IconPayroll = (p: P) => <I {...p}><circle cx="9" cy="8" r="3" /><path d="M4 20c.5-3.4 2.5-5.5 5-5.5 2 0 3.6 1.3 4.4 3.5" /><circle cx="17.5" cy="15.5" r="3.5" /><path d="M17.5 13.8v3.4M16 15.5h3" /></I>;
export const IconGrants = (p: P) => <I {...p}><path d="M12 20.5S4.5 16 4.5 10.2C4.5 7.6 6.6 5.5 9.2 5.5c1.2 0 2.2.5 2.8 1.2.6-.7 1.6-1.2 2.8-1.2 2.6 0 4.7 2.1 4.7 4.7C19.5 16 12 20.5 12 20.5Z" /></I>;
export const IconProcurement = (p: P) => <I {...p}><path d="M3.5 8.5h17l-1.6 10a1.5 1.5 0 0 1-1.5 1.3H6.6a1.5 1.5 0 0 1-1.5-1.3l-1.6-10Z" /><path d="M8.5 8.5V7a3.5 3.5 0 0 1 7 0v1.5" /></I>;
export const IconAgents = (p: P) => <I {...p}><rect x="5" y="7" width="14" height="11" rx="2.5" /><path d="M12 4v3" /><circle cx="9.5" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="14.5" cy="12" r="1.2" fill="currentColor" stroke="none" /><path d="M9.5 15.2h5" /><path d="M2.5 11v3M21.5 11v3" /></I>;
export const IconIntelligence = (p: P) => <I {...p}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><path d="M12 3.5V7M12 17v3.5M3.5 12H7M17 12h3.5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></I>;
export const IconActivity = (p: P) => <I {...p}><path d="M3 12h4l2.5-6 4 12 2.5-6h5" /></I>;
export const IconApprovals = (p: P) => <I {...p}><circle cx="12" cy="10" r="5.5" /><path d="m9.8 10 1.6 1.6 3-3.2" /><path d="M8.5 14.5 7 21l5-2.5L17 21l-1.5-6.5" /></I>;
export const IconDeveloper = (p: P) => <I {...p}><path d="m8.5 8.5-4 3.5 4 3.5" /><path d="m15.5 8.5 4 3.5-4 3.5" /><path d="M13 5.5 11 18.5" /></I>;
export const IconOrganization = (p: P) => <I {...p}><rect x="4" y="9.5" width="16" height="11" rx="1.5" /><path d="M9 9.5V4.5h6v5" /><path d="M9 14h2m2 0h2M9 17h2m2 0h2" /></I>;
export const IconLedger = (p: P) => <I {...p}><path d="M6 3.5h12a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z" /><path d="M9 8h6M9 12h6M9 16h4" /></I>;

/* ---------------- Privacy & crypto family ---------------- */
export const IconEncBalance = (p: P) => <I {...p}><rect x="3.5" y="7" width="17" height="10" rx="2" /><path d="M7 10v4M10.2 10v4M13.4 10v4M16.6 10v4" /><path d="M3 4.5l18 15" /></I>;
export const IconConfExecution = (p: P) => <I {...p}><path d="M6.5 4.8 17 12 6.5 19.2V4.8Z" /><path d="M12 3v2.2M12 18.8V21" strokeDasharray="2 2.4" /></I>;
export const IconPolicyEngine = (p: P) => <I {...p}><path d="M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h13" /><circle cx="15" cy="6.5" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="19" cy="17.5" r="2" /></I>;
export const IconAuthorization = (p: P) => <I {...p}><path d="M12 3.5 5 6v5.5c0 4.4 2.9 7.6 7 9 4.1-1.4 7-4.6 7-9V6l-7-2.5Z" /><path d="m9.2 11.8 2 2 3.6-4" /></I>;
export const IconDisclosure = (p: P) => <I {...p}><path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12Z" /><circle cx="12" cy="12" r="3" /></I>;
export const IconProof = (p: P) => <I {...p}><path d="M12 3.5c-4.7 0-8.5 3.6-8.5 8 0 2.5 1.1 4.7 3 6.2" /><path d="M12 7.2c-2.6 0-4.7 2-4.7 4.4 0 1.6.9 3 2.2 3.8" /><path d="M12 10.9c.5 0 .9.4.9.9l-.4 5.7" /><path d="M16.5 5.6c3 1.4 4.6 4 4.6 6.3 0 2.7-1 5.1-2.8 6.9" /><path d="M17.3 9.6c.9 1 1.2 2 1.2 2.8 0 1.9-.5 3.7-1.5 5.2" /></I>;
export const IconSettlement = (p: P) => <I {...p}><path d="M4 8.5h13.5l-3-3M20 15.5H6.5l3 3" /></I>;
export const IconMandate = (p: P) => <I {...p}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.5" /><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3" /></I>;
export const IconBoundary = (p: P) => <I {...p}><path d="M12 3.5 5 6v5.5c0 4.4 2.9 7.6 7 9 4.1-1.4 7-4.6 7-9V6l-7-2.5Z" strokeDasharray="3 2.6" /><path d="M12 8v4.5" /><circle cx="12" cy="15.6" r="0.9" fill="currentColor" stroke="none" /></I>;
export const IconEvidence = (p: P) => <I {...p}><path d="M6 3.5h8L19 8.5v12H6v-17Z" /><path d="M14 3.5v5h5" /><path d="m9.3 14.2 2 2 3.4-3.8" /></I>;
export const IconIncident = (p: P) => <I {...p}><path d="M12 4 2.8 19.5h18.4L12 4Z" /><path d="M12 9.5v4.2" /><circle cx="12" cy="16.4" r="0.9" fill="currentColor" stroke="none" /></I>;

/* ---------------- Interface ---------------- */
export const IconSearch = (p: P) => <I {...p}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-3.8-3.8" /></I>;
export const IconBell = (p: P) => <I {...p}><path d="M6 10a6 6 0 0 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 14 6 10Z" /><path d="M10 18.5a2 2 0 0 0 4 0" /></I>;
export const IconWallet = (p: P) => <I {...p}><rect x="3.5" y="6" width="17" height="13" rx="2.5" /><path d="M3.5 10h17" /><circle cx="16.5" cy="14.8" r="1.1" fill="currentColor" stroke="none" /></I>;
export const IconChevronDown = (p: P) => <I {...p}><path d="m6 9.5 6 6 6-6" /></I>;
export const IconChevronRight = (p: P) => <I {...p}><path d="m9.5 6 6 6-6 6" /></I>;
export const IconChevronLeft = (p: P) => <I {...p}><path d="m14.5 6-6 6 6 6" /></I>;
export const IconPlus = (p: P) => <I {...p}><path d="M12 5v14M5 12h14" /></I>;
export const IconCheck = (p: P) => <I {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></I>;
export const IconX = (p: P) => <I {...p}><path d="m6 6 12 12M18 6 6 18" /></I>;
export const IconLock = (p: P) => <I {...p}><rect x="5.5" y="10.5" width="13" height="9.5" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></I>;
export const IconShield = (p: P) => <I {...p}><path d="M12 3.5 5 6v5.5c0 4.4 2.9 7.6 7 9 4.1-1.4 7-4.6 7-9V6l-7-2.5Z" /></I>;
export const IconEye = (p: P) => <I {...p}><path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12Z" /><circle cx="12" cy="12" r="3" /></I>;
export const IconEyeOff = (p: P) => <I {...p}><path d="M4 4.5 20 19.5" /><path d="M9.5 6.3A9.4 9.4 0 0 1 12 5.8c5.8 0 9.2 6.2 9.2 6.2a17.7 17.7 0 0 1-3.3 4.1" /><path d="M6.2 8A17 17 0 0 0 2.8 12S6.2 18.2 12 18.2c1.5 0 2.9-.5 4.1-1.1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></I>;
export const IconPlay = (p: P) => <I {...p}><path d="M7 5.5 18.5 12 7 18.5v-13Z" /></I>;
export const IconPause = (p: P) => <I {...p}><path d="M8 5.5v13M16 5.5v13" /></I>;
export const IconAlert = (p: P) => <I {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 8v4.5" /><circle cx="12" cy="15.8" r="0.9" fill="currentColor" stroke="none" /></I>;
export const IconDoc = (p: P) => <I {...p}><path d="M6 3.5h8L19 8.5v12H6v-17Z" /><path d="M14 3.5v5h5" /></I>;
export const IconKey = (p: P) => <I {...p}><circle cx="8" cy="12" r="3.8" /><path d="M11.8 12H21M18 12v3M15.3 12v2.2" /></I>;
export const IconWebhook = (p: P) => <I {...p}><path d="M13 5.5 11 18.5" /><path d="M7 9.5 3.5 14a3.5 3.5 0 0 0 3 5.5H9" /><path d="M17 9.5l3.5 4.5a3.5 3.5 0 0 1-3 5.5H16" /><circle cx="12" cy="6.5" r="1.6" /></I>;
export const IconSettings = (p: P) => <I {...p}><circle cx="12" cy="12" r="3" /><path d="M12 2.8v3M12 18.2v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2.8 12h3M18.2 12h3M4.9 19.1 7 17M17 7l2.1-2.1" /></I>;
export const IconMenu = (p: P) => <I {...p}><path d="M4 7h16M4 12h16M4 17h16" /></I>;
export const IconCommand = (p: P) => <I {...p}><path d="M9 9V6.5A2.5 2.5 0 1 0 6.5 9H9Zm0 0v6m0-6h6m-6 6H6.5A2.5 2.5 0 1 0 9 17.5V15Zm6-6V6.5A2.5 2.5 0 1 1 17.5 9H15Zm0 0v6m0 0h2.5a2.5 2.5 0 1 1-2.5 2.5V15Z" /></I>;
export const IconFilter = (p: P) => <I {...p}><path d="M4 6h16M7 12h10M10 18h4" /></I>;
export const IconDownload = (p: P) => <I {...p}><path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5" /><path d="M5 19h14" /></I>;
export const IconExternal = (p: P) => <I {...p}><path d="M9 5.5H5.5v13h13V15" /><path d="M13.5 4.5h6v6" /><path d="M19.5 4.5 11 13" /></I>;
export const IconClock = (p: P) => <I {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></I>;
export const IconUser = (p: P) => <I {...p}><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.7-3.7 3.4-6 7-6s6.3 2.3 7 6" /></I>;
export const IconUsers = (p: P) => <I {...p}><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.5c.6-3.3 3-5.3 6-5.3s5.4 2 6 5.3" /><circle cx="16.8" cy="9.5" r="2.5" /><path d="M16.5 14.5c2.5.2 4.2 1.9 4.8 4.5" /></I>;
export const IconArrowRight = (p: P) => <I {...p}><path d="M4 12h16m-6-6 6 6-6 6" /></I>;
export const IconSpark = (p: P) => <I {...p}><path d="M12 4v5M12 15v5M4 12h5M15 12h5" /><path d="m6.8 6.8 2.4 2.4M14.8 14.8l2.4 2.4M17.2 6.8l-2.4 2.4M9.2 14.8l-2.4 2.4" /></I>;
export const IconRefresh = (p: P) => <I {...p}><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3.5V8h-4.5" /></I>;
export const IconTrash = (p: P) => <I {...p}><path d="M5 7h14M9.5 7V5h5v2M7 7l1 13h8l1-13" /></I>;
export const IconUpload = (p: P) => <I {...p}><path d="M12 15V4.5M7.5 9 12 4.5 16.5 9" /><path d="M5 19h14" /></I>;
export const IconCsv = (p: P) => <I {...p}><path d="M6 3.5h8L19 8.5v12H6v-17Z" /><path d="M14 3.5v5h5" /><path d="M9 12.5v4a1.5 1.5 0 0 0 1.5 1.5h3a1.5 1.5 0 0 0 1.5-1.5v-4" /></I>;
export const IconGlobe = (p: P) => <I {...p}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.3 3.8 5.2 3.8 8.5S14.5 18.2 12 20.5c-2.5-2.3-3.8-5.2-3.8-8.5S9.5 5.8 12 3.5Z" /></I>;
export const IconZap = (p: P) => <I {...p}><path d="M13 3 5.5 13.5H11L10 21l7.5-10.5H13L13 3Z" /></I>;
export const IconInfo = (p: P) => <I {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5" /><circle cx="12" cy="8" r="0.9" fill="currentColor" stroke="none" /></I>;
