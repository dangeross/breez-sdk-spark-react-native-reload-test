import React, { useEffect, useState } from 'react';
import { DevSettings, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import RNFS from 'react-native-fs';
import {
  connect,
  defaultConfig,
  Network,
  Seed,
} from '@breeztech/breez-sdk-spark-react-native';
import { BREEZ_API_KEY, BREEZ_NETWORK } from '@env';
import { primeSdk } from './sdk-probe';

// Known empty regtest wallet — fine for generating addresses/invoices.
const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

// How many times to reload (accumulating orphaned native instances). Each
// generation never disconnects, mimicking a real app being Metro-reloaded
// repeatedly during dev.
const MAX_RELOADS = 8;

// Let each generation's instance run for a while before we orphan it via reload,
// so its operator event-stream (subscribe_server_events, per-identity, with a
// reconnect loop) and initial sync fully establish first. This mimics reloading
// after the app has been running/synced for a bit, rather than ~immediately.
const SETTLE_MS = 25000;

// Tee console.log to a file in Documents so the probe output can be read
// deterministically from the simulator container, independent of Metro.
const LOG_FILE = `${RNFS.DocumentDirectoryPath}/probe.log`;
const origLog = console.log.bind(console);
let logChain: Promise<unknown> = Promise.resolve();
console.log = (...args: unknown[]) => {
  origLog(...args);
  const line =
    args
      .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
      .join(' ') + '\n';
  logChain = logChain.then(() =>
    RNFS.appendFile(LOG_FILE, line, 'utf8').catch(() => {}),
  );
};

function log(msg: string) {
  console.log(`[REPRO] ${msg}`);
}

async function run(setStatus: (s: string) => void) {
  const docDir = RNFS.DocumentDirectoryPath;
  const storageDir = `${docDir}/breezRepro`;
  const countPath = `${docDir}/gen.count`;
  await RNFS.mkdir(storageDir).catch(() => {});

  let gen = 0;
  if (await RNFS.exists(countPath)) {
    gen = parseInt((await RNFS.readFile(countPath, 'utf8')) || '0', 10) || 0;
  }
  log(`========== generation: ${gen} / ${MAX_RELOADS} ==========`);
  setStatus(`generation ${gen}/${MAX_RELOADS}`);

  const useMainnet = (BREEZ_NETWORK ?? 'Mainnet').toLowerCase() === 'mainnet';
  const config = defaultConfig(useMainnet ? Network.Mainnet : Network.Regtest);
  if (useMainnet) {
    config.apiKey = BREEZ_API_KEY; // from gitignored .env via @env
  }
  log(`network: ${useMainnet ? 'Mainnet' : 'Regtest'}; apiKey set: ${Boolean(config.apiKey)}`);

  log('connecting...');
  const sdk = await connect({
    config,
    seed: new Seed.Mnemonic({ mnemonic: MNEMONIC, passphrase: undefined }),
    storageDir,
  });
  log(`connected (gen ${gen}); running 5-call probe...`);
  setStatus(`gen ${gen}: probing`);

  await primeSdk(sdk);
  log(`probe complete (gen ${gen})`);
  setStatus(`gen ${gen}: probe done`);

  // Never disconnect — mimic an app being Metro-reloaded repeatedly during dev,
  // leaving the previous native SDK instance (and its operator/event-stream
  // connections) orphaned but alive.
  if (gen < MAX_RELOADS) {
    await RNFS.writeFile(countPath, String(gen + 1), 'utf8');
    log(
      `gen ${gen} done — letting instance run ${SETTLE_MS}ms to establish its operator stream, then FULL JS reload (native SDK stays alive)`,
    );
    setStatus(`gen ${gen}: settling ${SETTLE_MS}ms before reload`);
    setTimeout(() => {
      log('calling DevSettings.reload() now');
      DevSettings.reload();
    }, SETTLE_MS);
  } else {
    log(`reached MAX_RELOADS (${MAX_RELOADS}) — final probe complete`);
  }
}

export default function App() {
  const [status, setStatus] = useState('starting');
  useEffect(() => {
    run(setStatus).catch((e) => log(`run error: ${e?.message ?? String(e)}`));
  }, []);
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.box}>
        <Text style={styles.title}>Breez reload repro</Text>
        <Text style={styles.status}>{status}</Text>
        <Text style={styles.hint}>Check Metro logs for [REPRO] / [BREEZ] lines</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  box: { padding: 24, alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '600', marginBottom: 12 },
  status: { fontSize: 16, marginBottom: 12 },
  hint: { fontSize: 12, color: '#666' },
});
