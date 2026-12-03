// Canonical Base Bridge ETH deposit detection:
//   1. Free primary: Ethereum L1 logs via Routescan's public Etherscan-compatible
//      API (no API key, CORS *, per-visitor IP quota). Queries both official
//      Base L1 deposit contracts in parallel from Base's L1 genesis block:
//        - L1StandardBridge (`ETHBridgeInitiated`)
//        - OptimismPortal   (`TransactionDeposited`, direct ETH deposits)
//      Covering OptimismPortal also catches direct L1->L2 ETH deposits that do
//      not emit `ETHBridgeFinalized` on L2StandardBridge.
//   2. Automatic fallback: Ankr Advanced API (`ankr_getLogs` on L2StandardBridge)
//      whenever Routescan is rate-limited, times out, or errors — so reliability
//      is strictly higher than a single provider while avoiding Ankr spend on
//      normal checks.

import { ANKR_MULTICHAIN_URL } from "./ankr";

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

// L2 fallback constants (Ankr Advanced API).
const L2_STANDARD_BRIDGE = "0x4200000000000000000000000000000000000010";
// keccak256("ETHBridgeFinalized(address,address,uint256,bytes)")
const ETH_BRIDGE_FINALIZED =
  "0x31b2166ff604fc5672ea5df08a78081d2bc6d746cadce880747f3643d819e83d";

const ROUTESCAN_TIMEOUT_MS = 6_000;
const ANKR_TIMEOUT_MS = 10_000;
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

type LogEntry = { data?: string; transactionHash?: string };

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

  // Require both queries to succeed so we never return a partial/false-negative
  // bridge score — if either fails, fall through to Ankr.
  if (!l1BridgeLogs || !portalLogs) return null;

  const seenTx = new Set<string>();
  let ethWei = 0n;
  let hasBridged = false;

  for (const log of l1BridgeLogs) {
    // data layout: [amount (32 bytes)][extraData offset][...]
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
    // opaqueData is ABI-encoded bytes: [offset (32B)][len (32B)][mint (32B)]...
    const mint = parseHexWord(log.data?.slice(130, 194));
    if (mint > 0n) {
      hasBridged = true;
      ethWei += mint;
    }
  }

  return { hasBridged, ethWei };
}

async function getCanonicalBridgeAnkr(
  address: string
): Promise<BridgeResult | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ANKR_TIMEOUT_MS);
  try {
    const res = await fetch(ANKR_MULTICHAIN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "ankr_getLogs",
        params: {
          blockchain: "base",
          address: [L2_STANDARD_BRIDGE],
          topics: [[ETH_BRIDGE_FINALIZED], [], [toTopic(address)]],
          fromBlock: "earliest",
          toBlock: "latest",
        },
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      result?: { logs?: LogEntry[] };
      error?: unknown;
    };
    if (json.error || !json.result) return null;

    const logs = json.result.logs ?? [];
    let ethWei = 0n;
    for (const log of logs) {
      const amount = parseHexWord(log.data?.slice(2, 66));
      ethWei += amount;
    }
    return { hasBridged: logs.length > 0, ethWei };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Returns whether the address received any canonical Base Bridge ETH deposit
// and the total ETH (wei) bridged. Tries free L1 logs first, then falls back
// to Ankr L2 logs if Routescan is unavailable.
export async function getCanonicalBridge(
  address: string
): Promise<BridgeResult | null> {
  const free = await getCanonicalBridgeFree(address);
  if (free !== null) return free;
  console.warn("[bridge] Free L1 lookup unavailable, falling back to Ankr");
  return getCanonicalBridgeAnkr(address);
}
