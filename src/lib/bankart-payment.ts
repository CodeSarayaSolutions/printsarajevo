import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'
import {
  buildBankartEventKey,
  classifyBankartTransactionType,
  fetchBankartTransactionStatusByMerchantTransactionId,
  resolveBankartPaymentStatus,
  validateBankartCallbackAgainstOrder,
  type BankartResolvedPaymentStatus,
  type BankartTransactionKind,
} from '@/lib/bankart'

export type AppliedPaymentStatus = 'paid' | 'failed' | 'pending' | 'refunded' | 'partially_refunded'

export type BankartCallbackOrder = {
  id: string
  order_number: string
  status: string
  payment_status: string
  payment_reference: string | null
  total: number
  original_gateway_uuid?: string | null
}

export type OrderPaymentUpdate = {
  nextStatus: string
  nextPaymentStatus: string
  changed: boolean
  enqueuePaidEmail: boolean
}

export type BankartCallbackEvaluation = {
  kind: BankartTransactionKind
  resolvedPaymentStatus: BankartResolvedPaymentStatus
  applyPaymentStatus: AppliedPaymentStatus
  validationOk: boolean
  validationReason?: string
  update: OrderPaymentUpdate
}

const TERMINAL_PAYMENT_STATUSES = new Set(['paid', 'refunded', 'partially_refunded'])

export function refundPaymentStatusFromCumulative(
  cumulative: number,
  orderTotal: number
): 'refunded' | 'partially_refunded' {
  if (Number.isFinite(cumulative) && cumulative + 0.009 < orderTotal) {
    return 'partially_refunded'
  }
  return 'refunded'
}

export function refundPaymentStatus(
  amount: unknown,
  orderTotal: number
): 'refunded' | 'partially_refunded' {
  return refundPaymentStatusFromCumulative(Number(amount), orderTotal)
}

export function isSuccessfulRefundPayload(payload: Record<string, unknown>): boolean {
  return (
    classifyBankartTransactionType(payload) === 'refund' &&
    resolveBankartPaymentStatus(payload) === 'paid'
  )
}

export function sumSuccessfulRefundAmounts(
  rows: Array<{ payload: Record<string, unknown>; accepted?: boolean | null }>
): number {
  // Mirrors SQL: accepted IS TRUE plus successful refund type/result.
  return rows.reduce((sum, row) => {
    if (row.accepted !== true) return sum
    if (!isSuccessfulRefundPayload(row.payload)) return sum
    const amount = Number(row.payload.amount)
    return Number.isFinite(amount) ? sum + amount : sum
  }, 0)
}

export function extractReceivedMerchantTransactionId(
  payload: Record<string, unknown>
): string | null {
  if (typeof payload.merchantTransactionId !== 'string') return null
  const value = payload.merchantTransactionId.trim()
  return value || null
}

export function nextOrderUpdateFromPayment(input: {
  currentStatus: string
  currentPaymentStatus: string
  kind: BankartTransactionKind
  paymentStatus: AppliedPaymentStatus | BankartResolvedPaymentStatus
  cumulativeRefunded?: number
  orderTotal?: number
}): OrderPaymentUpdate {
  const { currentStatus, currentPaymentStatus, kind, paymentStatus } = input

  if (kind === 'unknown' || kind === 'reversal' || paymentStatus === 'pending') {
    return {
      nextStatus: currentStatus,
      nextPaymentStatus: currentPaymentStatus,
      changed: false,
      enqueuePaidEmail: false,
    }
  }

  let nextPaymentStatus = currentPaymentStatus
  let nextStatus = currentStatus
  let enqueuePaidEmail = false

  if (kind === 'refund') {
    const refundSucceeded =
      paymentStatus === 'paid' ||
      paymentStatus === 'refunded' ||
      paymentStatus === 'partially_refunded'
    if (refundSucceeded) {
      if (input.cumulativeRefunded != null && input.orderTotal != null) {
        nextPaymentStatus = refundPaymentStatusFromCumulative(
          input.cumulativeRefunded,
          input.orderTotal
        )
      } else if (paymentStatus === 'refunded' || paymentStatus === 'partially_refunded') {
        nextPaymentStatus = paymentStatus
      }
    }
  } else if (kind === 'purchase') {
    if (paymentStatus === 'paid') {
      if (currentPaymentStatus === 'pending' || currentPaymentStatus === 'failed') {
        nextPaymentStatus = 'paid'
        enqueuePaidEmail = true
      }
      if (currentStatus === 'pending' && (nextPaymentStatus === 'paid' || currentPaymentStatus === 'paid')) {
        nextStatus = 'confirmed'
      }
    } else if (paymentStatus === 'failed') {
      if (!TERMINAL_PAYMENT_STATUSES.has(currentPaymentStatus)) {
        nextPaymentStatus = 'failed'
      }
    }
  }

  return {
    nextStatus,
    nextPaymentStatus,
    changed: nextStatus !== currentStatus || nextPaymentStatus !== currentPaymentStatus,
    enqueuePaidEmail,
  }
}

export function evaluateBankartCallback(
  payload: Record<string, unknown>,
  order: BankartCallbackOrder,
  cumulativeRefunded?: number
): BankartCallbackEvaluation {
  const kind = classifyBankartTransactionType(payload)
  const resolvedPaymentStatus = resolveBankartPaymentStatus(payload)
  const validation = validateBankartCallbackAgainstOrder(payload, order, kind)
  const refundedAmount =
    cumulativeRefunded ??
    (kind === 'refund' && resolvedPaymentStatus === 'paid' ? Number(payload.amount) : 0)

  let applyPaymentStatus: AppliedPaymentStatus = resolvedPaymentStatus
  if (kind === 'refund' && resolvedPaymentStatus === 'paid') {
    applyPaymentStatus = refundPaymentStatusFromCumulative(refundedAmount, order.total)
  }

  const update = validation.ok
    ? nextOrderUpdateFromPayment({
        currentStatus: order.status,
        currentPaymentStatus: order.payment_status,
        kind,
        paymentStatus: resolvedPaymentStatus,
        cumulativeRefunded: kind === 'refund' ? refundedAmount : undefined,
        orderTotal: order.total,
      })
    : {
        nextStatus: order.status,
        nextPaymentStatus: order.payment_status,
        changed: false,
        enqueuePaidEmail: false,
      }

  return {
    kind,
    resolvedPaymentStatus,
    applyPaymentStatus,
    validationOk: validation.ok,
    validationReason: validation.ok ? undefined : validation.reason,
    update,
  }
}

export type ClaimAndApplyResult = {
  duplicate: boolean
  applied: boolean
  enqueuedNotification: boolean
  status: string
  paymentStatus: string
  error?: string
}

export function interpretClaimRpcResult(
  data: Record<string, unknown> | null | undefined,
  error: { code?: string; message?: string } | null | undefined,
  order: Pick<BankartCallbackOrder, 'status' | 'payment_status'>
): ClaimAndApplyResult {
  if (error) {
    throw new Error(error.message || 'Bankart claim RPC failed')
  }

  const result = data || {}
  return {
    duplicate: Boolean(result.duplicate),
    applied: Boolean(result.applied),
    enqueuedNotification: Boolean(result.enqueued_notification),
    status: String(result.status || order.status),
    paymentStatus: String(result.payment_status || order.payment_status),
  }
}

export async function claimAndApplyBankartCallback(input: {
  order: BankartCallbackOrder
  payload: Record<string, unknown>
  eventKey: string
  signature?: string | null
  idempotencyKey?: string | null
  changedBy?: string
  eventType?: string
}): Promise<ClaimAndApplyResult> {
  const kind = classifyBankartTransactionType(input.payload)
  const outcome = resolveBankartPaymentStatus(input.payload)
  const merchantTransactionId = extractReceivedMerchantTransactionId(input.payload)
  const gatewayUuid =
    (typeof input.payload.uuid === 'string' && input.payload.uuid) ||
    (typeof input.payload.referenceUuid === 'string' && input.payload.referenceUuid) ||
    null
  const changedBy = input.changedBy || 'bankart_callback'

  const sb = createSupabaseAdmin()
  const { data, error } = await sb.rpc('claim_and_apply_bankart_callback', {
    p_order_id: input.order.id,
    p_order_number: input.order.order_number,
    p_merchant_transaction_id: merchantTransactionId,
    p_gateway_uuid: gatewayUuid,
    p_event_key: input.eventKey,
    p_event_type: input.eventType || 'callback',
    p_payload: input.payload,
    p_signature: input.signature ?? null,
    p_signature_valid: true,
    p_idempotency_key: input.idempotencyKey ?? null,
    p_kind: kind,
    p_outcome: outcome,
    p_changed_by: changedBy,
  })

  return interpretClaimRpcResult(
    (data || null) as Record<string, unknown> | null,
    error,
    input.order
  )
}

export async function reconcileBankartOrderPayment(
  orderNumber: string
): Promise<AppliedPaymentStatus | null> {
  const sb = createSupabaseAdmin()
  const { data: order, error } = await sb
    .from('orders')
    .select('id, order_number, status, payment_method, payment_status, payment_reference, total')
    .eq('order_number', orderNumber.toUpperCase())
    .single()

  if (error || !order) return null
  if (order.payment_method !== 'bankart_debit' || !order.payment_reference) {
    return order.payment_status as AppliedPaymentStatus
  }

  if (order.payment_status !== 'pending') {
    return order.payment_status as AppliedPaymentStatus
  }

  try {
    const gateway = await fetchBankartTransactionStatusByMerchantTransactionId(order.payment_reference)
    const paymentStatus = resolveBankartPaymentStatus(gateway)
    if (paymentStatus === 'pending') {
      return 'pending'
    }

    const result = await claimAndApplyBankartCallback({
      order: {
        id: order.id,
        order_number: order.order_number,
        status: order.status,
        payment_status: order.payment_status,
        payment_reference: order.payment_reference,
        total: Number(order.total),
      },
      payload: gateway,
      eventKey: buildBankartEventKey(gateway),
      changedBy: 'bankart_status_sync',
      eventType: 'status_sync',
    })

    return (result.paymentStatus || order.payment_status) as AppliedPaymentStatus
  } catch (syncError) {
    console.error(`Bankart status sync failed for ${orderNumber}:`, syncError)
    return order.payment_status as AppliedPaymentStatus
  }
}
