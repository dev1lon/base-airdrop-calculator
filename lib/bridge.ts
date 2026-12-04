// Canonical Base Bridge ETH deposit detection (100% free):
//   1. Primary: Ethereum L1 logs via Routescan's public Etherscan-compatible
//      API (no API key, CORS *, per-visitor IP quota). Queries both official
//      Base L1 deposit contracts in parallel from Base's L1 genesis block:
//        - L1StandardBridge (`ETHBridgeInitiated`)
//        - OptimismPortal   (`TransactionDeposited`, direct ETH deposits)
//   2. Fallback: same-origin `/api/scan/?action=bridge` backed by Envio
//      HyperSync (`L2StandardBridge.ETHBridgeFinalized`) whenever Routescan is
//      rate-limited, times out, or errors.

const ROUTESCAN_L1_API =
  "https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api";
// Ethereum L1 block right before Base mainnet genesis (Jun 2023).
const BASE_L1_GENESIS_BLOCK = "17481768";

// Official Base L1 bridge contracts on Ethereum mainnet.
const L1_STANDARD_BRIDGE = "0x3154Cf16ccdb4C6d922629664174b904d80F2C35";
const OPTIMISM_PORTAL = "0x49048044D57e1C92A77f79988d21Fa8fAF74E97e";

// keccak256("ETHBridgeInitiated(address,address,uint256,bytes)")
const ETH_BRIDGE_INITIATED =
  "0x2849b43074093a05396b6f2a937dee8565b15a48a7b3d4bffb732a5017380af5";
// keccak256("TransactionDeposited(address,address,uint256,bytes)")
const TRANSACTION_DEPOSITED =
  "0xb3813568d9991fc951961fcb4c784893574240a28925604d09fc577c55bb7c32";

const ROUTESCAN_TIMEOUT_MS = 6_000;
const FALLBACK_TIMEOUT_MS = 8_000;
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;

let routescanCooldownUntil = 0;

function toTopic(address: string): string {
  return "0x000000000000000000000000" + address.toLowerCase().replace(/^0x/, "");
}

function parseHexWord(hex: string | undefined): bigint {
  if (!hex || hex.length !== 64) return 0n;
  try {
    return BigInt("0x" + hex);
  } catch {
    return 0n;
  }
}

type LogEntry = { address?: string; data?: string; transactionHash?: string };

export type BridgeResult = { hasBridged: boolean; ethWei: bigint };

async function fetchRoutescanLogs(
  contract: string,
  topic0: string,
  toAddrTopic: string
): Promise<LogEntry[] | null> {
  const url =
    `${ROUTESCAN_L1_API}?module=logs&action=getLogs` +
    `&fromBlock=${BASE_L1_GENESIS_BLOCK}&toBlock=latest` +
    `&address=${contract}` +
    `&topic0=${topic0}&topic2=${toAddrTopic}&topic0_2_opr=and`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ROUTESCAN_TIMEOUT_MS);
  try {
    const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
    if (res.status === 429) {
      routescanCooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
      return null;
    }
    if (!res.ok) return null;

    const json = (await res.json()) as {
      status?: string;
      message?: string;
      result?: unknown;
    };

    if (Array.isArray(json.result)) {
      if (json.status === "1" || /no records found/i.test(json.message ?? "")) {
        return json.result as LogEntry[];
      }
      return null;
    }

    if (
      typeof json.result === "string" &&
      /rate limit|max calls|too many/i.test(json.result)
    ) {
      routescanCooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getCanonicalBridgeFree(
  address: string
): Promise<BridgeResult | null> {
  if (Date.now() < routescanCooldownUntil) return null;

  const toAddrTopic = toTopic(address);
  const [l1BridgeLogs, portalLogs] = await Promise.all([
    fetchRoutescanLogs(L1_STANDARD_BRIDGE, ETH_BRIDGE_INITIATED, toAddrTopic),
    fetchRoutescanLogs(OPTIMISM_PORTAL, TRANSACTION_DEPOSITED, toAddrTopic),
  ]);

  if (!l1BridgeLogs || !portalLogs) return null;

  const seenTx = new Set<string>();
  let ethWei = 0n;
  let hasBridged = false;

  for (const log of l1BridgeLogs) {
    const amount = parseHexWord(log.data?.slice(2, 66));
    if (log.transactionHash) seenTx.add(log.transactionHash.toLowerCase());
    if (amount > 0n) {
      hasBridged = true;
      ethWei += amount;
    }
  }

  for (const log of portalLogs) {
    const txHash = log.transactionHash?.toLowerCase();
    if (txHash && seenTx.has(txHash)) continue;
    const mint = parseHexWord(log.data?.slice(130, 194));
    if (mint > 0n) {
      hasBridged = true;
      ethWei += mint;
    }
  }

  return { hasBridged, ethWei };
}

async function getCanonicalBridgeHyperSync(
  address: string
): Promise<BridgeResult | null> {
  if (typeof window === "undefined") return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FALLBACK_TIMEOUT_MS);
  try {
    const url = `/api/scan/?module=account&action=bridge&address=${encodeURIComponent(address)}`;
    const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { status?: string; result?: LogEntry[] };
    if (json.status !== "1" || !Array.isArray(json.result)) return null;

    const seenTx = new Set<string>();
    let ethWei = 0n;
    let hasBridged = false;
    const l1Lower = L1_STANDARD_BRIDGE.toLowerCase();

    for (const log of json.result) {
      if (log.address?.toLowerCase() !== l1Lower) continue;
      const amount = parseHexWord(log.data?.slice(2, 66));
      if (log.transactionHash) seenTx.add(log.transactionHash.toLowerCase());
      if (amount > 0n) {
        hasBridged = true;
        ethWei += amount;
      }
    }
    for (const log of json.result) {
      if (log.address?.toLowerCase() === l1Lower) continue;
      const txHash = log.transactionHash?.toLowerCase();
      if (txHash && seenTx.has(txHash)) continue;
      const mint = parseHexWord(log.data?.slice(130, 194));
      if (mint > 0n) {
        hasBridged = true;
        ethWei += mint;
      }
    }
    return { hasBridged, ethWei };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getCanonicalBridge(
  address: string
): Promise<BridgeResult | null> {
  const free = await getCanonicalBridgeFree(address);
  if (free !== null) return free;
  console.warn("[bridge] Routescan L1 unavailable, falling back to HyperSync");
  return getCanonicalBridgeHyperSync(address);
}
