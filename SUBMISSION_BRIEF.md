# Base USDC Allowance Check

## Short description

Free browser utility to check how much Circle USDC a specified spender can use from an owner’s address on Base Mainnet.

## Public links

- Utility: https://quietstack-labs.github.io/base-usdc-allowance-check/
- Source: https://github.com/quietstack-labs/base-usdc-allowance-check

## What it does

Enter an owner and a spender to read the current ERC-20 allowance. The utility distinguishes zero, finite and maximum allowance. It works without connecting a wallet, signing or sending a transaction.

## How it uses Base

The browser checks the Base Mainnet chain ID (8453) against Base’s public RPC and calls the allowance method on Circle’s canonical USDC contract. The app is static and requires no dedicated backend or additional smart contract. The RPC receives the supplied public addresses and may throttle requests.

## Try it

Open the utility and enter two public Base addresses. The result provides an amount or an RPC or input error. The repository provides local run instructions and tests for validation, ABI encoding, precision, chain checks and RPC handling.

## Submission fields

Use the public links and product facts above. Check current program requirements, licensing, requested identity fields and any attribution requirements when preparing a specific submission.
