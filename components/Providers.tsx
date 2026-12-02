"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Address } from "viem";
import type { EIP1193Provider } from "@/lib/mint";

type DiscoveredWallet = {
  id: string;
  name: string;
  icon?: string;
  provider: EIP1193Provider;
};

export type WalletSession = {
  address: Address;
  provider: EIP1193Provider;
};

type WalletContextValue = {
  address: Address | null;
  provider: EIP1193Provider | null;
  isConnecting: boolean;
  connect: () => Promise<WalletSession | null>;
  disconnect: () => void;
};

type EIP6963AnnounceEvent = CustomEvent<{
  info: { uuid: string; name: string; icon?: string; rdns?: string };
  provider: EIP1193Provider;
}>;

type InjectedEthereum = EIP1193Provider & {
  providers?: InjectedEthereum[];
  isMetaMask?: boolean;
  isCoinbaseWallet?: boolean;
  isRabby?: boolean;
  isPhantom?: boolean;
  isRainbow?: boolean;
};

const LAST_WALLET_KEY = "bac_wallet_rdns";
const DISCONNECTED_KEY = "bac_wallet_disconnected";

const WalletContext = createContext<WalletContextValue>({
  address: null,
  provider: null,
  isConnecting: false,
  connect: async () => null,
  disconnect: () => {},
});

export function useWallet(): WalletContextValue {
  return useContext(WalletContext);
}

function getInjectedFallbacks(): DiscoveredWallet[] {
  if (typeof window === "undefined") return [];
  const eth = (window as unknown as { ethereum?: InjectedEthereum }).ethereum;
  if (!eth) return [];

  const list =
    Array.isArray(eth.providers) && eth.providers.length > 0
      ? eth.providers
      : [eth];

  return list.map((p, i) => {
    const name = p.isCoinbaseWallet
      ? "Coinbase Wallet"
      : p.isRabby
        ? "Rabby Wallet"
        : p.isPhantom
          ? "Phantom"
          : p.isRainbow
            ? "Rainbow"
            : p.isMetaMask
              ? "MetaMask"
              : "Browser Wallet";
    const id = p.isCoinbaseWallet
      ? "com.coinbase.wallet"
      : p.isRabby
        ? "io.rabby"
        : p.isMetaMask
          ? "io.metamask"
          : `injected-${i}`;
    return { id, name, provider: p };
  });
}

function normalizeAddress(addr: unknown): Address | null {
  return typeof addr === "string" && /^0x[a-fA-F0-9]{40}$/.test(addr)
    ? (addr as Address)
    : null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<Address | null>(null);
  const [provider, setProvider] = useState<EIP1193Provider | null>(null);
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);

  const walletsRef = useRef<DiscoveredWallet[]>([]);
  const pendingResolveRef = useRef<((s: WalletSession | null) => void) | null>(
    null
  );

  // Discover EIP-6963 wallets + window.ethereum fallback.
  useEffect(() => {
    const byId = new Map<string, DiscoveredWallet>();

    function sync() {
      const next = Array.from(byId.values());
      walletsRef.current = next;
      setWallets(next);
    }

    function onAnnounce(ev: Event) {
      const { info, provider: p } = (ev as EIP6963AnnounceEvent).detail ?? {};
      if (!info || !p) return;
      const id = info.rdns || info.uuid;
      if (!byId.has(id)) {
        byId.set(id, { id, name: info.name, icon: info.icon, provider: p });
        sync();
      }
    }

    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));

    // Fallback for in-app browsers (Base app, mobile wallets) that inject
    // window.ethereum without EIP-6963.
    const fallbackTimer = window.setTimeout(() => {
      if (byId.size === 0) {
        for (const w of getInjectedFallbacks()) {
          if (!byId.has(w.id)) byId.set(w.id, w);
        }
        if (byId.size > 0) sync();
      }
    }, 150);

    return () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
    };
  }, []);

  // Silently restore previously authorized account on load (no popup).
  useEffect(() => {
    if (address || wallets.length === 0) return;
    try {
      if (localStorage.getItem(DISCONNECTED_KEY) === "1") return;
    } catch {
      // ignore storage access issues
    }

    let cancelled = false;
    (async () => {
      let preferredId: string | null = null;
      try {
        preferredId = localStorage.getItem(LAST_WALLET_KEY);
      } catch {
        // ignore
      }

      const candidates = preferredId
        ? [
            ...wallets.filter((w) => w.id === preferredId),
            ...wallets.filter((w) => w.id !== preferredId),
          ]
        : wallets;

      for (const w of candidates) {
        try {
          const accounts = (await w.provider.request({
            method: "eth_accounts",
          })) as unknown[];
          const addr = normalizeAddress(accounts?.[0]);
          if (addr && !cancelled) {
            setAddress(addr);
            setProvider(w.provider);
            return;
          }
        } catch {
          // try next discovered provider
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [wallets, address]);

  // Listen for account switches or disconnects inside the wallet.
  useEffect(() => {
    if (!provider || typeof provider.on !== "function") return;
    const onAccountsChanged = (accounts: string[]) => {
      const next = normalizeAddress(accounts?.[0]);
      setAddress(next);
      if (!next) setProvider(null);
    };
    provider.on("accountsChanged", onAccountsChanged);
    return () => {
      provider.removeListener?.("accountsChanged", onAccountsChanged);
    };
  }, [provider]);

  const closePicker = useCallback((result: WalletSession | null) => {
    setPickerOpen(false);
    setPickerError(null);
    const resolve = pendingResolveRef.current;
    pendingResolveRef.current = null;
    resolve?.(result);
  }, []);

  // Close modal on Escape.
  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePicker(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen, closePicker]);

  const connectWithWallet = useCallback(
    async (w: DiscoveredWallet): Promise<WalletSession | null> => {
      setIsConnecting(true);
      setPickerError(null);
      try {
        const accounts = (await w.provider.request({
          method: "eth_requestAccounts",
        })) as unknown[];
        const addr = normalizeAddress(accounts?.[0]);
        if (!addr) throw new Error("No account returned by wallet.");
        setAddress(addr);
        setProvider(w.provider);
        try {
          localStorage.setItem(LAST_WALLET_KEY, w.id);
          localStorage.removeItem(DISCONNECTED_KEY);
        } catch {
          // ignore
        }
        const session: WalletSession = { address: addr, provider: w.provider };
        closePicker(session);
        return session;
      } catch (e) {
        const msg =
          e instanceof Error
            ? e.message
            : typeof e === "object" && e && "message" in e
              ? String((e as { message: unknown }).message)
              : "Connection cancelled.";
        if (pickerOpen) {
          setPickerError(msg.slice(0, 140));
          return null;
        }
        throw e;
      } finally {
        setIsConnecting(false);
      }
    },
    [closePicker, pickerOpen]
  );

  const connect = useCallback(async (): Promise<WalletSession | null> => {
    if (address && provider) return { address, provider };

    const available =
      walletsRef.current.length > 0
        ? walletsRef.current
        : getInjectedFallbacks();

    if (available.length === 1) {
      return connectWithWallet(available[0]);
    }

    // 0 or 2+ wallets: open picker modal and resolve when user picks or closes.
    setWallets(available);
    setPickerError(null);
    setPickerOpen(true);
    return new Promise<WalletSession | null>((resolve) => {
      pendingResolveRef.current = resolve;
    });
  }, [address, provider, connectWithWallet]);

  const disconnect = useCallback(() => {
    setAddress(null);
    setProvider(null);
    try {
      localStorage.setItem(DISCONNECTED_KEY, "1");
    } catch {
      // ignore
    }
  }, []);

  const currentUrl =
    typeof window !== "undefined" ? window.location.href : "";

  return (
    <WalletContext.Provider
      value={{ address, provider, isConnecting, connect, disconnect }}
    >
      {children}

      {pickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Connect wallet"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onClick={() => closePicker(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-base-border bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-base-text">
                Connect Wallet
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => closePicker(null)}
                className="rounded-full px-2 py-0.5 text-base-mute hover:bg-base-panel hover:text-base-text transition-colors"
              >
                ✕
              </button>
            </div>

            {wallets.length > 0 ? (
              <div className="flex flex-col gap-2">
                {wallets.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    disabled={isConnecting}
                    onClick={() => void connectWithWallet(w)}
                    className="flex items-center gap-3 w-full rounded-xl border border-base-border bg-base-panel/60 hover:bg-base-panel px-4 py-3 text-left text-sm font-semibold text-base-text disabled:opacity-60 transition-colors"
                  >
                    {w.icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={w.icon}
                        alt=""
                        width={24}
                        height={24}
                        className="w-6 h-6 rounded-md shrink-0"
                      />
                    ) : (
                      <span className="w-6 h-6 rounded-md bg-base-blue/10 text-base-blue flex items-center justify-center text-xs font-mono shrink-0">
                        W
                      </span>
                    )}
                    <span className="truncate">{w.name}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-3 text-sm text-base-mute">
                <p>
                  No browser wallet detected. Open this page in Coinbase Wallet
                  / Base app or install a wallet extension:
                </p>
                <div className="flex flex-col gap-2">
                  <a
                    href={`https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(currentUrl)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between rounded-xl border border-base-border bg-base-panel/60 hover:bg-base-panel px-4 py-3 font-semibold text-base-text transition-colors"
                  >
                    <span>Coinbase Wallet / Base app</span>
                    <span aria-hidden>→</span>
                  </a>
                  <a
                    href="https://metamask.io/download/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between rounded-xl border border-base-border bg-base-panel/60 hover:bg-base-panel px-4 py-3 font-semibold text-base-text transition-colors"
                  >
                    <span>MetaMask</span>
                    <span aria-hidden>→</span>
                  </a>
                </div>
              </div>
            )}

            {pickerError && (
              <p className="mt-3 text-xs text-base-red font-mono break-words">
                {pickerError}
              </p>
            )}
          </div>
        </div>
      )}
    </WalletContext.Provider>
  );
}
