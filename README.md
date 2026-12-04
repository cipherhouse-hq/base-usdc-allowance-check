# Base USDC Allowance Check

Free, zero-wallet-connect utility to inspect Circle USDC allowances on Base Mainnet — [Open live utility](https://cipherhouse-hq.github.io/base-usdc-allowance-check/).

By [CipherHouse](https://cipherhouse-hq.github.io/) · [@cipher__house](https://x.com/cipher__house)

![Base USDC Allowance Check result](.github/screenshots/allowance-check.png)

Enter the owner and spender addresses to see their current allowance, with distinct results for zero, a finite amount and the maximum uint256 value.

## Run locally

Use a current browser and Node.js 22 or newer to run the dependency-free tests.

```sh
npm test
python -m http.server 8765 --bind 127.0.0.1 --directory docs
```

Open `http://127.0.0.1:8765/`. Serving through HTTP lets the browser load JavaScript modules. GitHub Pages serves the buildless site from `main:/docs`.

## Data and limitations

- The address fields accept full 20-byte hexadecimal EVM addresses, with or without checksum casing. Names such as ENS and Basenames are outside the lookup scope. Check both addresses before using the result.
- The browser sends an `eth_chainId` request to `https://mainnet.base.org` and requires chain ID 8453. It then calls `allowance(owner, spender)` at the RPC’s `latest` block using Circle’s Base USDC contract, `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.
- Base’s public RPC receives the supplied addresses as calldata and sees ordinary connection metadata. The application does not store entered addresses, set cookies or request wallet access. Cookieless Umami page analytics do not receive the entered addresses. GitHub Pages delivers the static assets.
- The public endpoint can throttle, time out or become unavailable. Results can change during or after a lookup. Allowance is independent of balance and is subject to token restrictions. The utility covers a single owner, spender and token per check.
- Optional support consists of a passive address, `0x9bf9be52795B16B15984Cb031bA26A8718a05737`, for Circle USDC on Base Mainnet. A person who chooses to tip uses a wallet separately and may need Base ETH for gas. The site contains no wallet integration or transaction code.

Primary references: [Circle’s USDC contract addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses), [Base’s network and RPC details](https://docs.base.org/get-started/connect-to-base), and the [ERC-20 standard](https://eips.ethereum.org/EIPS/eip-20).

See [submission brief](SUBMISSION_BRIEF.md) for directory or grant descriptions.
