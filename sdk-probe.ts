import {
  ReceivePaymentMethod,
  ReceivePaymentRequest,
  type BreezSdkInterface,
} from "@breeztech/breez-sdk-spark-react-native"

const REQUEST_TAG = "[BREEZ] [REQUEST]"
const RESPONSE_TAG = "[BREEZ] [RESPONSE]"

const LIST_PAYMENTS_PARAMS = {
  typeFilter: undefined,
  statusFilter: undefined,
  assetFilter: undefined,
  paymentDetailsFilter: undefined,
  fromTimestamp: undefined,
  toTimestamp: undefined,
  offset: 0,
  limit: 1,
  sortAscending: false,
}

const GET_INFO_PARAMS = { ensureSynced: false }

type ProbeDefinition = {
  methodName: string
  params: unknown
  invoke: () => Promise<unknown>
}

function stringifyArgs(value: unknown): string {
  return JSON.stringify(value, function bigintReplacer(_key, fieldValue) {
    return typeof fieldValue === "bigint" ? `${fieldValue.toString()}n` : fieldValue
  })
}

function logRequest(methodName: string, params: unknown): void {
  const paramsStr = params === undefined ? "(none)" : stringifyArgs(params)
  console.log(`${REQUEST_TAG} sdk.${methodName} with parameters: ${paramsStr}`)
}

function logResponse(methodName: string, elapsedMs: number): void {
  console.log(`${RESPONSE_TAG} sdk.${methodName}: successfully (${elapsedMs}ms)`)
}

function logError(methodName: string, elapsedMs: number, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.log(`${RESPONSE_TAG} sdk.${methodName} ERROR (${elapsedMs}ms): ${message}`)
}

function runProbe(definition: ProbeDefinition, startedAt: number): Promise<unknown> {
  logRequest(definition.methodName, definition.params)
  return definition.invoke().then(
    function onResolved(result) {
      logResponse(definition.methodName, Date.now() - startedAt)
      return result
    },
    function onRejected(err) {
      logError(definition.methodName, Date.now() - startedAt, err)
      throw err
    },
  )
}

function buildProbeDefinitions(sdk: BreezSdkInterface): ProbeDefinition[] {
  const bolt11Request = ReceivePaymentRequest.create({
    paymentMethod: new ReceivePaymentMethod.Bolt11Invoice({
      description: "",
      amountSats: undefined,
      expirySecs: undefined,
      paymentHash: undefined,
    }),
  })

  const bitcoinAddressRequest = ReceivePaymentRequest.create({
    paymentMethod: new ReceivePaymentMethod.BitcoinAddress({
      newAddress: undefined,
    }),
  })

  return [
    {
      methodName: "receivePayment (BitcoinAddress)",
      params: bitcoinAddressRequest,
      invoke: sdk.receivePayment.bind(sdk, bitcoinAddressRequest),
    },
    {
      methodName: "listPayments",
      params: LIST_PAYMENTS_PARAMS,
      invoke: sdk.listPayments.bind(sdk, LIST_PAYMENTS_PARAMS),
    },
    {
      methodName: "getInfo",
      params: GET_INFO_PARAMS,
      invoke: sdk.getInfo.bind(sdk, GET_INFO_PARAMS),
    },
    {
      methodName: "receivePayment (Bolt11Invoice)",
      params: bolt11Request,
      invoke: sdk.receivePayment.bind(sdk, bolt11Request),
    },
    {
      methodName: "getLightningAddress",
      params: undefined,
      invoke: sdk.getLightningAddress.bind(sdk),
    },
  ]
}

/**
 * Diagnostic helper: after a JS context restart, `sdk.receivePayment` stays
 * pending forever while read-only methods on the same SDK keep responding.
 * Fires all 5 in parallel with [REQUEST]/[RESPONSE] logs to surface the asymmetry.
 */
export async function primeSdk(sdk: BreezSdkInterface) {
  const startedAt = Date.now()
  const definitions = buildProbeDefinitions(sdk)
  return Promise.allSettled(
    definitions.map(function runWithSharedStart(definition) {
      return runProbe(definition, startedAt)
    }),
  )
}
