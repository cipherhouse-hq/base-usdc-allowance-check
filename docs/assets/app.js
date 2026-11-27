import { describeAllowance, LookupError, readAllowance } from './rpc.js';

const form = document.querySelector('#lookup');
const button = document.querySelector('#check');
const fields = {
  owner: document.querySelector('#owner'),
  spender: document.querySelector('#spender'),
};
const result = document.querySelector('#result');
const amount = document.querySelector('#amount');
const outcome = document.querySelector('#outcome');
const message = document.querySelector('#message');

function show(state, value, title, detail) {
  result.dataset.state = state;
  amount.textContent = value;
  amount.toggleAttribute('data-long', value.length > 20);
  outcome.textContent = title;
  message.textContent = detail;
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
    }
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  for (const field of Object.values(fields)) field.readOnly = true;
  show('pending', '—', 'Checking Base Mainnet', 'Waiting for the public RPC.');

  let invalidField;
  try {
    const value = await readAllowance(fields.owner.value, fields.spender.value);
    const description = describeAllowance(value);
    show('success', description.amount, description.title, description.message);
  } catch (error) {
    const known = error instanceof LookupError;
    invalidField = known && Object.hasOwn(fields, error.code) ? fields[error.code] : undefined;
    const title = invalidField ? `Check the ${invalidField.id} address` : 'Allowance unavailable';
    show('error', '—', title, known ? error.message : 'Try the lookup again in a moment.');
    if (invalidField) {
      invalidField.setAttribute('aria-invalid', 'true');
      invalidField.setAttribute('aria-describedby', `${invalidField.id}-help message`);
    }
  } finally {
    for (const field of Object.values(fields)) field.readOnly = false;
    button.disabled = false;
    invalidField?.focus();
  }
});

button.disabled = false;
