"use client";

import { useWallet } from "./Providers";

function shortAddr(a: string): string {
  return `${a.slice(0, 5)}…${a.slice(-4)}`;
}

// Compact connect button styled to match the header pills. Shows "Connect
// Wallet" when disconnected, the short address (click to disconnect) when
// connected. Works with any EIP-6963 / injected wallet, including Base app.
export function ConnectWallet() {
  const { address, isConnecting, connect, disconnect } = useWallet();

  if (address) {
    return (
      <button
        type="button"
        onClick={disconnect}
        title="Disconnect"
        className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-full border border-base-border bg-base-panel hover:bg-base-panelStrong px-3 py-1.5 text-xs sm:text-sm font-medium font-mono text-base-text transition-colors"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-base-green" />
        {shortAddr(address)}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        void connect().catch(() => {
          // User rejected the wallet prompt; keep button idle.
        });
      }}
      disabled={isConnecting}
      className="flex-1 sm:flex-initial inline-flex items-center justify-center rounded-full bg-base-blue hover:bg-base-blueHover disabled:opacity-60 px-3 py-1.5 text-xs sm:text-sm font-semibold text-white transition-colors"
    >
      {isConnecting ? "Connecting…" : "Connect Wallet"}
    </button>
  );
}
