export const RPC_URL = 'https://mainnet.base.org';
export const CHAIN_ID = '0x2105';
export const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const MAX_UINT256 = (1n << 256n) - 1n;
const USDC_SCALE = 1_000_000n;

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

async function request(fetchRpc, id, method, params, signal) {
  let response;
  try {
    response = await fetchRpc(RPC_URL, {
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

export async function readAllowance(owner, spender, fetchRpc = globalThis.fetch, timeoutMs = 10_000) {
  const call = allowanceCall(owner, spender);
  const signal = AbortSignal.timeout(timeoutMs);
  const chain = await request(fetchRpc, 1, 'eth_chainId', [], signal);
  if (!/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(chain)) throw malformed();
  if (chain.toLowerCase() !== CHAIN_ID) {
    throw new LookupError('wrong-chain', 'The RPC reported a network other than Base Mainnet. Lookup stopped.');
  }
  const word = await request(fetchRpc, 2, 'eth_call', [call, 'latest'], signal);
  if (!/^0x[0-9a-fA-F]{64}$/.test(word)) throw malformed();
  return BigInt(word);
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
