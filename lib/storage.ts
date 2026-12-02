// On-chain NFT card metadata builder.
//
// Previously cards were rendered to PNG and uploaded to thirdweb IPFS (with a
// Supabase Storage fallback), which failed once storage quotas ran out.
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
};

export type CardMetadata = {
  name: string;
  description: string;
  image: string;
  attributes: { trait_type: string; value: number }[];
};

function fmtNum(n: number): string {
  if (n >= 1000) return Math.round(n).toLocaleString("en-US");
  return n.toFixed(2);
}

function fmtUsd(n: number): string {
  if (n >= 1000) return `$${Math.round(n).toLocaleString("en-US")}`;
  return `$${n.toFixed(2)}`;
}

function shortAddr(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

function truncateIdent(ident: string, max = 24): string {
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
  const rawIdent =
    card.baseName ?? card.resolvedFromName ?? shortAddr(card.address);
  const ident = truncateIdent(rawIdent);
  const usd = fmtUsd(card.userUsd);
  const tokens = `${fmtNum(card.scaledTokens)} $BASE`;
  const score = `Score ${card.finalPoints} / ${card.maxPoints}`;

  // Match monospace glyph widths closely so pills wrap cleanly without clipping.
  const idW = Math.round(Math.max(100, Math.min(230, ident.length * 7.6 + 28)));
  const idX = 572 - idW;
  const idCx = Math.round(idX + idW / 2);

  const tokW = Math.round(Math.max(140, Math.min(340, tokens.length * 8.6 + 56)));
  const scW = Math.round(Math.max(108, Math.min(180, score.length * 7.6 + 28)));
  const scX = 572 - scW;
  const scCx = Math.round(scX + scW / 2);

  const usdSize = usd.length <= 7 ? 80 : usd.length <= 9 ? 68 : 56;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 315">` +
    `<defs>` +
    `<radialGradient id="a" cx=".15" cy=".2" r=".45">` +
    `<stop stop-color="#0052ff" stop-opacity=".1"/>` +
    `<stop offset="1" stop-color="#0052ff" stop-opacity="0"/>` +
    `</radialGradient>` +
    `<radialGradient id="b" cx=".85" cy=".85" r=".5">` +
    `<stop stop-color="#0052ff" stop-opacity=".08"/>` +
    `<stop offset="1" stop-color="#0052ff" stop-opacity="0"/>` +
    `</radialGradient>` +
    `<rect id="r" width="600" height="315" rx="16"/>` +
    `<g id="c" stroke="#0052ff">` +
    `<circle cx="12" cy="12" r="10" fill="none" stroke-width="3.6"/>` +
    `<path d="M2 12h14" stroke-width="3.4"/>` +
    `</g>` +
    `</defs>` +
    `<use href="#r" fill="#fff"/>` +
    `<use href="#r" fill="url(#a)"/>` +
    `<use href="#r" fill="url(#b)"/>` +
    `<rect x=".5" y=".5" width="599" height="314" rx="15.5" fill="none" stroke="#e5e7eb"/>` +
    `<g fill="#f4f5f8" stroke="#e5e7eb">` +
    `<rect x="${idX}" y="18" width="${idW}" height="28" rx="14"/>` +
    `<rect x="28" y="230" width="${tokW}" height="38" rx="19"/>` +
    `<rect x="${scX}" y="235" width="${scW}" height="28" rx="14"/>` +
    `</g>` +
    `<use href="#c" x="28" y="20"/>` +
    `<use href="#c" x="35" y="237"/>` +
    `<g font-family="ui-monospace,monospace" font-size="12" fill="#5c6473">` +
    `<text x="60" y="37" font-family="system-ui,sans-serif" font-size="13" font-weight="600" fill="#0a0b0e">BASE AIRDROP CALCULATOR</text>` +
    `<text x="${idCx}" y="36" text-anchor="middle">${escapeXml(ident)}</text>` +
    `<text x="28" y="180" font-size="${usdSize}" font-weight="600" letter-spacing="-2" fill="#15a36e">${escapeXml(usd)}</text>` +
    `<text x="68" y="254" font-size="14" fill="#0a0b0e">${escapeXml(tokens)}</text>` +
    `<text x="${scCx}" y="253" text-anchor="middle">${escapeXml(score)}</text>` +
    `<text x="300" y="296" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" opacity=".8">Created by <tspan font-family="ui-monospace,monospace">@devilonnn</tspan></text>` +
    `</g>` +
    `</svg>`
  );
}

export function buildCardMetadataUri(card: CardInput): string {
  const svg = buildCardSvg(card);
  const imageUri = `data:image/svg+xml;base64,${toBase64(svg)}`;
  const metadata: CardMetadata = {
    name: "BASE Airdrop Card",
    description:
      "My $BASE airdrop estimate from the BASE Airdrop Calculator.",
    image: imageUri,
    attributes: [
      { trait_type: "Score", value: card.finalPoints },
      { trait_type: "Max Score", value: card.maxPoints },
      { trait_type: "Estimated USD", value: Math.round(card.userUsd) },
      { trait_type: "Tokens", value: Math.round(card.scaledTokens) },
    ],
  };
  return `data:application/json;base64,${toBase64(JSON.stringify(metadata))}`;
}
