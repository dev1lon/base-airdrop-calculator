"use client";

import { useRef, useState } from "react";
import { toBlob } from "html-to-image";
import { buildCardMetadataUri } from "@/lib/storage";
import { ShareCard } from "./ShareCard";
import { useWallet } from "./Providers";
import { mintCards, MINT_PRICE_ETH } from "@/lib/mint";

type Props = {
  scaledTokens: number;
  userUsd: number;
  finalPoints: number;
  maxPoints: number;
  address: string;
  resolvedFromName: string | null;
  baseName: string | null;
};

function fmtUsd(n: number): string {
  if (n >= 1000) return `$${Math.round(n).toLocaleString("en-US")}`;
  return `$${n.toFixed(2)}`;
}

// Wallet/RPC errors are often plain objects, not Error instances, so
// String(e) yields "[object Object]". Dig out a human-readable message.
function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object") {
    const o = e as Record<string, unknown>;
    const nested = o.error as { message?: string } | undefined;
    return (
      (o.shortMessage as string) ||
      (o.message as string) ||
      (o.reason as string) ||
      nested?.message ||
      JSON.stringify(o).slice(0, 160)
    );
  }
  return String(e);
}

function tweetText(userUsd: number): string {
  const usd = fmtUsd(userUsd);
  const url =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://base-airdrop-calculator.onrender.com";
  return (
    `my $BASE airdrop estimate:  ${usd} 👀\n\n` +
    `check yours → ${url}\n\n` +
    `via @devilonnn`
  );
}

export function ShareSection(props: Props) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [qty, setQty] = useState(1);
  const [minting, setMinting] = useState(false);
  const [mintMsg, setMintMsg] = useState<string | null>(null);
  const [mintOk, setMintOk] = useState(false);

  const { address: walletAddress, provider, connect } = useWallet();

  function handleShare() {
    const intent = `https://x.com/intent/post?text=${encodeURIComponent(tweetText(props.userUsd))}`;
    window.open(intent, "_blank", "noopener,noreferrer");
  }

  async function renderBlob(): Promise<Blob> {
    const blob = await toBlob(cardRef.current!, {
      cacheBust: true,
      pixelRatio: 2,
      backgroundColor: "#FFFFFF",
    });
    if (!blob) throw new Error("Could not render card");
    return blob;
  }

  function flashCopied() {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function flashDownloaded() {
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2000);
  }

  async function handleDownload() {
    if (downloading || !cardRef.current) return;
    setDownloading(true);
    try {
      const blob = await renderBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "base-airdrop-card.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      flashDownloaded();
    } catch (e) {
      console.error("[ShareSection] download failed:", e);
    } finally {
      setDownloading(false);
    }
  }

  async function handleCopy() {
    if (copied || !cardRef.current) return;
    // Desktop path: copy the PNG to the clipboard. Safari/mobile lose the user
    // gesture across the async render, so the ClipboardItem is given a Promise
    // (created synchronously) which preserves activation where supported.
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": renderBlob() }),
        ]);
        flashCopied();
        return;
      }
      throw new Error("clipboard unsupported");
    } catch {
      // Mobile / in-app browsers (Base app) can't copy images — fall back to
      // the native share sheet (save / send / copy), else a download.
      try {
        const blob = await renderBlob();
        const file = new File([blob], "base-airdrop-card.png", {
          type: "image/png",
        });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file] });
        } else {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "base-airdrop-card.png";
          a.click();
          URL.revokeObjectURL(url);
        }
        flashCopied();
      } catch (e) {
        console.error("[ShareSection] copy failed:", e);
      }
    }
  }

  async function handleMint() {
    if (minting || !cardRef.current) return;
    setMintMsg(null);
    setMintOk(false);
    setMinting(true);
    try {
      // Connect a wallet if needed (opens the wallet picker; one-click if a
      // single wallet is present, e.g. inside the Base app).
      const session =
        walletAddress && provider
          ? { address: walletAddress, provider }
          : await connect();
      if (!session) return;

      // 1. Build self-contained on-chain SVG metadata URI (no external storage
      //    or quota limits).
      const metadataUri = buildCardMetadataUri(props);

      // 2. Mint `qty` copies in one transaction directly via the user's wallet.
      setMintMsg("Confirm in your wallet…");
      const hash = await mintCards({
        provider: session.provider,
        account: session.address,
        metadataUri,
        quantity: qty,
      });

      setMintOk(true);
      setMintMsg(
        `Minted ${qty} card${qty === 1 ? "" : "s"}! tx ${hash.slice(0, 10)}…`
      );
    } catch (e) {
      const msg = errorMessage(e);
      const cancelled = /reject|denied|user cancel|closed modal|4001/i.test(msg);
      setMintMsg(cancelled ? "Cancelled." : `Failed: ${msg.slice(0, 160)}`);
      if (!cancelled) console.error("[ShareSection] mint failed:", e);
    } finally {
      setMinting(false);
    }
  }

  const totalEth = (MINT_PRICE_ETH * qty).toFixed(4);

  return (
    <div>
      <p className="uppercase text-xs tracking-widest text-base-mute mb-3">
        Share your result
      </p>

      <ShareCard ref={cardRef} {...props} />

      <div className="mt-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
        {/* Mint + quantity — left */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleMint}
            disabled={minting}
            className="flex-1 sm:flex-initial sm:min-w-[5.5rem] inline-flex items-center justify-center bg-base-blue hover:bg-base-blueHover disabled:opacity-60 text-white text-sm font-semibold rounded-full px-5 py-2.5 transition-colors whitespace-nowrap"
          >
            {minting ? "Minting…" : "Mint"}
          </button>
          <div className="relative shrink-0">
            <select
              aria-label="Quantity to mint"
              value={qty}
              onChange={(e) => setQty(Number(e.target.value))}
              disabled={minting}
              className="appearance-none bg-base-panel hover:bg-base-panelStrong disabled:opacity-60 border border-base-border rounded-full pl-3.5 pr-8 py-2.5 text-sm font-semibold text-base-text text-center cursor-pointer transition-colors"
            >
              {/* Capped at 5 so mintBatch with an on-chain SVG tokenURI stays
                  safely under Base's 16.77M per-tx gas cap. */}
              {Array.from({ length: 5 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[9px] text-base-mute">
              ▼
            </span>
          </div>
        </div>

        {/* Share + Copy + Download */}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <button
            type="button"
            onClick={handleShare}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 bg-base-text hover:bg-black text-white text-sm font-semibold rounded-full px-4 py-2.5 transition-colors whitespace-nowrap"
          >
            Share on X
            <span aria-hidden>→</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 bg-base-panel hover:bg-base-panelStrong text-base-text text-sm font-semibold rounded-full px-4 py-2.5 border border-base-border transition-colors whitespace-nowrap"
          >
            {copied ? "Copied!" : "Copy image"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 bg-base-panel hover:bg-base-panelStrong disabled:opacity-60 text-base-text text-sm font-semibold rounded-full px-4 py-2.5 border border-base-border transition-colors whitespace-nowrap"
          >
            {downloaded ? "Saved!" : "Download"}
          </button>
        </div>
      </div>

      <div className="mt-2 flex flex-col sm:flex-row sm:items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-base-mute font-mono">
          {qty} × {MINT_PRICE_ETH} ETH = {totalEth} ETH
        </span>
        {mintMsg && (
          <span className={mintOk ? "text-base-green" : "text-base-mute"}>
            {mintMsg}
          </span>
        )}
      </div>
    </div>
  );
}
