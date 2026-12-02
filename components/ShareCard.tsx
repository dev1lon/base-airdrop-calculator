"use client";

import { forwardRef } from "react";
import {
  fmtCardNum,
  fmtCardUsd,
  getCardTier,
  shortCardAddr,
  snapshotStamp,
} from "@/lib/storage";

type Props = {
  scaledTokens: number;
  userUsd: number;
  finalPoints: number;
  maxPoints: number;
  address: string;
  resolvedFromName: string | null;
  baseName: string | null;
  edition?: number | null;
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function BaseCoinMark({ color, className }: { color: string; className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="none" stroke={color} strokeWidth="3.6" />
      <path d="M2 12h14" stroke={color} strokeWidth="3.4" />
    </svg>
  );
}

export const ShareCard = forwardRef<HTMLDivElement, Props>(function ShareCard(
  {
    scaledTokens,
    userUsd,
    finalPoints,
    maxPoints,
    address,
    resolvedFromName,
    baseName,
    edition,
  },
  ref
) {
  const tier = getCardTier(finalPoints);
  const ident = baseName ?? resolvedFromName ?? shortCardAddr(address);
  const editionStr =
    typeof edition === "number" && edition > 0 ? ` · #${edition}` : "";

  return (
    <div
      ref={ref}
      className="aspect-[1200/630] w-full rounded-2xl overflow-hidden px-5 sm:px-7 pt-3.5 sm:pt-5 pb-3 sm:pb-4 flex flex-col justify-between shadow-sm"
      style={{
        border: `1px solid ${tier.border}`,
        backgroundColor: tier.bgFrom,
        backgroundImage:
          `radial-gradient(circle at 15% 20%, ${hexToRgba(tier.glowA, tier.glowAOp)}, transparent 48%),` +
          `radial-gradient(circle at 85% 85%, ${hexToRgba(tier.glowB, tier.glowBOp)}, transparent 52%),` +
          `linear-gradient(135deg, ${tier.bgFrom}, ${tier.bgTo})`,
      }}
    >
      {/* Top bar: brand + wallet identity */}
      <div className="flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <BaseCoinMark
            color={tier.coinColor}
            className="w-5 h-5 sm:w-7 sm:h-7 shrink-0"
          />
          <span
            className="font-semibold tracking-wide text-[10px] sm:text-xs truncate"
            style={{ color: tier.titleColor }}
          >
            BASE AIRDROP CALCULATOR
          </span>
        </div>
        <span
          className="inline-flex items-center rounded-full px-2.5 sm:px-3 py-0.5 sm:py-1 font-mono text-[10px] sm:text-xs max-w-[50%] truncate"
          style={{
            backgroundColor: tier.pillBg,
            border: `1px solid ${tier.pillBorder}`,
            color: tier.muteText,
          }}
        >
          {ident}
        </span>
      </div>

      {/* Tier badge + primary USD value */}
      <div className="my-auto">
        <span
          className="inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[9px] sm:text-[11px] font-semibold tracking-wider uppercase"
          style={{
            backgroundColor: tier.badgeBg,
            border: `1px solid ${tier.badgeBorder}`,
            color: tier.badgeText,
          }}
        >
          {tier.label}
        </span>
        <div
          className="mt-1.5 sm:mt-2 font-mono font-semibold leading-none tracking-tight text-[clamp(2.25rem,8.5vw,4.75rem)]"
          style={{ color: tier.usdColor }}
        >
          {fmtCardUsd(userUsd)}
        </div>
      </div>

      {/* Bottom stats + on-chain stamp */}
      <div>
        <div className="flex items-center justify-between gap-2.5">
          <span
            className="inline-flex items-center gap-1.5 sm:gap-2.5 rounded-full pl-1.5 pr-3.5 sm:pr-5 py-1 sm:py-1.5"
            style={{
              backgroundColor: tier.pillBg,
              border: `1px solid ${tier.pillBorder}`,
              color: tier.pillText,
            }}
          >
            <BaseCoinMark
              color={tier.coinColor}
              className="w-4 h-4 sm:w-6 sm:h-6 shrink-0"
            />
            <span className="font-mono text-[11px] sm:text-sm font-medium">
              {fmtCardNum(scaledTokens)} $BASE
            </span>
          </span>
          <span
            className="inline-flex items-center rounded-full px-2.5 sm:px-3 py-0.5 sm:py-1 font-mono text-[10px] sm:text-xs"
            style={{
              backgroundColor: tier.pillBg,
              border: `1px solid ${tier.pillBorder}`,
              color: tier.muteText,
            }}
          >
            Score {finalPoints} / {maxPoints}
          </span>
        </div>
        <div
          className="mt-1.5 sm:mt-2 text-center text-[8.5px] sm:text-[11px] font-mono opacity-80 truncate"
          style={{ color: tier.muteText }}
        >
          base-airdrop-calculator.vercel.app · ON-CHAIN{editionStr} · {snapshotStamp()}
        </div>
      </div>
    </div>
  );
});
