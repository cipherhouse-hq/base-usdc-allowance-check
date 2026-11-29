export const RPC_URL = 'https://mainnet.base.org';
export const FALLBACK_RPC_URLS = Object.freeze([
  'https://mainnet.base.org',
  'https://base-rpc.publicnode.com',
]);
export const CHAIN_ID = '0x2105';
export const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const MAX_UINT256 = (1n << 256n) - 1n;
const USDC_SCALE = 1_000_000n;

export const KNOWN_SPENDERS = Object.freeze([
  Object.freeze({
    id: 'permit2',
    name: 'Uniswap Permit2',
    address: '0x000000000022d473030f116ddee9f6b43ac78ba3',
    category: 'DEX Approval Hub',
  }),
  Object.freeze({
    id: 'uniswap-universal',
    name: 'Uniswap Universal Router',
    address: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
    category: 'DEX Router',
  }),
  Object.freeze({
    id: 'aerodrome',
    name: 'Aerodrome Router',
    address: '0xcf77a3ba9a5ca399b7c97c74d54e5b1beb874e43',
    category: 'Base DEX',
  }),
  Object.freeze({
    id: 'aave-v3',
    name: 'Aave V3 Base Pool',
    address: '0xa238dd80c259a72e81d7e4664a9801593f98d1c5',
    category: 'Lending Pool',
  }),
  Object.freeze({
    id: '1inch-v6',
    name: '1inch Router v6',
    address: '0x111111125421ca6dc452d289314280a0f8842a65',
    category: 'Aggregator',
  }),
]);

export const DEMO_CHECK = Object.freeze({
  owner: '0x4200000000000000000000000000000000000006',
  spender: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
});

export class LookupError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'LookupError';
    this.code = code;
  }
}

export function normalizeAddress(value, field) {
  const address = typeof value === 'string' ? value.trim() : '';
  if (!/^0x[0-9a-f]{40}$/i.test(address)) {
    throw new LookupError(field, 'Enter a 0x address with exactly 40 hexadecimal characters.');
  }
  return address.toLowerCase();
}

export function identifySpender(address) {
  try {
    const normalized = normalizeAddress(address, 'spender');
    return KNOWN_SPENDERS.find((item) => item.address === normalized) ?? null;
  } catch {
    return null;
  }
}

export function allowanceCall(owner, spender) {
  const ownerWord = normalizeAddress(owner, 'owner').slice(2).padStart(64, '0');
  const spenderWord = normalizeAddress(spender, 'spender').slice(2).padStart(64, '0');
  return { to: USDC, data: `0xdd62ed3e${ownerWord}${spenderWord}` };
}

function malformed() {
  return new LookupError('malformed', 'Base RPC returned an unexpected response. Try again in a moment.');
}

function rateLimited() {
  return new LookupError('rate-limit', 'Base’s public RPC is rate-limited. Wait a moment and try again.');
}

async function request(fetchRpc, rpcUrl, id, method, params, signal) {
  let response;
  try {
    response = await fetchRpc(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal,
    });
  } catch {
    if (signal.aborted) throw new LookupError('timeout', 'Base RPC timed out. Try again in a moment.');
    throw new LookupError('unavailable', 'Could not reach Base RPC. Check your connection and try again.');
  }
  if (response.status === 429) throw rateLimited();
  if (!response.ok) {
    throw new LookupError('unavailable', `Base RPC returned HTTP ${response.status}. Try again in a moment.`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    if (signal.aborted) throw new LookupError('timeout', 'Base RPC timed out. Try again in a moment.');
    throw malformed();
  }
  if (!payload || Array.isArray(payload) || payload.jsonrpc !== '2.0' || payload.id !== id) throw malformed();
  if (Object.hasOwn(payload, 'error')) {
    const { error } = payload;
    if (Object.hasOwn(payload, 'result') || !error || !Number.isInteger(error.code) || typeof error.message !== 'string') {
      throw malformed();
    }
    if ([429, -32005, -32016].includes(error.code) || /rate.limit|too many requests|quota/i.test(error.message)) {
      throw rateLimited();
    }
    throw new LookupError('rpc-error', 'Base RPC could not complete the read. Try again in a moment.');
  }
  if (typeof payload.result !== 'string') throw malformed();
  return payload.result;
}

async function readAllowanceFromRpc(call, rpcUrl, fetchRpc, timeoutMs) {
  const signal = AbortSignal.timeout(timeoutMs);
  const chain = await request(fetchRpc, rpcUrl, 1, 'eth_chainId', [], signal);
  if (!/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(chain)) throw malformed();
  if (chain.toLowerCase() !== CHAIN_ID) {
    throw new LookupError('wrong-chain', 'The RPC reported a network other than Base Mainnet. Lookup stopped.');
  }
  const word = await request(fetchRpc, rpcUrl, 2, 'eth_call', [call, 'latest'], signal);
  if (!/^0x[0-9a-fA-F]{64}$/.test(word)) throw malformed();
  return BigInt(word);
}

export async function readAllowance(owner, spender, fetchRpc = globalThis.fetch, timeoutMs = 10_000) {
  const call = allowanceCall(owner, spender);
  return readAllowanceFromRpc(call, RPC_URL, fetchRpc, timeoutMs);
}

const RETRYABLE_RPC_ERRORS = new Set(['rate-limit', 'unavailable', 'timeout']);

export async function readAllowanceWithFallback(
  owner,
  spender,
  fetchRpc = globalThis.fetch,
  timeoutMs = 10_000,
  rpcUrls = FALLBACK_RPC_URLS,
) {
  const call = allowanceCall(owner, spender);
  let lastError;
  for (let i = 0; i < rpcUrls.length; i += 1) {
    const rpcUrl = rpcUrls[i];
    try {
      const value = await readAllowanceFromRpc(call, rpcUrl, fetchRpc, timeoutMs);
      return { value, rpcUrl, fallbackUsed: i > 0 };
    } catch (error) {
      lastError = error;
      if (!(error instanceof LookupError) || !RETRYABLE_RPC_ERRORS.has(error.code) || i === rpcUrls.length - 1) {
        throw error;
      }
    }
  }
  throw lastError;
}

export function describeAllowance(units) {
  if (units === 0n) {
    return { amount: '0 USDC', title: 'No allowance', message: 'The spender has no USDC allowance from this owner.' };
  }
  if (units === MAX_UINT256) {
    return { amount: 'Unlimited', title: 'Maximum allowance', message: 'The contract returned the maximum uint256 value.' };
  }
  const whole = (units / USDC_SCALE).toLocaleString('en-US');
  const fraction = (units % USDC_SCALE).toString().padStart(6, '0').replace(/0+$/, '');
  return {
    amount: fraction ? `${whole}.${fraction} USDC` : `${whole} USDC`,
    title: 'Limited allowance',
    message: 'The spender can use up to this amount, subject to the owner’s balance and token restrictions.',
  };
}

export function assessAllowanceRisk(units, spenderAddress) {
  const knownSpender = identifySpender(spenderAddress);
  if (units === 0n) {
    return {
      level: 'clean',
      badge: 'CLEAN · 0 EXPOSURE',
      summary: knownSpender
        ? `No USDC allowance granted to ${knownSpender.name}.`
        : 'Zero spend authority on this spender contract.',
      recommendation: 'Safe from pull-based USDC drains for this pair. Keep pre-trade contract checks active before signing new swaps.',
      knownSpender,
    };
  }
  if (units === MAX_UINT256) {
    if (knownSpender) {
      return {
        level: 'elevated',
        badge: 'ELEVATED · MAX APPROVAL',
        summary: `Unlimited USDC approval active on ${knownSpender.name} (${knownSpender.category}).`,
        recommendation: 'Even verified routers carry upgrade/exploit risk. Cap allowance to exact trade size or monitor with automated alerts.',
        knownSpender,
      };
    }
    return {
      level: 'high',
      badge: 'HIGH EXPOSURE · UNVERIFIED MAX',
      summary: 'Unlimited USDC approval granted to an unverified spender address.',
      recommendation: 'Audit this spender immediately via TokenGuard or revoke approval to 0 USDC before holding larger balances.',
      knownSpender: null,
    };
  }
  return {
    level: 'caution',
    badge: 'ACTIVE CAP · BOUNDED',
    summary: knownSpender
      ? `Capped USDC allowance active on ${knownSpender.name}.`
      : 'Bounded USDC allowance active on an unverified spender address.',
    recommendation: 'Verify the spender contract bytecode/honeypot risk and revoke once your transfer or LP action finishes.',
    knownSpender,
  };
}

export function buildAuditSnippets(owner, spender, units = 0n) {
  const cleanOwner = normalizeAddress(owner, 'owner');
  const cleanSpender = normalizeAddress(spender, 'spender');
  const rawUnits = typeof units === 'bigint' ? units.toString() : '0';
  return {
    x402Curl: [
      '# Pay-per-call Base USDC contract security audit ($0.01 via x402 — zero API key)',
      `curl -s "https://cipherhouse-x402-api.pages.dev/v1/tokenguard?chain=base&address=${cleanSpender}"`,
      '# Free live funding & risk preview endpoint:',
      'curl -s "https://cipherhouse-x402-api.pages.dev/v1/free/funding"',
    ].join('\n'),
    revokeCast: [
      '# Revoke Circle USDC allowance on Base Mainnet to 0 (Foundry cast, non-custodial)',
      `cast send ${USDC} \\`,
      `  "approve(address,uint256)" ${cleanSpender} 0 \\`,
      `  --rpc-url ${RPC_URL} --interactive`,
      `# Checked owner: ${cleanOwner} | Current raw allowance: ${rawUnits}`,
    ].join('\n'),
    guardPython: [
      '# Excerpt from CipherHouse TokenGuard Bot Guard Kit (tokenguard_cli.py)',
      `OWNER = "${cleanOwner}"`,
      `SPENDER = "${cleanSpender}"`,
      `ALLOWANCE_RAW = ${rawUnits}  # 6-decimal Base USDC`,
      'if ALLOWANCE_RAW >= (2**255) and SPENDER not in VERIFIED_BASE_ROUTERS:',
      '    send_alert("HIGH RISK: Unlimited Base USDC approval -> revoke before next swap")',
    ].join('\n'),
  };
}
