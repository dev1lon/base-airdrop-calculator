// On-chain NFT card metadata builder + shared collectible tier themes.
//
// Encoding the card as a compact SVG inside a base64 `data:application/json`
// tokenURI removes all external storage dependencies, accounts, and limits:
// CardNFT.sol stores the URI directly on-chain on Base.

export type CardInput = {
  scaledTokens: number;
  userUsd: number;
  finalPoints: number;
  maxPoints: number;
  address: string;
  resolvedFromName: string | null;
  baseName: string | null;
  edition?: number | null;
};

export type CardMetadata = {
  name: string;
  description: string;
  image: string;
  attributes: { trait_type: string; value: number | string }[];
};

export type CardTierId = "starter" | "explorer" | "native" | "og" | "legend";

export type CardTier = {
  id: CardTierId;
  label: string;
  // Shared visual palette used by both ShareCard.tsx and the on-chain SVG.
  bgFrom: string;
  bgTo: string;
  glowA: string;
  glowAOp: number;
  glowB: string;
  glowBOp: number;
  border: string;
  titleColor: string;
  coinColor: string;
  usdColor: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
  muteText: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
};

export function getCardTier(finalPoints: number): CardTier {
  if (finalPoints >= 12) {
    return {
      id: "legend",
      label: "BASE LEGEND",
      bgFrom: "#090B14",
      bgTo: "#111A38",
      glowA: "#F59E0B",
      glowAOp: 0.24,
      glowB: "#0052FF",
      glowBOp: 0.32,
      border: "#334155",
      titleColor: "#F8FAFC",
      coinColor: "#FBBF24",
      usdColor: "#FDE68A",
      pillBg: "rgba(255,255,255,0.08)",
      pillBorder: "rgba(255,255,255,0.16)",
      pillText: "#F8FAFC",
      muteText: "#CBD5E1",
      badgeBg: "rgba(245,158,11,0.18)",
      badgeBorder: "rgba(251,191,36,0.5)",
      badgeText: "#FDE68A",
    };
  }
  if (finalPoints >= 9) {
    return {
      id: "og",
      label: "BASE OG",
      bgFrom: "#0A1433",
      bgTo: "#13296B",
      glowA: "#38BDF8",
      glowAOp: 0.22,
      glowB: "#0052FF",
      glowBOp: 0.34,
      border: "#25418C",
      titleColor: "#F8FAFC",
      coinColor: "#60A5FA",
      usdColor: "#34D399",
      pillBg: "rgba(255,255,255,0.08)",
      pillBorder: "rgba(147,197,253,0.22)",
      pillText: "#F8FAFC",
      muteText: "#BFDBFE",
      badgeBg: "rgba(96,165,250,0.18)",
      badgeBorder: "rgba(147,197,253,0.45)",
      badgeText: "#DBEAFE",
    };
  }
  if (finalPoints >= 6) {
    return {
      id: "native",
      label: "BASE NATIVE",
      bgFrom: "#0052FF",
      bgTo: "#0035B3",
      glowA: "#60A5FA",
      glowAOp: 0.35,
      glowB: "#1D4ED8",
      glowBOp: 0.28,
      border: "#3B82F6",
      titleColor: "#FFFFFF",
      coinColor: "#FFFFFF",
      usdColor: "#FFFFFF",
      pillBg: "rgba(255,255,255,0.14)",
      pillBorder: "rgba(255,255,255,0.28)",
      pillText: "#FFFFFF",
      muteText: "#DBEAFE",
      badgeBg: "rgba(255,255,255,0.18)",
      badgeBorder: "rgba(255,255,255,0.4)",
      badgeText: "#FFFFFF",
    };
  }
  if (finalPoints >= 3) {
    return {
      id: "explorer",
      label: "BASE EXPLORER",
      bgFrom: "#FFFFFF",
      bgTo: "#F4F7FF",
      glowA: "#0052FF",
      glowAOp: 0.11,
      glowB: "#0052FF",
      glowBOp: 0.08,
      border: "#D8E2FF",
      titleColor: "#0A0B0E",
      coinColor: "#0052FF",
      usdColor: "#15A36E",
      pillBg: "#F4F5F8",
      pillBorder: "#E5E7EB",
      pillText: "#0A0B0E",
      muteText: "#5C6473",
      badgeBg: "#E8EEFF",
      badgeBorder: "#B8CCFF",
      badgeText: "#0052FF",
    };
  }
  return {
    id: "starter",
    label: "BASE STARTER",
    bgFrom: "#FFFFFF",
    bgTo: "#F8FAFC",
    glowA: "#64748B",
    glowAOp: 0.08,
    glowB: "#0052FF",
    glowBOp: 0.06,
    border: "#E5E7EB",
    titleColor: "#0A0B0E",
    coinColor: "#0052FF",
    usdColor: "#0A0B0E",
    pillBg: "#F4F5F8",
    pillBorder: "#E5E7EB",
    pillText: "#0A0B0E",
    muteText: "#5C6473",
    badgeBg: "#F1F5F9",
    badgeBorder: "#CBD5E1",
    badgeText: "#475569",
  };
}

export function fmtCardNum(n: number): string {
  if (n === 0) return "0";
  if (n >= 1000) return Math.round(n).toLocaleString("en-US");
  return n.toFixed(2);
}

export function fmtCardUsd(n: number): string {
  if (n === 0) return "$0";
  if (n >= 1000) return `$${Math.round(n).toLocaleString("en-US")}`;
  return `$${n.toFixed(2)}`;
}

export function shortCardAddr(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

const MONTHS = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
];

export function snapshotStamp(now = new Date()): string {
  return `${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
}

function truncateIdent(ident: string, max = 22): string {
  const chars = Array.from(ident);
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : ident;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// UTF-8 safe base64 encoder that works in both browsers and Node without
// relying on Node's Buffer global.
function toBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function buildCardSvg(card: CardInput): string {
  const tier = getCardTier(card.finalPoints);
  const rawIdent =
    card.baseName ?? card.resolvedFromName ?? shortCardAddr(card.address);
  const ident = truncateIdent(rawIdent);
  const usd = fmtCardUsd(card.userUsd);
  const tokens = `${fmtCardNum(card.scaledTokens)} $BASE`;
  const score = `Score ${card.finalPoints} / ${card.maxPoints}`;
  const editionStr =
    typeof card.edition === "number" && card.edition > 0
      ? ` · #${card.edition}`
      : "";
  const footer = `base-airdrop-calculator.vercel.app · ON-CHAIN${editionStr} · ${snapshotStamp()}`;

  const idW = Math.round(Math.max(100, Math.min(216, ident.length * 7.6 + 26)));
  const idX = 572 - idW;
  const idCx = Math.round(idX + idW / 2);

  const badgeW = Math.round(tier.label.length * 7.2 + 24);
  const badgeCx = Math.round(28 + badgeW / 2);

  const tokW = Math.round(Math.max(132, Math.min(340, tokens.length * 8.6 + 56)));
  const scW = Math.round(Math.max(108, Math.min(180, score.length * 7.6 + 28)));
  const scX = 572 - scW;
  const scCx = Math.round(scX + scW / 2);

  const usdSize = usd.length <= 7 ? 76 : usd.length <= 9 ? 64 : 54;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 315">` +
    `<defs>` +
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">` +
    `<stop stop-color="${tier.bgFrom}"/>` +
    `<stop offset="1" stop-color="${tier.bgTo}"/>` +
    `</linearGradient>` +
    `<radialGradient id="a" cx=".15" cy=".2" r=".48">` +
    `<stop stop-color="${tier.glowA}" stop-opacity="${tier.glowAOp}"/>` +
    `<stop offset="1" stop-color="${tier.glowA}" stop-opacity="0"/>` +
    `</radialGradient>` +
    `<radialGradient id="b" cx=".85" cy=".85" r=".52">` +
    `<stop stop-color="${tier.glowB}" stop-opacity="${tier.glowBOp}"/>` +
    `<stop offset="1" stop-color="${tier.glowB}" stop-opacity="0"/>` +
    `</radialGradient>` +
    `<rect id="r" width="600" height="315" rx="16"/>` +
    `<g id="c" stroke="${tier.coinColor}">` +
    `<circle cx="12" cy="12" r="10" fill="none" stroke-width="3.6"/>` +
    `<path d="M2 12h14" stroke-width="3.4"/>` +
    `</g>` +
    `</defs>` +
    `<use href="#r" fill="url(#bg)"/>` +
    `<use href="#r" fill="url(#a)"/>` +
    `<use href="#r" fill="url(#b)"/>` +
    `<rect x=".5" y=".5" width="599" height="314" rx="15.5" fill="none" stroke="${tier.border}"/>` +
    `<g fill="${tier.pillBg}" stroke="${tier.pillBorder}">` +
    `<rect x="${idX}" y="18" width="${idW}" height="28" rx="14"/>` +
    `<rect x="28" y="230" width="${tokW}" height="38" rx="19"/>` +
    `<rect x="${scX}" y="235" width="${scW}" height="28" rx="14"/>` +
    `</g>` +
    `<rect x="28" y="72" width="${badgeW}" height="24" rx="12" fill="${tier.badgeBg}" stroke="${tier.badgeBorder}"/>` +
    `<use href="#c" x="28" y="20"/>` +
    `<use href="#c" x="35" y="237"/>` +
    `<g font-family="ui-monospace,monospace" font-size="12" fill="${tier.muteText}">` +
    `<text x="60" y="37" font-family="system-ui,sans-serif" font-size="13" font-weight="600" fill="${tier.titleColor}">BASE AIRDROP CALCULATOR</text>` +
    `<text x="${idCx}" y="36" text-anchor="middle">${escapeXml(ident)}</text>` +
    `<text x="${badgeCx}" y="88" text-anchor="middle" font-size="10.5" font-weight="600" letter-spacing=".8" fill="${tier.badgeText}">${tier.label}</text>` +
    `<text x="28" y="186" font-size="${usdSize}" font-weight="600" letter-spacing="-2" fill="${tier.usdColor}">${escapeXml(usd)}</text>` +
    `<text x="68" y="254" font-size="14" fill="${tier.pillText}">${escapeXml(tokens)}</text>` +
    `<text x="${scCx}" y="253" text-anchor="middle">${escapeXml(score)}</text>` +
    `<text x="300" y="296" text-anchor="middle" font-size="10.5" opacity=".8">${escapeXml(footer)}</text>` +
    `</g>` +
    `</svg>`
  );
}

export function buildCardMetadataUri(card: CardInput): string {
  const tier = getCardTier(card.finalPoints);
  const svg = buildCardSvg(card);
  const imageUri = `data:image/svg+xml;base64,${toBase64(svg)}`;
  const metadata: CardMetadata = {
    name:
      typeof card.edition === "number" && card.edition > 0
        ? `BASE Airdrop Card #${card.edition}`
        : "BASE Airdrop Card",
    description:
      "On-chain $BASE airdrop score card from base-airdrop-calculator.vercel.app.",
    image: imageUri,
    attributes: [
      { trait_type: "Tier", value: tier.label },
      { trait_type: "Score", value: card.finalPoints },
      { trait_type: "Max Score", value: card.maxPoints },
      { trait_type: "Estimated USD", value: Math.round(card.userUsd) },
      { trait_type: "Tokens", value: Math.round(card.scaledTokens) },
    ],
  };
  return `data:application/json;base64,${toBase64(JSON.stringify(metadata))}`;
}
