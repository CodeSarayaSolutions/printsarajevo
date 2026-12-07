import { NextResponse } from 'next/server'
import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'
import {
  buildBankartEventKey,
  getBankartConfig,
  isBankartCallbackDateFresh,
  isOrderNotFoundError,
  resolveBankartOrderNumber,
  verifyBankartCallbackSignature,
} from '@/lib/bankart'
import {
  claimAndApplyBankartCallback,
  type BankartCallbackOrder,
  type ClaimAndApplyResult,
} from '@/lib/bankart-payment'

export function bankartAckResponse(): NextResponse {
  return new NextResponse('OK', {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

export type BankartCallbackProcessInput = {
  queryOrderNumber: string
  rawBody: string
  payload: Record<string, unknown>
  receivedSignature: string | null
  dateHeader: string
  requestUri: string
  contentType: string | null
  idempotencyKey: string | null
}

export type BankartCallbackProcessResult =
  | { ack: true; drainJobs: boolean; duplicate?: boolean }
  | { ack: false; status: number; error: string }

export type BankartCallbackDeps = {
  getConfig: () => { sharedSecret: string }
  verifySignature: typeof verifyBankartCallbackSignature
  checkDateFreshness: typeof isBankartCallbackDateFresh
  loadOrder: (orderNumber: string) => Promise<BankartCallbackOrder | null>
  claimAndApply: (input: {
    order: BankartCallbackOrder
    payload: Record<string, unknown>
    eventKey: string
    signature?: string | null
    idempotencyKey?: string | null
  }) => Promise<ClaimAndApplyResult>
}

async function defaultLoadOrder(orderNumber: string): Promise<BankartCallbackOrder | null> {
  const supabase = createSupabaseAdmin()
  const { data, error } = await supabase
    .from('orders')
    .select('id, order_number, status, payment_status, payment_reference, total')
    .eq('order_number', orderNumber)
    .eq('payment_method','bankart_debit')
    .single()

  if (error) {
    if (isOrderNotFoundError(error)) return null
    throw new Error(error.message)
  }
  if (!data) return null
  return {
    id: data.id,
    order_number: data.order_number,
    status: data.status,
    payment_status: data.payment_status,
    payment_reference: data.payment_reference,
    total: Number(data.total),
  }
}

export function createDefaultBankartCallbackDeps(): BankartCallbackDeps {
  return {
    getConfig: () => ({ sharedSecret: getBankartConfig().sharedSecret }),
    verifySignature: verifyBankartCallbackSignature,
    checkDateFreshness: isBankartCallbackDateFresh,
    loadOrder: defaultLoadOrder,
    claimAndApply: claimAndApplyBankartCallback,
  }
}

export async function processBankartCallback(
  input: BankartCallbackProcessInput,
  deps: BankartCallbackDeps = createDefaultBankartCallbackDeps()
): Promise<BankartCallbackProcessResult> {
  const orderNumber = resolveBankartOrderNumber(input.queryOrderNumber, input.payload)
  if (!orderNumber) {
    return { ack: false, status: 400, error: 'Missing order number' }
  }

  const cfg = deps.getConfig()
  const verification = deps.verifySignature(
    input.rawBody,
    input.receivedSignature,
    cfg.sharedSecret,
    input.dateHeader,
    input.requestUri,
    input.contentType
  )
  if (!verification.valid) {
    console.error('Bankart callback signature rejected:', {
      orderNumber,
      reason: verification.reason,
      uri: input.requestUri,
    })
    return { ack: false, status: 401, error: 'Invalid signature' }
  }

  const freshness = deps.checkDateFreshness(input.dateHeader)
  if (!freshness.fresh) {
    console.error('Bankart callback date rejected:', {
      orderNumber,
      reason: freshness.reason,
    })
    return { ack: false, status: 401, error: 'Stale or invalid date' }
  }

  const order = await deps.loadOrder(orderNumber)
  if (!order) {
    console.warn('Bankart callback for unknown order acknowledged:', { orderNumber })
    return { ack: true, drainJobs: false }
  }

  const result = await deps.claimAndApply({
    order,
    payload: input.payload,
    eventKey: buildBankartEventKey(input.payload),
    signature: verification.signature,
    idempotencyKey: input.idempotencyKey,
  })

  return {
    ack: true,
    drainJobs: result.enqueuedNotification || result.applied,
    duplicate: result.duplicate,
  }
}
