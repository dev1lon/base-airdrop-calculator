"use client";

import { useEffect, useRef, useState } from "react";
import { toBlob } from "html-to-image";
import {
  buildCardMetadataUri,
  fmtCardUsd,
  getCardTier,
} from "@/lib/storage";
import { ShareCard } from "./ShareCard";
import { useWallet } from "./Providers";
import {
  getMintContractStats,
  mintCards,
  MINT_PRICE_WEI,
} from "@/lib/mint";

type Props = {
  scaledTokens: number;
  userUsd: number;
  finalPoints: number;
  maxPoints: number;
  address: string;
  resolvedFromName: string | null;
  baseName: string | null;
  ethPriceUsd: number;
  eligible: boolean;
};

const QTY_OPTIONS = [1, 2, 3, 5] as const;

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

function formatEth(wei: bigint): string {
  const eth = Number(wei) / 1e18;
  if (eth === 0) return "0";
  return eth.toFixed(4).replace(/\.?0+$/, "");
}

function tweetText(
  userUsd: number,
  finalPoints: number,
  maxPoints: number,
  eligible: boolean
): string {
  const url =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://base-airdrop-calculator.vercel.app";
  const headline = eligible
    ? `my $BASE airdrop estimate: ${fmtCardUsd(userUsd)} 👀`
    : `my $BASE airdrop score: ${finalPoints}/${maxPoints} 👀`;
  return `${headline}\n\ncheck yours → ${url}`;
}

export function ShareSection(props: Props) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [qty, setQty] = useState<number>(1);
  const [minting, setMinting] = useState(false);
  const [mintMsg, setMintMsg] = useState<string | null>(null);
  const [mintTxHash, setMintTxHash] = useState<string | null>(null);
  const [mintOk, setMintOk] = useState(false);

  // Live on-chain contract stats (price + minted count).
  const [unitPriceWei, setUnitPriceWei] = useState<bigint>(MINT_PRICE_WEI);
  const [totalMinted, setTotalMinted] = useState<number | null>(null);

  const { address: walletAddress, provider, connect } = useWallet();

  useEffect(() => {
    let cancelled = false;
    void getMintContractStats().then((stats) => {
      if (cancelled || !stats) return;
      setUnitPriceWei(stats.mintPriceWei);
      setTotalMinted(stats.totalMinted);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const tier = getCardTier(props.finalPoints);
  const nextEdition = totalMinted !== null ? totalMinted + 1 : null;

  function handleShare() {
    const intent = `https://x.com/intent/post?text=${encodeURIComponent(
      tweetText(props.userUsd, props.finalPoints, props.maxPoints, props.eligible)
    )}`;
    window.open(intent, "_blank", "noopener,noreferrer");
  }

  async function renderBlob(): Promise<Blob> {
    const blob = await toBlob(cardRef.current!, {
      cacheBust: true,
      pixelRatio: 2,
      backgroundColor: tier.bgFrom,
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
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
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
    setMintTxHash(null);
    setMintOk(false);
    setMinting(true);
    try {
      const session =
        walletAddress && provider
          ? { address: walletAddress, provider }
          : await connect();
      if (!session) return;

      const metadataUri = buildCardMetadataUri({
        ...props,
        edition: nextEdition,
      });

      setMintMsg("Confirm in your wallet…");
      const hash = await mintCards({
        provider: session.provider,
        account: session.address,
        metadataUri,
        quantity: qty,
        unitPriceWei,
      });

      setMintOk(true);
      setMintTxHash(hash);
      setMintMsg(`Minted ${qty} card${qty === 1 ? "" : "s"} on Base!`);
      setTotalMinted((prev) => (prev !== null ? prev + qty : qty));
    } catch (e) {
      const msg = errorMessage(e);
      const cancelled = /reject|denied|user cancel|closed modal|4001/i.test(msg);
      setMintMsg(cancelled ? "Cancelled." : `Failed: ${msg.slice(0, 160)}`);
      if (!cancelled) console.error("[ShareSection] mint failed:", e);
    } finally {
      setMinting(false);
    }
  }

  const totalWei = unitPriceWei * BigInt(qty);
  const totalEthStr = formatEth(totalWei);
  const totalUsd =
    props.ethPriceUsd > 0 ? (Number(totalWei) / 1e18) * props.ethPriceUsd : 0;
  const usdLabel =
    totalUsd > 0
      ? totalUsd < 10
        ? `~$${totalUsd.toFixed(2)}`
        : `~$${Math.round(totalUsd)}`
      : null;

  return (
    <div>
      {/* Header row with live minted social proof */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="uppercase text-xs tracking-widest text-base-mute">
          Your On-Chain Score Card
        </p>
        {totalMinted !== null && totalMinted > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-base-blueLight px-2.5 py-0.5 text-[11px] font-mono font-medium text-base-blue">
            <span className="w-1.5 h-1.5 rounded-full bg-base-blue" />
            {totalMinted.toLocaleString("en-US")} minted on Base
          </span>
        )}
      </div>

      <ShareCard ref={cardRef} {...props} edition={nextEdition} />

      {/* Primary Hero Mint Panel */}
      <div className="mt-4 rounded-2xl border border-base-blue/20 bg-base-blueLight/35 p-3.5 sm:p-4">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-medium text-base-text">
            {props.eligible
              ? `Mint your ${tier.label} card on Base`
              : "Boost your Base on-chain activity"}
          </span>
          <div
            className="inline-flex items-center rounded-full border border-base-border bg-white p-0.5"
            role="group"
            aria-label="Quantity to mint"
          >
            {QTY_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                disabled={minting}
                onClick={() => setQty(n)}
                className={`px-2.5 py-0.5 text-xs font-mono font-semibold rounded-full transition-colors ${
                  qty === n
                    ? "bg-base-blue text-white"
                    : "text-base-mute hover:text-base-text"
                }`}
              >
                {n}×
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handleMint}
          disabled={minting}
          className="w-full inline-flex items-center justify-center gap-2 bg-base-blue hover:bg-base-blueHover disabled:opacity-60 text-white text-sm sm:text-[15px] font-semibold rounded-full px-5 py-3 shadow-sm transition-colors"
        >
          {minting ? (
            "Minting…"
          ) : (
            <>
              <span>
                Mint {qty === 1 ? "On-Chain Card" : `${qty} On-Chain Cards`}
              </span>
              <span className="opacity-70">·</span>
              <span className="font-mono">
                {totalEthStr} ETH{usdLabel ? ` (${usdLabel})` : ""}
              </span>
            </>
          )}
        </button>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-base-mute">
          <span>100% on-chain SVG NFT · +1 unique contract tx on Base</span>
          {mintMsg && (
            <span className={mintOk ? "text-base-green font-medium" : "text-base-mute"}>
              {mintMsg}{" "}
              {mintTxHash && (
                <a
                  href={`https://basescan.org/tx/${mintTxHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-base-blue font-mono"
                >
                  BaseScan ↗
                </a>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Quiet secondary share/export utilities */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleShare}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border border-base-border bg-white hover:bg-base-panel px-3 py-2 text-xs font-medium text-base-text transition-colors whitespace-nowrap"
        >
          Share on X
          <span aria-hidden>→</span>
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="flex-1 inline-flex items-center justify-center rounded-full border border-base-border bg-white hover:bg-base-panel px-3 py-2 text-xs font-medium text-base-mute hover:text-base-text transition-colors whitespace-nowrap"
        >
          {copied ? "Copied!" : "Copy image"}
        </button>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          className="flex-1 inline-flex items-center justify-center rounded-full border border-base-border bg-white hover:bg-base-panel disabled:opacity-60 px-3 py-2 text-xs font-medium text-base-mute hover:text-base-text transition-colors whitespace-nowrap"
        >
          {downloaded ? "Saved!" : "Download PNG"}
        </button>
      </div>
    </div>
  );
}
