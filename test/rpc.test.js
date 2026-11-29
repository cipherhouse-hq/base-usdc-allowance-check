import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  allowanceCall,
  assessAllowanceRisk,
  buildAuditSnippets,
  CHAIN_ID,
  DEMO_CHECK,
  describeAllowance,
  FALLBACK_RPC_URLS,
  identifySpender,
  KNOWN_SPENDERS,
  MAX_UINT256,
  normalizeAddress,
  readAllowance,
  readAllowanceWithFallback,
  RPC_URL,
  USDC,
} from '../docs/assets/rpc.js';

const OWNER = '0x1234567890abcdef1234567890abcdef12345678';
const SPENDER = '0xabcdef1234567890abcdef1234567890abcdef12';
const word = (value) => '0x' + value.toString(16).padStart(64, '0');
const reply = (id, result) => Response.json({ jsonrpc: '2.0', id, result });

function mockRpc(...responses) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options, request: JSON.parse(options.body) });
    const response = responses.shift();
    assert.ok(response, 'unexpected RPC request');
    return response;
  };
  return { calls, fetch };
}

test('accepts a full address, strips edge whitespace and normalizes hex case', () => {
  assert.equal(normalizeAddress('  ' + OWNER.toUpperCase() + ' ', 'owner'), OWNER);
});

test('rejects missing, malformed, oversized and injectable address inputs', () => {
  for (const value of [null, '', 'example.eth', '0x1', OWNER + 'a', '0x' + 'g'.repeat(40), '<script>', OWNER + ' 0x1']) {
    assert.throws(() => normalizeAddress(value, 'owner'), { code: 'owner' });
  }
});

test('invalid owner or spender prevents all RPC requests', async () => {
  const rpc = mockRpc();
  await assert.rejects(readAllowance('', SPENDER, rpc.fetch), { code: 'owner' });
  await assert.rejects(readAllowance(OWNER, '', rpc.fetch), { code: 'spender' });
  assert.equal(rpc.calls.length, 0);
});

test('encodes allowance(owner, spender) against canonical Base USDC', () => {
  assert.deepEqual(allowanceCall(OWNER, SPENDER), {
    to: USDC,
    data: '0xdd62ed3e0000000000000000000000001234567890abcdef1234567890abcdef12345678000000000000000000000000abcdef1234567890abcdef1234567890abcdef12',
  });
});

test('checks chain before a fixed-contract latest-block read and preserves precision', async () => {
  const value = 9007199254740993123456n;
  const rpc = mockRpc(reply(1, CHAIN_ID), reply(2, word(value)));
  assert.equal(await readAllowance(OWNER, SPENDER, rpc.fetch), value);
  assert.deepEqual(rpc.calls.map(({ request }) => request), [
    { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
    { jsonrpc: '2.0', id: 2, method: 'eth_call', params: [allowanceCall(OWNER, SPENDER), 'latest'] },
  ]);
  for (const { url, options } of rpc.calls) {
    assert.equal(url, RPC_URL);
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
  }
  assert.equal(describeAllowance(value).amount, '9,007,199,254,740,993.123456 USDC');
  assert.equal(describeAllowance(1n).amount, '0.000001 USDC');
  assert.equal(describeAllowance(2500000n).amount, '2.5 USDC');
});

test('zero result is shown as no allowance', async () => {
  const rpc = mockRpc(reply(1, CHAIN_ID), reply(2, word(0n)));
  const view = describeAllowance(await readAllowance(OWNER, SPENDER, rpc.fetch));
  assert.equal(view.amount, '0 USDC');
  assert.equal(view.title, 'No allowance');
});

test('only the uint256 maximum is shown as unlimited', async () => {
  const rpc = mockRpc(reply(1, CHAIN_ID), reply(2, word(MAX_UINT256)));
  const view = describeAllowance(await readAllowance(OWNER, SPENDER, rpc.fetch));
  assert.equal(view.amount, 'Unlimited');
  assert.equal(view.title, 'Maximum allowance');
  assert.equal(describeAllowance(MAX_UINT256 - 1n).title, 'Limited allowance');
});

test('wrong chain prevents eth_call', async () => {
  const rpc = mockRpc(reply(1, '0x1'));
  await assert.rejects(readAllowance(OWNER, SPENDER, rpc.fetch), { code: 'wrong-chain' });
  assert.equal(rpc.calls.length, 1);
});

test('noncanonical chain quantity is classified as malformed', async () => {
  const rpc = mockRpc(reply(1, '0x02105'));
  await assert.rejects(readAllowance(OWNER, SPENDER, rpc.fetch), { code: 'malformed' });
  assert.equal(rpc.calls.length, 1);
});

test('rejects invalid ABI data, including empty and oversized results', async () => {
  for (const result of ['0x', '0x1', '0x' + 'a'.repeat(65), '0x' + 'x'.repeat(64), 0]) {
    const rpc = mockRpc(reply(1, CHAIN_ID), reply(2, result));
    await assert.rejects(readAllowance(OWNER, SPENDER, rpc.fetch), { code: 'malformed' });
  }
});

test('rejects invalid JSON-RPC envelope, version, ID and mixed outcomes', async () => {
  for (const payload of [
    null, [], { jsonrpc: '1.0', id: 1, result: CHAIN_ID }, { jsonrpc: '2.0', id: '1', result: CHAIN_ID },
    { jsonrpc: '2.0', id: 1, result: CHAIN_ID, error: { code: 429, message: 'Too many requests' } },
    { jsonrpc: '2.0', id: 1, error: { code: '429', message: 'Too many requests' } },
  ]) {
    const rpc = mockRpc(Response.json(payload));
    await assert.rejects(readAllowance(OWNER, SPENDER, rpc.fetch), { code: 'malformed' });
  }
  const rpc = mockRpc(new Response('<html>maintenance</html>'));
  await assert.rejects(readAllowance(OWNER, SPENDER, rpc.fetch), { code: 'malformed' });
});

test('classifies HTTP and JSON-RPC rate limits', async () => {
  const http = mockRpc(new Response(null, { status: 429 }));
  await assert.rejects(readAllowance(OWNER, SPENDER, http.fetch), { code: 'rate-limit' });
  for (const [code, message] of [[-32005, 'Limit exceeded'], [-32000, 'Too many requests']]) {
    const rpc = mockRpc(reply(1, CHAIN_ID), Response.json({ jsonrpc: '2.0', id: 2, error: { code, message } }));
    await assert.rejects(readAllowance(OWNER, SPENDER, rpc.fetch), { code: 'rate-limit' });
  }
});

test('classifies a JSON-RPC failure without displaying remote text', async () => {
  const rpc = mockRpc(reply(1, CHAIN_ID), Response.json({
    jsonrpc: '2.0', id: 2, error: { code: -32000, message: '<img src=x>' },
  }));
  await assert.rejects(readAllowance(OWNER, SPENDER, rpc.fetch), {
    code: 'rpc-error', message: 'Base RPC could not complete the read. Try again in a moment.',
  });
});

test('classifies HTTP unavailability and network failure', async () => {
  const rpc = mockRpc(new Response(null, { status: 503 }));
  await assert.rejects(readAllowance(OWNER, SPENDER, rpc.fetch), { code: 'unavailable' });
  await assert.rejects(readAllowance(OWNER, SPENDER, async () => { throw new TypeError('offline'); }), {
    code: 'unavailable',
  });
});

test('aborts an outstanding request on timeout', async () => {
  const stalledFetch = async (_, { signal }) => {
    await new Promise((resolvePromise, rejectPromise) => {
      const keepAlive = setTimeout(resolvePromise, 1000);
      signal.addEventListener('abort', () => {
        clearTimeout(keepAlive);
        rejectPromise(signal.reason);
      }, { once: true });
    });
  };
  await assert.rejects(readAllowance(OWNER, SPENDER, stalledFetch, 10), { code: 'timeout' });
});

test('readAllowanceWithFallback fails over to PublicNode on primary HTTP 429', async () => {
  const rpc = mockRpc(
    new Response(null, { status: 429 }),
    reply(1, CHAIN_ID),
    reply(2, word(42_000_000n)),
  );
  const res = await readAllowanceWithFallback(OWNER, SPENDER, rpc.fetch, 5_000);
  assert.equal(res.value, 42_000_000n);
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.rpcUrl, FALLBACK_RPC_URLS[1]);
  assert.deepEqual(rpc.calls.map((c) => c.url), [
    FALLBACK_RPC_URLS[0],
    FALLBACK_RPC_URLS[1],
    FALLBACK_RPC_URLS[1],
  ]);
});

test('readAllowanceWithFallback does not fail over on wrong-chain error', async () => {
  const rpc = mockRpc(reply(1, '0x1'));
  await assert.rejects(readAllowanceWithFallback(OWNER, SPENDER, rpc.fetch), { code: 'wrong-chain' });
  assert.equal(rpc.calls.length, 1);
});

test('identifySpender & assessAllowanceRisk classify all exposure levels accurately', () => {
  const permit2 = identifySpender(DEMO_CHECK.spender);
  assert.ok(permit2 && permit2.id === 'permit2');
  assert.equal(identifySpender(SPENDER), null);
  assert.ok(KNOWN_SPENDERS.length >= 5);

  assert.equal(assessAllowanceRisk(0n, SPENDER).level, 'clean');
  assert.equal(assessAllowanceRisk(500_000_000n, SPENDER).level, 'caution');
  assert.equal(assessAllowanceRisk(MAX_UINT256, DEMO_CHECK.spender).level, 'elevated');
  assert.equal(assessAllowanceRisk(MAX_UINT256, SPENDER).level, 'high');
});

test('buildAuditSnippets generates sanitized x402, revoke cast, and Python guard snippets', () => {
  const snippets = buildAuditSnippets(OWNER.toUpperCase(), SPENDER.toUpperCase(), MAX_UINT256);
  assert.match(snippets.x402Curl, new RegExp(`cipherhouse-x402-api\\.pages\\.dev/v1/tokenguard\\?chain=base&address=${SPENDER}`));
  assert.match(snippets.revokeCast, new RegExp(`cast send ${USDC}`));
  assert.match(snippets.revokeCast, new RegExp(`${SPENDER} 0`));
  assert.match(snippets.guardPython, new RegExp(`OWNER = "${OWNER}"`));
  assert.throws(() => buildAuditSnippets('bad', SPENDER), { code: 'owner' });
});

test('HTML & CSS enforce CipherHouse 4-portal funnel, CSP multi-RPC, contrast, and brand hygiene', () => {
  const html = readFileSync(resolve('docs/index.html'), 'utf8');
  const css = readFileSync(resolve('docs/assets/style.css'), 'utf8');

  assert.match(html, /data-website-id="602910a4-1961-442e-9165-1c764be4c25b"/);
  assert.match(html, /connect-src https:\/\/mainnet\.base\.org https:\/\/base-rpc\.publicnode\.com https:\/\/analytics\.ratingplay\.cc/);
  assert.match(html, /playmaster72\.gumroad\.com\/l\/tokenguard-scanner\?offer_code=CYBER40/);
  assert.match(html, /playmaster72\.gumroad\.com\/l\/crypto-alpha-scanner\?offer_code=CYBER40/);
  assert.match(html, /https:\/\/cipherhouse-alerts\.pages\.dev\//);
  assert.match(html, /https:\/\/cipherhouse-x402-api\.pages\.dev\//);
  assert.match(html, /https:\/\/cipherhouse-sponsors\.pages\.dev\//);
  assert.match(html, /https:\/\/www\.binance\.com\/register\?ref=VV7NYW90/);
  assert.doesNotMatch(html, /quietstack|alborotv|alborotar/i);
  assert.match(css, /\.suite-btn-primary\s*\{[^}]*color:\s*#ffffff/i);
});
