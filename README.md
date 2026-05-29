# breez-sdk-spark RN reload repro

Minimal React Native app to investigate a partner report: with
`@breeztech/breez-sdk-spark-react-native@0.15.0`, after a **Metro reload** the
app's `receivePayment` calls reportedly hang forever (no resolve, no reject),
while read-only methods (`listPayments`, `getInfo`, `getLightningAddress`) on the
same SDK instance keep responding.

This app reproduces the *conditions* and runs the partner's diagnostic probe
across repeated full JS reloads.

## What it does

- On launch it `connect()`s the SDK, then runs `primeSdk()` from
  [`sdk-probe.ts`](./sdk-probe.ts) — the partner's **verbatim** probe, which fires
  5 calls in parallel and logs `[BREEZ] [REQUEST]` / `[RESPONSE]` for each:
  `receivePayment(BitcoinAddress)`, `receivePayment(Bolt11Invoice)`,
  `listPayments`, `getInfo`, `getLightningAddress`.
- It then triggers a **full JS-context reload** via `DevSettings.reload()` (the
  same native code path as pressing `r` in Metro: the JS VM is recreated while
  the native process — and the previous SDK instance + its background tasks —
  persists). A counter file drives up to `MAX_RELOADS` reloads, so orphaned
  native instances accumulate (the app never calls `disconnect()`).
- `SETTLE_MS` lets each generation run long enough for its operator event-stream
  to establish before being orphaned.
- All console output is also tee'd to `<Documents>/probe.log` on the device.

Tunables are at the top of [`App.tsx`](./App.tsx): `MAX_RELOADS`, `SETTLE_MS`.

## Setup

```sh
npm install
cp .env.example .env       # then put your Breez API key in .env (gitignored)
```

Get a free key: https://breez.technology/request-api-key/#contact-us-form-sdk
Set `BREEZ_NETWORK=Regtest` in `.env` to run without a key.

## Run

iOS (simulator):
```sh
cd ios && pod install && cd ..
npx react-native run-ios --simulator "iPhone 16 Pro"
```

Android (emulator/device):
```sh
npx react-native run-android
```

Watch the probe output:
```sh
# Android
adb logcat -s ReactNativeJS:I | grep -E "REPRO|BREEZ"
# or the on-device tee:
adb shell run-as com.breezreloadrepro cat files/probe.log
```

A reproduced hang shows a generation with both `receivePayment` `[REQUEST]`
lines but missing their `[RESPONSE]` lines (and the reload loop stalls, since the
probe's `Promise.allSettled` never resolves).

## Findings so far

With this minimal probe the hang did **not** reproduce across:

| Scenario | Result |
|---|---|
| iOS, single full reload | no hang |
| Android, 1 reload | no hang |
| Android, 8× reloads (orphaned instances accumulate) | no hang |
| Android **mainnet**, 8× reloads | no hang |
| Android mainnet, 8× reloads with 25s settle (established streams) | no hang |

Every generation, `receivePayment` responded in ~1.3–3.7s while reads returned in
~10ms. The native process persisted across reloads (same PID), confirming a
faithful Metro-reload condition. This suggests the trigger lives in something the
real partner app does that this bare probe does not (its connect/context flow,
event listeners, prior wallet state, etc.).

## Secrets

The API key is read from a **gitignored** `.env` via `@env`
(`react-native-dotenv`). Only `.env.example` (a placeholder) is committed. The
app logs `apiKey set: true/false`, never the key.
