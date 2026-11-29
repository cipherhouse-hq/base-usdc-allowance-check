import {
  assessAllowanceRisk,
  buildAuditSnippets,
  DEMO_CHECK,
  describeAllowance,
  LookupError,
  readAllowanceWithFallback,
} from './rpc.js';

const form = document.querySelector('#lookup');
const button = document.querySelector('#check');
const demoButton = document.querySelector('#demo-check');
const presetButtons = Array.from(document.querySelectorAll('[data-spender-preset]'));
const fields = {
  owner: document.querySelector('#owner'),
  spender: document.querySelector('#spender'),
};
const result = document.querySelector('#result');
const amount = document.querySelector('#amount');
const outcome = document.querySelector('#outcome');
const message = document.querySelector('#message');
const rpcMeta = document.querySelector('#rpc-meta');
const riskPill = document.querySelector('#risk-pill');
const riskSummary = document.querySelector('#risk-summary');
const riskAdvice = document.querySelector('#risk-advice');
const postAudit = document.querySelector('#post-audit');
const snippetCode = document.querySelector('#audit-snippet-code');
const snippetTabs = Array.from(document.querySelectorAll('[data-snippet-tab]'));
const copyButton = document.querySelector('#copy-snippet');
const copyStatus = document.querySelector('#copy-status');

let activeSnippetTab = 'x402Curl';
let currentSnippets = buildAuditSnippets(DEMO_CHECK.owner, DEMO_CHECK.spender, 0n);

function track(eventName, payload) {
  try {
    if (typeof window !== 'undefined' && window.umami && typeof window.umami.track === 'function') {
      window.umami.track(eventName, payload);
    }
  } catch {
    // Ignore analytics errors
  }
}

function renderActiveSnippet() {
  if (!snippetCode) return;
  snippetCode.textContent = currentSnippets[activeSnippetTab] ?? currentSnippets.x402Curl;
  for (const tab of snippetTabs) {
    const selected = tab.dataset.snippetTab === activeSnippetTab;
    tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    tab.classList.toggle('is-active', selected);
  }
}

function show(state, value, title, detail, meta = '') {
  result.dataset.state = state;
  amount.textContent = value;
  amount.toggleAttribute('data-long', value.length > 20);
  outcome.textContent = title;
  message.textContent = detail;
  if (rpcMeta) rpcMeta.textContent = meta;
}

function showRisk(assessment) {
  if (!riskPill || !riskSummary || !riskAdvice || !postAudit) return;
  postAudit.dataset.risk = assessment.level;
  riskPill.textContent = assessment.badge;
  riskSummary.textContent = assessment.summary;
  riskAdvice.textContent = assessment.recommendation;
}

function resetRisk() {
  if (!riskPill || !riskSummary || !riskAdvice || !postAudit) return;
  postAudit.dataset.risk = 'idle';
  riskPill.textContent = 'READY · POST-AUDIT WORKFLOW';
  riskSummary.textContent = 'Run any lookup above (or click "Run live demo check") to generate tailored revoke & x402 TokenGuard commands.';
  riskAdvice.textContent = 'Preview below uses Base WETH -> Uniswap Permit2 until you run your own address pair.';
}

function clearInvalid(field) {
  field.removeAttribute('aria-invalid');
  field.setAttribute('aria-describedby', `${field.id}-help`);
}

for (const field of Object.values(fields)) {
  field.addEventListener('input', () => {
    clearInvalid(field);
    if (result.dataset.state && result.dataset.state !== 'idle') {
      show('idle', '—', 'Ready to check', 'Submit both addresses to check the current allowance.');
      resetRisk();
    }
  });
}

for (const preset of presetButtons) {
  preset.addEventListener('click', () => {
    fields.spender.value = preset.dataset.spenderPreset || '';
    clearInvalid(fields.spender);
    fields.spender.focus();
    track('spender-preset', { spender: preset.dataset.presetId || 'custom' });
  });
}

for (const tab of snippetTabs) {
  tab.addEventListener('click', () => {
    activeSnippetTab = tab.dataset.snippetTab || 'x402Curl';
    renderActiveSnippet();
    if (copyStatus) copyStatus.textContent = '';
  });
}

if (copyButton) {
  copyButton.addEventListener('click', async () => {
    const text = currentSnippets[activeSnippetTab] ?? '';
    try {
      await navigator.clipboard.writeText(text);
      if (copyStatus) copyStatus.textContent = 'Copied to clipboard';
      track('snippet-copy', { tab: activeSnippetTab });
    } catch {
      if (copyStatus) copyStatus.textContent = 'Select and copy the snippet manually';
    }
  });
}

async function runLookup(source = 'manual') {
  if (button.disabled) return;
  button.disabled = true;
  if (demoButton) demoButton.disabled = true;
  for (const field of Object.values(fields)) field.readOnly = true;
  show('pending', '—', 'Checking Base Mainnet', 'Querying Base RPC (with automatic PublicNode fallback)...');

  let invalidField;
  try {
    const { value, fallbackUsed } = await readAllowanceWithFallback(fields.owner.value, fields.spender.value);
    const description = describeAllowance(value);
    const risk = assessAllowanceRisk(value, fields.spender.value);
    const rpcLabel = fallbackUsed
      ? 'Verified on Base Mainnet (Chain 8453) via PublicNode fallback RPC'
      : 'Verified on Base Mainnet (Chain 8453) via mainnet.base.org';
    show('success', description.amount, description.title, description.message, rpcLabel);
    showRisk(risk);
    currentSnippets = buildAuditSnippets(fields.owner.value, fields.spender.value, value);
    renderActiveSnippet();
    if (copyStatus) copyStatus.textContent = '';
    track('allowance-check', { source, risk: risk.level });
  } catch (error) {
    const known = error instanceof LookupError;
    invalidField = known && Object.hasOwn(fields, error.code) ? fields[error.code] : undefined;
    const title = invalidField ? `Check the ${invalidField.id} address` : 'Allowance unavailable';
    show('error', '—', title, known ? error.message : 'Try the lookup again in a moment.');
    resetRisk();
    if (invalidField) {
      invalidField.setAttribute('aria-invalid', 'true');
      invalidField.setAttribute('aria-describedby', `${invalidField.id}-help message`);
    }
  } finally {
    for (const field of Object.values(fields)) field.readOnly = false;
    button.disabled = false;
    if (demoButton) demoButton.disabled = false;
    invalidField?.focus();
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  runLookup('manual');
});

if (demoButton) {
  demoButton.addEventListener('click', () => {
    fields.owner.value = DEMO_CHECK.owner;
    fields.spender.value = DEMO_CHECK.spender;
    clearInvalid(fields.owner);
    clearInvalid(fields.spender);
    track('demo-lookup');
    runLookup('demo');
  });
}

renderActiveSnippet();
button.disabled = false;
if (demoButton) demoButton.disabled = false;
