import {
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
  type Hash,
} from "viem";
import { base } from "viem/chains";
import { baseClient } from "./basenames";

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
  {
    name: "mintPrice",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    name: "nextTokenId",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

// Default fallback matching the contract's current on-chain `mintPrice`
// (0.0006 ETH ≈ $1). The UI also reads `mintPrice()` live from the contract so
// future `setMintPrice()` changes take effect automatically without a redeploy.
export const MINT_PRICE_WEI = 600_000_000_000_000n;
export const MINT_PRICE_ETH = 0.0006;

export type MintContractStats = {
  mintPriceWei: bigint;
  totalMinted: number;
};

export async function getMintContractStats(): Promise<MintContractStats | null> {
  try {
    const [mintPriceWei, nextTokenId] = await Promise.all([
      baseClient.readContract({
        address: CARD_CONTRACT_ADDRESS,
        abi: CARD_CONTRACT_ABI,
        functionName: "mintPrice",
      }),
      baseClient.readContract({
        address: CARD_CONTRACT_ADDRESS,
        abi: CARD_CONTRACT_ABI,
        functionName: "nextTokenId",
      }),
    ]);
    return {
      mintPriceWei,
      totalMinted: Number(nextTokenId),
    };
  } catch (e) {
    console.warn("[mint] Failed to read contract stats:", e);
    return null;
  }
}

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
  unitPriceWei?: bigint;
}): Promise<Hash> {
  const {
    provider,
    account,
    metadataUri,
    quantity,
    unitPriceWei = MINT_PRICE_WEI,
  } = params;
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
    value: unitPriceWei * BigInt(quantity),
  });
}
