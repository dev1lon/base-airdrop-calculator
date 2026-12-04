import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 25;

// Explorer proxy with Envio HyperSync as primary free backend.
//
// Why HyperSync first:
//   - Blockscout's public host (`base.blockscout.com`) sits behind Cloudflare
//     403 challenges and its keyed Pro tier returns 402 once credits run out.
//   - Etherscan V2's free tier dropped Base (8453).
//   - Envio HyperSync (`base.hypersync.xyz/query`) offers a free tier with no
//     credit card and no monthly volume cap, returning full Base history in
//     ~300–500 ms. Results are cached at the Vercel CDN for 5 minutes.

const HYPERSYNC_BASE_URL = "https://base.hypersync.xyz/query";
const HYPERSYNC_ETH_URL = "https://eth.hypersync.xyz/query";
const ETHERSCAN_V2 = "https://api.etherscan.io/v2/api";
const BASE_CHAIN_ID = "8453";
const BLOCKSCOUT = "https://base.blockscout.com/api";
const BLOCKSCOUT_PRO = "https://api.blockscout.com/v2/api";

// ERC-20 Transfer(address indexed from, address indexed to, uint256 value)
const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

// Official Base L2StandardBridge (for incoming ERC-20 bridge deposits).
const L2_STANDARD_BRIDGE = "0x4200000000000000000000000000000000000010";
// Official Base L1 bridge contracts on Ethereum mainnet (from Base L1 genesis).
const BASE_L1_GENESIS_BLOCK = 17481768;
const L1_STANDARD_BRIDGE = "0x3154cf16ccdb4c6d922629664174b904d80f2c35";
const OPTIMISM_PORTAL = "0x49048044d57e1c92a77f79988d21fa8faf74e97e";
const ETH_BRIDGE_INITIATED_TOPIC =
  "0x2849b43074093a05396b6f2a937dee8565b15a48a7b3d4bffb732a5017380af5";
const TRANSACTION_DEPOSITED_TOPIC =
  "0xb3813568d9991fc951961fcb4c784893574240a28925604d09fc577c55bb7c32";

// Exact decimals for the valued tokens in lib/pricing.ts (all other ERC-20s
// are valued at $0 and only contribute timestamps, so default "18" is safe).
const KNOWN_TOKEN_DECIMALS: Record<string, string> = {
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": "6", // USDC
  "0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca": "6", // USDbC
  "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2": "6", // USDT
  "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf": "8", // cbBTC
};

const ALLOWED_ACTIONS = new Set([
  "history",
  "txlist",
  "txlistinternal",
  "tokentx",
  "balance",
  "bridge",
]);

const FORWARDED_PARAMS = [
  "module",
  "action",
  "address",
  "startblock",
  "endblock",
  "sort",
  "page",
  "offset",
  "tag",
];

const UPSTREAM_TIMEOUT_MS = 5_000;
const HYPERSYNC_REQ_TIMEOUT_MS = 10_000;
const ALCHEMY_TIMEOUT_MS = 8_000;
const UPSTREAM_ATTEMPTS = 2;
const RETRY_DELAY_MS = 350;
const TOTAL_BUDGET_MS = 8_000;
const HYPERSYNC_BUDGET_MS = 12_000;
// Keep page count tight so one mega-whale wallet never exhausts the free
// 60-second HyperSync fair-use window (scoring maxes out at 100 txs / 9 months).
const MAX_HYPERSYNC_PAGES = 4;
const MAX_TX_ROWS = 1_000;
const MAX_TOKEN_ROWS = 1_000;

let hsKeyCursor = 0;
let alchemyKeyCursor = 0;

function parseEnvList(...names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    const raw = process.env[name];
    if (!raw) continue;
    for (const part of raw.split(/[\s,;]+/)) {
      const v = part.trim();
      if (v && !seen.has(v)) {
        seen.add(v);
        out.push(v);
      }
    }
  }
  return out;
}

function rotate<T>(items: T[], cursor: number): T[] {
  if (items.length <= 1) return items;
  const start = cursor % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

function toAlchemyUrl(keyOrUrl: string): string {
  if (/^https?:\/\//i.test(keyOrUrl)) return keyOrUrl;
  return `https://base-mainnet.g.alchemy.com/v2/${keyOrUrl}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toDecString(v: unknown): string {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v).toString();
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string" && v.length > 0) {
    try {
      return BigInt(v).toString();
    } catch {
      return "0";
    }
  }
  return "0";
}

function toNum(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.length > 0) {
    const n =
      v.startsWith("0x") || v.startsWith("0X") ? parseInt(v, 16) : Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function toTopicAddr(addr: string): string {
  return "0x000000000000000000000000" + addr.toLowerCase().replace(/^0x/, "");
}

function topicToAddr(topic: unknown): string {
  if (typeof topic !== "string" || topic.length < 42) return "";
  return "0x" + topic.slice(-40).toLowerCase();
}

function parseLogWord(data: unknown): string {
  if (typeof data !== "string" || !data.startsWith("0x") || data.length < 66) {
    return "0";
  }
  try {
    return BigInt("0x" + data.slice(2, 66)).toString();
  } catch {
    return "0";
  }
}

type HsBlock = { number?: number | string; timestamp?: number | string };
type HsTx = {
  block_number?: number | string;
  hash?: string;
  from?: string;
  to?: string | null;
  value?: string | number;
  input?: string;
};
type HsLog = {
  block_number?: number | string;
  transaction_hash?: string;
  address?: string;
  topic0?: string;
  topic1?: string;
  topic2?: string;
  topics?: string[];
  data?: string;
};
type HsBatch = {
  blocks?: HsBlock[];
  transactions?: HsTx[];
  logs?: HsLog[];
};
type HsResponse = {
  archive_height?: number | null;
  next_block?: number;
  data?: HsBatch[] | HsBatch;
};

async function fetchUpstream(
  url: string,
  timeoutMs: number,
  init?: RequestInit
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { cache: "no-store", ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function queryHyperSyncAction(
  action: "history" | "txlist" | "tokentx" | "bridge",
  address: string,
  token: string,
  tried: string[],
  allowRetry429: boolean
): Promise<unknown | null> {
  const lower = address.toLowerCase();
  const addrTopic = toTopicAddr(lower);

  const startedAt = Date.now();
  let fromBlock = action === "bridge" ? BASE_L1_GENESIS_BLOCK : 0;
  const endpoint = action === "bridge" ? HYPERSYNC_ETH_URL : HYPERSYNC_BASE_URL;
  const blockTs = new Map<number, string>();
  const txRows: unknown[] = [];
  const tokenRows: unknown[] = [];
  const bridgeRows: unknown[] = [];
  let retried429 = false;

  for (let page = 0; page < MAX_HYPERSYNC_PAGES; page++) {
    const remainingMs = HYPERSYNC_BUDGET_MS - (Date.now() - startedAt);
    if (remainingMs < 1_000) break;

    let body: Record<string, unknown>;
    if (action === "history") {
      // Single combined pass: fetches the user's outgoing transactions AND
      // joined ERC-20 Transfer logs in ONE HyperSync query. Filtering only
      // `from: [lower]` skips incoming spam transfers, speeding up queries
      // 2-5x and preserving the free 60-second HyperSync fair-use budget.
      body = {
        from_block: fromBlock,
        transactions: [{ from: [lower] }],
        join_mode: "JoinAll",
        field_selection: {
          block: ["number", "timestamp"],
          transaction: ["block_number", "hash", "from", "to", "value", "input"],
          log: [
            "block_number",
            "transaction_hash",
            "address",
            "topic0",
            "topic1",
            "topic2",
            "data",
          ],
        },
        max_num_transactions: MAX_TX_ROWS,
      };
    } else if (action === "txlist") {
      body = {
        from_block: fromBlock,
        transactions: [{ from: [lower] }],
        field_selection: {
          block: ["number", "timestamp"],
          transaction: ["block_number", "hash", "from", "to", "value", "input"],
        },
        max_num_transactions: MAX_TX_ROWS,
      };
    } else if (action === "tokentx") {
      body = {
        from_block: fromBlock,
        transactions: [{ from: [lower] }],
        join_mode: "JoinAll",
        field_selection: {
          block: ["number", "timestamp"],
          log: [
            "block_number",
            "transaction_hash",
            "address",
            "topic0",
            "topic1",
            "topic2",
            "data",
          ],
        },
        max_num_transactions: MAX_TX_ROWS,
      };
    } else {
      body = {
        from_block: fromBlock,
        logs: [
          {
            address: [L1_STANDARD_BRIDGE],
            topics: [[ETH_BRIDGE_INITIATED_TOPIC], [], [addrTopic]],
          },
          {
            address: [OPTIMISM_PORTAL],
            topics: [[TRANSACTION_DEPOSITED_TOPIC], [], [addrTopic]],
          },
        ],
        field_selection: {
          log: ["address", "transaction_hash", "data"],
        },
        max_num_logs: 500,
      };
    }

    let res: Response;
    try {
      res = await fetchUpstream(
        endpoint,
        Math.min(HYPERSYNC_REQ_TIMEOUT_MS, remainingMs),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        }
      );
    } catch {
      tried.push("hypersync:timeout");
      if (page > 0) break;
      return null;
    }

    if (res.status === 429 && allowRetry429 && !retried429 && remainingMs > 3_000) {
      retried429 = true;
      tried.push("hypersync:429-retry");
      await sleep(1_500);
      page--;
      continue;
    }

    if (!res.ok) {
      let detail = "";
      try {
        detail = (await res.text()).replace(/\s+/g, " ").slice(0, 60);
      } catch {}
      tried.push(`hypersync:${res.status}${detail ? `:${detail}` : ""}`);
      if (page > 0) break;
      return null;
    }

    const json = (await res.json()) as HsResponse;
    const batches: HsBatch[] = Array.isArray(json.data)
      ? json.data
      : json.data
        ? [json.data]
        : [];

    for (const batch of batches) {
      for (const b of batch.blocks ?? []) {
        const num = toNum(b.number);
        if (num > 0 || b.number === 0) {
          blockTs.set(num, toDecString(b.timestamp));
        }
      }

      if (action === "history" || action === "txlist") {
        for (const tx of batch.transactions ?? []) {
          const blk = toNum(tx.block_number);
          const rawInput = tx.input ?? "0x";
          const input = rawInput.length > 10 ? rawInput.slice(0, 10) : rawInput;
          txRows.push({
            blockNumber: String(blk),
            timeStamp: blockTs.get(blk) ?? "0",
            hash: tx.hash ?? "",
            from: (tx.from ?? "").toLowerCase(),
            to: (tx.to ?? "").toLowerCase(),
            value: toDecString(tx.value),
            gasUsed: "0",
            isError: "0",
            txreceipt_status: "1",
            contractAddress: "",
            input,
          });
        }
      }

      if (action === "history" || action === "tokentx") {
        for (const log of batch.logs ?? []) {
          const t0 = (log.topic0 ?? log.topics?.[0] ?? "").toLowerCase();
          if (t0 !== ERC20_TRANSFER_TOPIC) continue;
          const t1 = log.topic1 ?? log.topics?.[1];
          const t2 = log.topic2 ?? log.topics?.[2];
          const from = topicToAddr(t1);
          const to = topicToAddr(t2);
          if (from !== lower && !(from === L2_STANDARD_BRIDGE && to === lower)) {
            continue;
          }
          const value = parseLogWord(log.data);
          if (value === "0") continue;
          const blk = toNum(log.block_number);
          const contract = (log.address ?? "").toLowerCase();
          tokenRows.push({
            blockNumber: String(blk),
            timeStamp: blockTs.get(blk) ?? "0",
            hash: log.transaction_hash ?? "",
            from,
            to,
            value,
            contractAddress: contract,
            tokenSymbol: "",
            tokenDecimal: KNOWN_TOKEN_DECIMALS[contract] ?? "18",
          });
        }
      }

      if (action === "bridge") {
        for (const log of batch.logs ?? []) {
          bridgeRows.push({
            address: (log.address ?? "").toLowerCase(),
            transactionHash: log.transaction_hash ?? "",
            data: log.data ?? "0x",
          });
        }
      }
    }

    const nextBlock = typeof json.next_block === "number" ? json.next_block : 0;
    const height =
      typeof json.archive_height === "number" ? json.archive_height : 0;

    if (
      ((action === "history" || action === "txlist") &&
        txRows.length >= MAX_TX_ROWS) ||
      (action === "tokentx" && tokenRows.length >= MAX_TOKEN_ROWS)
    ) {
      break;
    }
    if (nextBlock <= fromBlock || (height > 0 && nextBlock >= height)) {
      break;
    }
    fromBlock = nextBlock;
  }

  if (action === "history") return { normal: txRows, tokens: tokenRows };
  if (action === "txlist") return txRows;
  if (action === "tokentx") return tokenRows;
  return bridgeRows;
}

type AlchemyTransfer = {
  blockNum?: string;
  hash?: string;
  from?: string;
  to?: string | null;
  value?: number | null;
  asset?: string | null;
  category?: string;
  rawContract?: {
    value?: string | null;
    address?: string | null;
    decimal?: string | null;
  };
  metadata?: {
    blockTimestamp?: string;
  };
};

async function fetchAlchemyTransfers(
  url: string,
  params: Record<string, unknown>,
  tried: string[]
): Promise<AlchemyTransfer[] | null> {
  try {
    const res = await fetchUpstream(url, ALCHEMY_TIMEOUT_MS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "alchemy_getAssetTransfers",
        params: [params],
      }),
    });
    if (!res.ok) {
      tried.push(`alchemy:${res.status}`);
      return null;
    }
    const json = (await res.json()) as {
      result?: { transfers?: AlchemyTransfer[] };
      error?: { message?: string };
    };
    if (json.error || !json.result) {
      tried.push(`alchemy:err`);
      return null;
    }
    return json.result.transfers ?? [];
  } catch {
    tried.push("alchemy:timeout");
    return null;
  }
}

function isoToUnixSec(iso: string | undefined): string {
  if (!iso) return "0";
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? String(Math.floor(ms / 1000)) : "0";
}

function ethFloatToWeiDec(val: number | null | undefined): string {
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) return "0";
  return BigInt(Math.round(val * 1e9)) * 1_000_000_000n + "";
}

async function queryAlchemyHistory(
  address: string,
  alchemyUrl: string,
  tried: string[]
): Promise<{ normal: unknown[]; tokens: unknown[] } | null> {
  const lower = address.toLowerCase();
  const [outgoing, bridgedErc20] = await Promise.all([
    fetchAlchemyTransfers(
      alchemyUrl,
      {
        fromBlock: "0x0",
        toBlock: "latest",
        fromAddress: lower,
        category: ["external", "erc20", "erc721", "erc1155"],
        excludeZeroValue: false,
        withMetadata: true,
        order: "desc",
        maxCount: "0x3e8",
      },
      tried
    ),
    fetchAlchemyTransfers(
      alchemyUrl,
      {
        fromBlock: "0x0",
        toBlock: "latest",
        fromAddress: L2_STANDARD_BRIDGE,
        toAddress: lower,
        category: ["erc20"],
        excludeZeroValue: true,
        withMetadata: true,
        order: "desc",
        maxCount: "0xc8",
      },
      tried
    ),
  ]);

  if (!outgoing) return null;

  const txByHash = new Map<
    string,
    {
      blockNumber: string;
      timeStamp: string;
      hash: string;
      from: string;
      to: string;
      value: string;
      gasUsed: string;
      isError: string;
      txreceipt_status: string;
      contractAddress: string;
      input: string;
    }
  >();
  const tokens: unknown[] = [];

  for (const t of outgoing) {
    const hash = (t.hash ?? "").toLowerCase();
    const blk = String(toNum(t.blockNum));
    const ts = isoToUnixSec(t.metadata?.blockTimestamp);
    const cat = t.category ?? "";
    const toAddr = (t.to ?? "").toLowerCase();
    const contractAddr = (t.rawContract?.address ?? "").toLowerCase();

    if (cat === "erc20") {
      const decRaw = t.rawContract?.decimal;
      const dec = decRaw
        ? String(toNum(decRaw))
        : (KNOWN_TOKEN_DECIMALS[contractAddr] ?? "18");
      tokens.push({
        blockNumber: blk,
        timeStamp: ts,
        hash,
        from: lower,
        to: toAddr,
        value: toDecString(t.rawContract?.value),
        contractAddress: contractAddr,
        tokenSymbol: t.asset ?? "",
        tokenDecimal: dec,
      });
    }

    if (!hash) continue;
    const isExt = cat === "external";
    const weiVal = isExt
      ? t.rawContract?.value
        ? toDecString(t.rawContract.value)
        : ethFloatToWeiDec(t.value)
      : "0";
    // Treat token/NFT transfers and 0-ETH calls as contract interactions so
    // `contractCount` reflects smart-contract usage accurately.
    const isContractCall = !isExt || weiVal === "0";
    const existing = txByHash.get(hash);
    if (!existing) {
      txByHash.set(hash, {
        blockNumber: blk,
        timeStamp: ts,
        hash,
        from: lower,
        to: isExt ? toAddr : contractAddr || toAddr,
        value: weiVal,
        gasUsed: "0",
        isError: "0",
        txreceipt_status: "1",
        contractAddress: "",
        input: isContractCall ? "0x01" : "0x",
      });
    } else {
      if (isExt && weiVal !== "0") existing.value = weiVal;
      if (isContractCall) existing.input = "0x01";
    }
  }

  for (const t of bridgedErc20 ?? []) {
    const contractAddr = (t.rawContract?.address ?? "").toLowerCase();
    const decRaw = t.rawContract?.decimal;
    const dec = decRaw
      ? String(toNum(decRaw))
      : (KNOWN_TOKEN_DECIMALS[contractAddr] ?? "18");
    tokens.push({
      blockNumber: String(toNum(t.blockNum)),
      timeStamp: isoToUnixSec(t.metadata?.blockTimestamp),
      hash: (t.hash ?? "").toLowerCase(),
      from: L2_STANDARD_BRIDGE,
      to: lower,
      value: toDecString(t.rawContract?.value),
      contractAddress: contractAddr,
      tokenSymbol: t.asset ?? "",
      tokenDecimal: dec,
    });
  }

  return { normal: Array.from(txByHash.values()), tokens };
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const action = params.get("action") ?? "";
  const address = params.get("address") ?? "";

  if (params.get("module") !== "account" || !ALLOWED_ACTIONS.has(action)) {
    return NextResponse.json(
      { status: "0", message: "Unsupported request", result: null },
      { status: 400 }
    );
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return NextResponse.json(
      { status: "0", message: "Invalid address", result: null },
      { status: 400 }
    );
  }

  const tried: string[] = [];
  const hypersyncTokens = rotate(
    parseEnvList("HYPERSYNC_API_TOKENS", "HYPERSYNC_API_TOKEN"),
    hsKeyCursor++
  );
  const alchemyUrls = rotate(
    parseEnvList("ALCHEMY_API_KEYS", "ALCHEMY_API_KEY").map(toAlchemyUrl),
    alchemyKeyCursor++
  );

  // 1. Primary free backend: Envio HyperSync (rotates across token pool).
  if (
    hypersyncTokens.length > 0 &&
    (action === "history" ||
      action === "txlist" ||
      action === "tokentx" ||
      action === "bridge")
  ) {
    const hasFallback = alchemyUrls.length > 0 && action !== "bridge";
    for (let i = 0; i < hypersyncTokens.length; i++) {
      const token = hypersyncTokens[i];
      const isLast = i === hypersyncTokens.length - 1 && !hasFallback;
      const hsResult = await queryHyperSyncAction(
        action,
        address,
        token,
        tried,
        isLast
      );
      if (hsResult !== null) {
        return NextResponse.json(
          { status: "1", message: "OK", result: hsResult },
          {
            headers: {
              "Cache-Control":
                "public, s-maxage=3600, stale-while-revalidate=7200",
              "x-scan-upstream": "hypersync",
              "x-scan-tried": [...tried, "hypersync:ok"].join(","),
            },
          }
        );
      }
    }
  }

  // 2. Second free backend: Alchemy Base (`alchemy_getAssetTransfers`, 30M
  //    CU/mo free per key). Activates automatically on HyperSync 429/outage.
  if (
    alchemyUrls.length > 0 &&
    (action === "history" || action === "txlist" || action === "tokentx")
  ) {
    for (const alchemyUrl of alchemyUrls) {
      const alch = await queryAlchemyHistory(address, alchemyUrl, tried);
      if (alch !== null) {
        const result =
          action === "history"
            ? alch
            : action === "txlist"
              ? alch.normal
              : alch.tokens;
        return NextResponse.json(
          { status: "1", message: "OK", result },
          {
            headers: {
              "Cache-Control":
                "public, s-maxage=3600, stale-while-revalidate=7200",
              "x-scan-upstream": "alchemy",
              "x-scan-tried": [...tried, "alchemy:ok"].join(","),
            },
          }
        );
      }
    }
  }

  // `history` and `bridge` are HyperSync/Alchemy-only; don't forward to Blockscout.
  if (action === "history" || action === "bridge") {
    return NextResponse.json(
      { status: "0", message: "History index unavailable", result: null },
      {
        status: 503,
        headers: {
          "x-scan-tried": tried.join(",") || "no-index-keys",
        },
      }
    );
  }

  // 2. Fallback explorer chain (Blockscout Pro -> Blockscout Public -> Etherscan).
  const key = process.env.BASESCAN_API_KEY?.trim();
  const blockscoutKey = process.env.BLOCKSCOUT_API_KEY?.trim();

  const etherscanUrl = new URL(ETHERSCAN_V2);
  etherscanUrl.searchParams.set("chainid", BASE_CHAIN_ID);
  for (const name of FORWARDED_PARAMS) {
    const value = params.get(name);
    if (value !== null) etherscanUrl.searchParams.set(name, value);
  }
  if (key) etherscanUrl.searchParams.set("apikey", key);

  const blockscoutUrl = new URL(BLOCKSCOUT);
  for (const name of FORWARDED_PARAMS) {
    const value = params.get(name);
    if (value !== null) blockscoutUrl.searchParams.set(name, value);
  }

  const blockscoutProUrl = new URL(BLOCKSCOUT_PRO);
  blockscoutProUrl.searchParams.set("chain_id", BASE_CHAIN_ID);
  for (const name of FORWARDED_PARAMS) {
    const value = params.get(name);
    if (value !== null) blockscoutProUrl.searchParams.set(name, value);
  }
  if (blockscoutKey) blockscoutProUrl.searchParams.set("apikey", blockscoutKey);

  const targets: { url: string; name: string }[] = [
    ...(blockscoutKey
      ? [{ url: blockscoutProUrl.toString(), name: "blockscout-pro" }]
      : []),
    { url: blockscoutUrl.toString(), name: "blockscout-public" },
    ...(key ? [{ url: etherscanUrl.toString(), name: "etherscan" }] : []),
  ];

  let lastStatus = 502;
  let lastBody: unknown = null;
  const startedAt = Date.now();
  const remaining = () => TOTAL_BUDGET_MS - (Date.now() - startedAt);
  let budgetSpent = false;

  for (const { url: target, name: upstream } of targets) {
    if (budgetSpent) break;
    for (let attempt = 0; attempt < UPSTREAM_ATTEMPTS; attempt++) {
      if (attempt > 0) await sleep(RETRY_DELAY_MS * attempt);
      const attemptMs = Math.min(UPSTREAM_TIMEOUT_MS, remaining());
      if (attemptMs < 1_000) {
        tried.push("budget-exhausted");
        budgetSpent = true;
        break;
      }
      try {
        const res = await fetchUpstream(target, attemptMs);
        lastStatus = res.status;
        if (!res.ok) {
          tried.push(`${upstream}:${res.status}`);
          if (res.status >= 500 && attempt < UPSTREAM_ATTEMPTS - 1) continue;
          break;
        }

        const json = await res.json();
        lastBody = json;

        const body = json as {
          status?: string;
          message?: string;
          result?: unknown;
        };
        const reason = [
          typeof body.result === "string" ? body.result : "",
          body.message ?? "",
        ].join(" ");
        const refused =
          body.status !== "1" &&
          /rate limit|too many requests|max calls|invalid api key/i.test(reason);
        if (refused) {
          tried.push(`${upstream}:refused`);
          break;
        }

        return NextResponse.json(json, {
          headers: {
            "Cache-Control":
              "public, s-maxage=300, stale-while-revalidate=1800",
            "x-scan-upstream": upstream,
            "x-scan-tried": [...tried, `${upstream}:ok`].join(","),
          },
        });
      } catch {
        lastStatus = 504;
        tried.push(`${upstream}:timeout`);
      }
    }
  }

  return NextResponse.json(
    lastBody ?? {
      status: "0",
      message: "Explorer unavailable",
      result: null,
    },
    {
      status: lastStatus >= 400 ? lastStatus : 502,
      headers: { "x-scan-tried": tried.join(",") || "none" },
    }
  );
}
