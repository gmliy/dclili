import { NextResponse } from 'next/server'

import { getEffectivePaymentConfig } from '@/lib/integrations'
import { fulfillOrder, verifyEpaySign } from '@/lib/payment'

export const dynamic = 'force-dynamic'

function plainNotifyResponse(body: string, status: number) {
  return new NextResponse(body, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

async function handleEpayNotify(params: Record<string, string>) {
  try {
    const payCfg = await getEffectivePaymentConfig()
    const epayKey = payCfg.epayKey
    const epayPid = payCfg.epayPid
    if (!payCfg.epayEnabled || !epayKey || !epayPid) {
      return plainNotifyResponse('epay not configured', 503)
    }

    if (!verifyEpaySign(params, epayKey)) {
      return plainNotifyResponse('fail', 400)
    }

    // 强制校验商户号存在且一致
    if (!params.pid || params.pid !== epayPid) {
      console.error(`[epay/notify] pid mismatch: received=${params.pid || '(empty)'}`)
      return plainNotifyResponse('fail', 400)
    }

    if (params.trade_status === 'TRADE_SUCCESS') {
      const orderNo = params.out_trade_no || ''
      const tradeNo = params.trade_no || undefined
      const moneyNum = Number(params.money)
      const paidAmountCents = Number.isFinite(moneyNum) ? Math.round(moneyNum * 100) : NaN

      if (!orderNo || !Number.isFinite(paidAmountCents) || paidAmountCents <= 0) {
        return plainNotifyResponse('fail', 400)
      }

      const ok = await fulfillOrder(orderNo, {
        providerTradeNo: tradeNo,
        paidAmountCents,
        paidCurrency: 'CNY',
        expectedProviders: ['epay_alipay', 'epay_wxpay'],
      })

      if (!ok) {
        return plainNotifyResponse('fail', 400)
      }
    }

    return plainNotifyResponse('success', 200)
  } catch (err) {
    console.error('[epay/notify] error:', err)
    return plainNotifyResponse('fail', 500)
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const params: Record<string, string> = {}
  url.searchParams.forEach((value, key) => {
    params[key] = value
  })
  return handleEpayNotify(params)
}

export async function POST(request: Request) {
  const contentType = request.headers.get('content-type') || ''
  const params: Record<string, string> = {}

  try {
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const text = await request.text()
      const sp = new URLSearchParams(text)
      sp.forEach((value, key) => {
        params[key] = value
      })
    } else if (contentType.includes('multipart/form-data')) {
      const fd = await request.formData()
      fd.forEach((value, key) => {
        if (typeof value === 'string') params[key] = value
      })
    } else {
      const url = new URL(request.url)
      url.searchParams.forEach((value, key) => {
        params[key] = value
      })
    }
  } catch {
    return plainNotifyResponse('fail', 400)
  }

  return handleEpayNotify(params)
}
