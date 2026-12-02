import {
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
  type Hash,
} from "viem";
import { base } from "viem/chains";

export type { EIP1193Provider };

// CardNFT on Base — public, paid mint with mintBatch(uri, quantity).
export const CARD_CONTRACT_ADDRESS: Address =
  "0x30a2e809a4d5fC320cCfda39ec87e80b53d7975B";

export const CARD_CONTRACT_ABI = [
  {
    name: "mintBatch",
    type: "function",
    stateMutability: "payable",
    inputs: [
      { name: "uri", type: "string" },
      { name: "quantity", type: "uint256" },
    ],
    outputs: [{ name: "firstId", type: "uint256" }],
  },
] as const;

// 0.0016 ETH per card. Must stay in sync with the contract's on-chain
// `mintPrice` — a lower value here reverts as "Insufficient payment".
export const MINT_PRICE_WEI = 1_600_000_000_000_000n;
export const MINT_PRICE_ETH = 0.0016;

const BASE_CHAIN_HEX = `0x${base.id.toString(16)}`; // 0x2105

function errorCode(e: unknown): number | undefined {
  if (!e || typeof e !== "object") return undefined;
  const o = e as { code?: unknown; data?: { originalError?: { code?: unknown } } };
  if (typeof o.code === "number") return o.code;
  if (typeof o.data?.originalError?.code === "number") {
    return o.data.originalError.code;
  }
  return undefined;
}

// Switch the connected wallet to Base mainnet, adding the chain first if the
// wallet doesn't have Base configured yet.
export async function ensureBaseChain(provider: EIP1193Provider): Promise<void> {
  const current = (await provider.request({ method: "eth_chainId" })) as string;
  if (current?.toLowerCase() === BASE_CHAIN_HEX) return;

  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: BASE_CHAIN_HEX }],
    });
  } catch (e) {
    if (errorCode(e) !== 4902) throw e;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: BASE_CHAIN_HEX,
          chainName: base.name,
          nativeCurrency: base.nativeCurrency,
          rpcUrls: ["https://mainnet.base.org"],
          blockExplorerUrls: ["https://basescan.org"],
        },
      ],
    });
  }
}

export async function mintCards(params: {
  provider: EIP1193Provider;
  account: Address;
  metadataUri: string;
  quantity: number;
}): Promise<Hash> {
  const { provider, account, metadataUri, quantity } = params;
  await ensureBaseChain(provider);

  const walletClient = createWalletClient({
    account,
    chain: base,
    transport: custom(provider),
  });

  return walletClient.writeContract({
    address: CARD_CONTRACT_ADDRESS,
    abi: CARD_CONTRACT_ABI,
    functionName: "mintBatch",
    args: [metadataUri, BigInt(quantity)],
    value: MINT_PRICE_WEI * BigInt(quantity),
  });
}
