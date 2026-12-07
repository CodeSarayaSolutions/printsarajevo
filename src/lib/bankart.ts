import crypto from 'crypto'
import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'

type BankartEnvironment = 'test' | 'production'

interface BankartEnvConfig {
  apiBaseUrl: string
  apiInitPath: string
  apiUsername: string
  apiPassword: string
  apiKey: string
  sharedSecret: string
  callbackBaseUrl: string
}

export interface BankartInitRequest {
  merchantTransactionId: string
  amount: string
  currency: string
  successUrl: string
  cancelUrl: string
  errorUrl: string
  callbackUrl: string
  description?: string
  language?: string
  customer: {
    firstName?: string
    lastName?: string
    billingAddress1: string
    billingCity: string
    billingPostcode: string
    billingCountry: string
    email: string
    ipAddress?: string
  }
  extraData?: Record<string, unknown>
}

export interface BankartInitResponse {
  uuid?: string
  redirectUrl?: string
  status?: string
  [key: string]: unknown
}

export interface VerifiedCallback {
  valid: boolean
  signature?: string | null
  reason?: string
}

export type BankartResolvedPaymentStatus = 'paid' | 'failed' | 'pending'
export type BankartTransactionKind = 'purchase' | 'refund' | 'reversal' | 'unknown'

const PURCHASE_TYPES = new Set(['PREAUTHORIZE', 'PREAUTH', 'CAPTURE', 'SALE'])
const REFUND_TYPES = new Set(['REFUND', 'REFUND-WITH-DATA', 'CHARGEBACK'])
const REVERSAL_TYPES = new Set(['CHARGEBACK-REVERSAL', 'CHARGEBACKREVERSAL'])

export const DEFAULT_BANKART_CALLBACK_MAX_AGE_SECONDS = 48 * 60 * 60
export const BANKART_CALLBACK_CLOCK_SKEW_SECONDS = 5 * 60

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function normalizeBankartAmount(value: unknown): string {
  if (value == null || value === '') return ''
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return String(value).trim()
  return numeric.toFixed(2)
}

export function amountsEqual(left: unknown, right: unknown): boolean {
  const a = Number(left)
  const b = Number(right)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false
  return Math.round(a * 100) === Math.round(b * 100)
}

export function resolveBankartPaymentStatus(
  payload: Record<string, unknown> | null | undefined
): BankartResolvedPaymentStatus {
  if (!payload) return 'pending'

  // Callbacks use `result` as the payment outcome. Status API uses
  // `transactionStatus`. `success` is only "did the HTTP/status request work".
  const result = asTrimmedString(payload.result).toUpperCase()
  if (result === 'OK') return 'paid'
  if (result === 'ERROR') return 'failed'
  if (result === 'PENDING') return 'pending'

  const candidates = [
    asTrimmedString(payload.transactionStatus),
    asTrimmedString(payload.status),
    asTrimmedString(payload.returnType),
  ]
    .map((value) => value.toLowerCase())
    .filter(Boolean)

  for (const status of candidates) {
    if (['approved', 'success', 'successful', 'paid', 'ok', 'finished'].includes(status)) {
      return 'paid'
    }
    if (['failed', 'error', 'declined', 'canceled', 'cancelled', 'expired'].includes(status)) {
      return 'failed'
    }
    if (status === 'pending' || status === 'pending_async') {
      return 'pending'
    }
  }

  return 'pending'
}

export function normalizeBankartTransactionType(value: unknown): string {
  return asTrimmedString(value).toUpperCase().replace(/[\s_]+/g, '-')
}

export function classifyBankartTransactionType(
  payload: Record<string, unknown> | null | undefined
): BankartTransactionKind {
  const raw = normalizeBankartTransactionType(payload?.transactionType)
  if (!raw) return 'purchase'
  if (REVERSAL_TYPES.has(raw)) return 'reversal'
  if (REFUND_TYPES.has(raw)) return 'refund'
  if (raw.startsWith('DEBIT') || PURCHASE_TYPES.has(raw)) return 'purchase'
  return 'unknown'
}

export function extractBankartOriginalReferenceUuid(payload: Record<string, unknown>): string {
  const direct = asTrimmedString(payload.referenceUuid)
  if (direct) return direct

  for (const key of ['chargebackData', 'chargebackReversalData'] as const) {
    const nested = payload[key]
    if (!nested || typeof nested !== 'object') continue
    const record = nested as Record<string, unknown>
    const candidate =
      asTrimmedString(record.originalUuid) ||
      asTrimmedString(record.referenceUuid) ||
      asTrimmedString(record.uuid)
    if (candidate) return candidate
  }

  return ''
}

export function isOrderNotFoundError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return true
  const message = (error.message || '').toLowerCase()
  return (
    error.code === 'PGRST116' ||
    message.includes('0 rows') ||
    message.includes('cannot coerce the result to a single json object')
  )
}

export function buildBankartEventKeyMaterial(payload: Record<string, unknown>): string {
  const uuid =
    asTrimmedString(payload.uuid) || asTrimmedString(payload.merchantTransactionId)
  const transactionType = asTrimmedString(payload.transactionType).toUpperCase()
  const outcome =
    asTrimmedString(payload.result).toUpperCase() ||
    asTrimmedString(payload.transactionStatus).toUpperCase()
  const amount = normalizeBankartAmount(payload.amount)
  const currency = asTrimmedString(payload.currency).toUpperCase()
  return [uuid, transactionType, outcome, amount, currency].join('|')
}

export function buildBankartEventKey(payload: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(buildBankartEventKeyMaterial(payload), 'utf8').digest('hex')
}

export function resolveBankartOrderNumber(
  queryOrderNumber: string,
  payload: Record<string, unknown>
): string {
  if (queryOrderNumber.trim()) return queryOrderNumber.trim()
  const fromPayload = asTrimmedString(payload.orderNumber)
  if (fromPayload) return fromPayload
  const merchantTransactionId = asTrimmedString(payload.merchantTransactionId)
  if (!merchantTransactionId) return ''
  return merchantTransactionId.split('-').slice(0, 2).join('-')
}

export function getBankartCallbackMaxAgeSeconds(): number {
  const raw = process.env.BANKART_CALLBACK_MAX_AGE_SECONDS
  if (!raw) return DEFAULT_BANKART_CALLBACK_MAX_AGE_SECONDS
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_BANKART_CALLBACK_MAX_AGE_SECONDS
}

export function isBankartCallbackDateFresh(
  dateHeader: string,
  nowMs: number = Date.now(),
  maxAgeSeconds: number = getBankartCallbackMaxAgeSeconds()
): { fresh: boolean; reason?: string } {
  if (!dateHeader.trim()) {
    return { fresh: false, reason: 'missing_date' }
  }

  const parsed = Date.parse(dateHeader)
  if (Number.isNaN(parsed)) {
    return { fresh: false, reason: 'invalid_date' }
  }

  const ageMs = nowMs - parsed
  if (ageMs > maxAgeSeconds * 1000) {
    return { fresh: false, reason: 'stale_date' }
  }
  if (parsed - nowMs > BANKART_CALLBACK_CLOCK_SKEW_SECONDS * 1000) {
    return { fresh: false, reason: 'future_date' }
  }

  return { fresh: true }
}

export type BankartCallbackValidation =
  | { ok: true }
  | { ok: false; reason: string }

export function validateBankartCallbackAgainstOrder(
  payload: Record<string, unknown>,
  order: {
    order_number: string
    payment_reference: string | null
    total: number
    original_gateway_uuid?: string | null
  },
  kind: BankartTransactionKind = classifyBankartTransactionType(payload)
): BankartCallbackValidation {
  const merchantTransactionId = asTrimmedString(payload.merchantTransactionId)
  const originalReference = extractBankartOriginalReferenceUuid(payload)
  const currency = asTrimmedString(payload.currency).toUpperCase()
  const amount = payload.amount

  if (kind === 'purchase') {
    if (!merchantTransactionId || merchantTransactionId !== order.payment_reference) {
      return { ok: false, reason: 'merchant_transaction_mismatch' }
    }
    if (!currency || currency !== 'BAM') {
      return { ok: false, reason: 'currency_mismatch' }
    }
    if (!amountsEqual(amount, order.total)) {
      return { ok: false, reason: 'amount_mismatch' }
    }
    return { ok: true }
  }

  if (kind === 'refund' || kind === 'reversal') {
    const matchesMerchant = Boolean(
      merchantTransactionId && merchantTransactionId === order.payment_reference
    )
    const matchesOriginal = Boolean(
      order.original_gateway_uuid &&
        originalReference &&
        originalReference === order.original_gateway_uuid
    )
    if (!matchesMerchant && !matchesOriginal) {
      return { ok: false, reason: 'refund_identity_mismatch' }
    }
    if (kind === 'reversal') {
      return { ok: true }
    }
    if (currency && currency !== 'BAM') {
      return { ok: false, reason: 'currency_mismatch' }
    }
    if (amount == null || amount === '' || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return { ok: false, reason: 'refund_amount_invalid' }
    }
    if (Number(amount) - order.total > 0.009) {
      return { ok: false, reason: 'refund_amount_exceeds_total' }
    }
    return { ok: true }
  }

  return { ok: false, reason: 'unknown_transaction_type' }
}

function cleanBaseUrl(value: string): string {
  return value.endsWith('/') ? value.slice(0, -1) : value
}

export function getBankartEnvironment(): BankartEnvironment {
  const raw = (process.env.BANKART_ENV || 'test').trim().toLowerCase()
  return raw === 'production' ? 'production' : 'test'
}

function getPrefixed(prefix: string, key: string): string {
  return process.env[`${prefix}${key}`]?.trim() || ''
}

export function getBankartConfig(): BankartEnvConfig {
  const env = getBankartEnvironment()
  const prefix = env === 'production' ? 'BANKART_PROD_' : 'BANKART_TEST_'

  const apiBaseUrl = getPrefixed(prefix, 'API_BASE_URL')
  const apiInitPath = getPrefixed(prefix, 'API_INIT_PATH') || '/api/v3/transaction/debit'
  const apiUsername = getPrefixed(prefix, 'API_USERNAME')
  const apiPassword = getPrefixed(prefix, 'API_PASSWORD')
  const apiKey = getPrefixed(prefix, 'API_KEY')
  const sharedSecret = getPrefixed(prefix, 'SHARED_SECRET')
  const callbackBaseUrl = (process.env.BANKART_CALLBACK_BASE_URL || '').trim()

  const required = {
    [`${prefix}API_BASE_URL`]: apiBaseUrl,
    [`${prefix}API_USERNAME`]: apiUsername,
    [`${prefix}API_PASSWORD`]: apiPassword,
    [`${prefix}API_KEY`]: apiKey,
    [`${prefix}SHARED_SECRET`]: sharedSecret,
    BANKART_CALLBACK_BASE_URL: callbackBaseUrl,
  }

  const missing = Object.entries(required)
    .filter(([, value]) => !value)
    .map(([name]) => name)

  if (missing.length > 0) {
    throw new Error(`Missing Bankart env vars: ${missing.join(', ')}`)
  }

  return {
    apiBaseUrl: cleanBaseUrl(apiBaseUrl),
    apiInitPath: apiInitPath.startsWith('/') ? apiInitPath : `/${apiInitPath}`,
    apiUsername,
    apiPassword,
    apiKey,
    sharedSecret,
    callbackBaseUrl: cleanBaseUrl(callbackBaseUrl),
  }
}

/**
 * Bankart API v3 signature.
 * message = METHOD + "\n" + SHA512(body) + "\n" + ContentType + "\n" + Date + "\n" + URI
 * signature = Base64( HMAC-SHA512-binary(sharedSecret, message) )
 */
export function signBankartRequest(params: {
  method: string
  body: string
  contentType: string
  date: string
  uri: string
  secret: string
}): string {
  const bodyHash = crypto
    .createHash('sha512')
    .update(params.body, 'utf8')
    .digest('hex')

  const message = [
    params.method.toUpperCase(),
    bodyHash,
    params.contentType,
    params.date,
    params.uri,
  ].join('\n')

  return crypto
    .createHmac('sha512', params.secret)
    .update(message, 'utf8')
    .digest('base64')
}

// Keep old export name as alias so callback verification still compiles
export function signBankartPayload(_payload: unknown, _secret: string): string {
  // Not used for request signing anymore - see signBankartRequest
  return ''
}

export function safeCompare(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8')
  const right = Buffer.from(b, 'utf8')
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

export function verifyBankartCallbackSignature(
  rawBody: string,
  receivedSignature: string | null | undefined,
  secret: string,
  date: string,
  uri: string,
  contentType?: string | null
): VerifiedCallback {
  if (!receivedSignature) {
    return { valid: false, reason: 'missing_signature', signature: null }
  }

  const contentTypes = [
    contentType?.trim() || '',
    'application/json; charset=utf-8',
    'application/json',
  ].filter((value, index, array) => value && array.indexOf(value) === index)

  const uris = [uri, uri.split('?')[0] || uri].filter(
    (value, index, array) => value && array.indexOf(value) === index
  )

  for (const nextContentType of contentTypes) {
    for (const nextUri of uris) {
      const expected = signBankartRequest({
        method: 'POST',
        body: rawBody,
        contentType: nextContentType,
        date,
        uri: nextUri,
        secret,
      })
      if (safeCompare(expected, receivedSignature)) {
        return { valid: true, signature: receivedSignature }
      }
    }
  }

  return { valid: false, reason: 'signature_mismatch', signature: receivedSignature }
}

export function buildBankartUrls(orderNumber: string): {
  successUrl: string
  cancelUrl: string
  errorUrl: string
  callbackUrl: string
} {
  const cfg = getBankartConfig()
  const encoded = encodeURIComponent(orderNumber)
  return {
    successUrl: `${cfg.callbackBaseUrl}/checkout/result?o=${encoded}&r=success`,
    cancelUrl: `${cfg.callbackBaseUrl}/checkout/result?o=${encoded}&r=cancel`,
    errorUrl: `${cfg.callbackBaseUrl}/checkout/result?o=${encoded}&r=error`,
    callbackUrl: `${cfg.callbackBaseUrl}/api/payments/bankart/callback?o=${encoded}`,
  }
}

export async function createBankartDebitTransaction(
  payload: BankartInitRequest
): Promise<BankartInitResponse> {
  const cfg = getBankartConfig()
  const url = `${cfg.apiBaseUrl}${cfg.apiInitPath}`
  const body = JSON.stringify(payload)
  const contentType = 'application/json; charset=utf-8'
  const date = new Date().toUTCString()
  const uri = cfg.apiInitPath

  const signature = signBankartRequest({
    method: 'POST',
    body,
    contentType,
    date,
    uri,
    secret: cfg.sharedSecret,
  })

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`${cfg.apiUsername}:${cfg.apiPassword}`).toString('base64')}`,
      'X-API-Key': cfg.apiKey,
      'X-Signature': signature,
      'Date': date,
    },
    body,
    cache: 'no-store',
  })

  const raw = await response.text()
  let json: BankartInitResponse | null = null
  try {
    json = raw ? (JSON.parse(raw) as BankartInitResponse) : {}
  } catch {
    json = { raw }
  }

  if (!response.ok) {
    throw new Error(`Bankart init failed: HTTP ${response.status}`)
  }

  return json || {}
}

export function buildMerchantTransactionId(orderNumber: string): string {
  const suffix = Date.now().toString().slice(-6)
  return `${orderNumber}-${suffix}`
}

async function signedBankartRequest<T>(params: {
  method: 'GET' | 'POST'
  uri: string
  body?: string
  contentType?: string
}): Promise<T> {
  const cfg = getBankartConfig()
  const body = params.body ?? ''
  const contentType = params.contentType ?? (params.method === 'GET' ? '' : 'application/json; charset=utf-8')
  const date = new Date().toUTCString()
  const signature = signBankartRequest({
    method: params.method,
    body,
    contentType,
    date,
    uri: params.uri,
    secret: cfg.sharedSecret,
  })

  const response = await fetch(`${cfg.apiBaseUrl}${params.uri}`, {
    method: params.method,
    headers: {
      Accept: 'application/json',
      ...(contentType ? { 'Content-Type': contentType } : {}),
      Authorization: `Basic ${Buffer.from(`${cfg.apiUsername}:${cfg.apiPassword}`).toString('base64')}`,
      'X-API-Key': cfg.apiKey,
      'X-Signature': signature,
      Date: date,
    },
    ...(body ? { body } : {}),
    cache: 'no-store',
  })

  const raw = await response.text()
  let json: T | null = null
  try {
    json = raw ? (JSON.parse(raw) as T) : ({} as T)
  } catch {
    throw new Error(`Bankart response parse failed: ${raw.substring(0, 300)}`)
  }

  if (!response.ok) {
    throw new Error(`Bankart request failed: HTTP ${response.status} - ${raw.substring(0, 300)}`)
  }

  return json || ({} as T)
}

export async function fetchBankartTransactionStatusByMerchantTransactionId(
  merchantTransactionId: string
): Promise<Record<string, unknown>> {
  const cfg = getBankartConfig()
  const encoded = encodeURIComponent(merchantTransactionId)
  const uri = `/api/v3/status/${cfg.apiKey}/getByMerchantTransactionId/${encoded}`
  return signedBankartRequest<Record<string, unknown>>({
    method: 'GET',
    uri,
    contentType: '',
  })
}

