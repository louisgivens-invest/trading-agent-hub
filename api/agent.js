/**
 * api/agent.js
 * PDT-1 Trading Agent — Full strategy engine
 * Strategies: Momentum · Mean Reversion · RSI/MACD/SMA · News Sentiment
 * Mode: Automated with email/SMS alerts · Risk: Aggressive
 */

import Anthropic from '@anthropic-ai/sdk'

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

// ─── T212 helper ──────────────────────────────────────────────────────────────
async function t212(path, method = 'GET', body = null) {
  const key    = process.env.T212_API_KEY
  const secret = process.env.T212_API_SECRET
  const live   = process.env.T212_LIVE === 'true'
  const base   = live
    ? 'https://live.trading212.com/api/v0'
    : 'https://demo.trading212.com/api/v0'
  const creds  = Buffer.from(`${key}:${secret}`).toString('base64')
  const opts   = {
    method,
    headers: { Authorization: `Basic ${creds}`, 'Content-Type': 'application/json' },
  }
  if (body && method !== 'GET') opts.body = JSON.stringify(body)
  const res  = await fetch(`${base}${path}`, opts)
  const text = await res.text()
  if (!res.ok) throw new Error(`T212 ${res.status}: ${text}`)
  return text ? JSON.parse(text) : {}
}

// ─── Price history from Yahoo Finance (no auth needed) ────────────────────────
async function fetchPriceHistory(symbol, range = '3mo', interval = '1d') {
  const ticker = symbol.replace(/_US_EQ$/, '').replace(/_.*$/, '')
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?range=${range}&interval=${interval}&includePrePost=false`
  try {
    const res  = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
    const json = await res.json()
    const closes     = json?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? []
    const timestamps = json?.chart?.result?.[0]?.timestamp ?? []
    return closes.filter(Boolean).map((c, i) => ({ close: c, ts: timestamps[i] }))
  } catch { return [] }
}

// ─── Technical indicators ─────────────────────────────────────────────────────
function sma(prices, period) {
  if (prices.length < period) return null
  return prices.slice(-period).reduce((a, b) => a + b, 0) / period
}

function ema(prices, period) {
  if (prices.length < period) return null
  const k   = 2 / (period + 1)
  let   val = prices.slice(0, period).reduce((a, b) => a + b, 0) / period
  for (let i = period; i < prices.length; i++) val = prices[i] * k + val * (1 - k)
  return val
}

function rsi(prices, period = 14) {
  if (prices.length < period + 1) return null
  const changes = prices.slice(-period - 1).map((p, i, a) => i === 0 ? 0 : p - a[i - 1]).slice(1)
  const avgGain = changes.filter(c => c > 0).reduce((a, b) => a + b, 0) / period
  const avgLoss = changes.filter(c => c < 0).reduce((a, b) => a + Math.abs(b), 0) / period
  if (avgLoss === 0) return 100
  return 100 - 100 / (1 + avgGain / avgLoss)
}

function computeSignals(closes) {
  if (!closes || closes.length < 5) return null
  const prices = closes.map(c => c.close)
  const last   = prices[prices.length - 1]
  const prev   = prices[prices.length - 2] ?? last
  const sma5   = sma(prices, 5)
  const sma20  = sma(prices, 20)
  const sma50  = sma(prices, 50)
  const rsiVal = rsi(prices, 14)
  const ema12  = ema(prices, 12)
  const ema26  = ema(prices, 26)
  const macdLine = (ema12 && ema26) ? ema12 - ema26 : null

  // Score each strategy independently
  const momentum   = (last > (sma20 ?? last) ? 1 : -1) + ((sma5 ?? 0) > (sma20 ?? 0) ? 1 : -1)
  const reversion  = rsiVal != null ? (rsiVal < 35 ? 2 : rsiVal < 45 ? 1 : rsiVal > 65 ? -2 : rsiVal > 55 ? -1 : 0) : 0
  const macdScore  = macdLine != null ? (macdLine > 0 ? 1 : -1) : 0
  const trend      = (sma5 && sma20 && sma50) ? (sma5 > sma20 && sma20 > sma50 ? 2 : sma5 < sma20 && sma20 < sma50 ? -2 : 0) : 0
  const total      = momentum + reversion + macdScore + trend

  const signal = total >= 4 ? 'STRONG_BUY' : total >= 2 ? 'BUY' : total <= -4 ? 'STRONG_SELL' : total <= -2 ? 'SELL' : 'HOLD'

  return {
    last: +last.toFixed(4),
    change1d: +((last - prev) / prev * 100).toFixed(2),
    sma5:    sma5  != null ? +sma5.toFixed(2)  : null,
    sma20:   sma20 != null ? +sma20.toFixed(2) : null,
    sma50:   sma50 != null ? +sma50.toFixed(2) : null,
    rsi:     rsiVal!= null ? +rsiVal.toFixed(1): null,
    macd:    macdLine != null ? +macdLine.toFixed(4) : null,
    scores: { momentum, reversion, macdScore, trend, total },
    signal,
  }
}

// ─── News sentiment ───────────────────────────────────────────────────────────
async function fetchSentiment(symbol) {
  const ticker  = symbol.replace(/_US_EQ$/, '').replace(/_.*$/, '')
  const newsKey = process.env.NEWS_API_KEY
  if (!newsKey) return { sentiment: 'NEUTRAL', note: 'Add NEWS_API_KEY env var for real news sentiment' }
  try {
    const res  = await fetch(`https://newsapi.org/v2/everything?q=${ticker}&sortBy=publishedAt&pageSize=5&apiKey=${newsKey}`)
    const json = await res.json()
    const headlines = (json.articles ?? []).map(a => a.title).filter(Boolean)
    const pos = ['surge','beat','record','growth','profit','upgrade','bullish','rise','gain','strong']
    const neg = ['miss','loss','fall','drop','cut','downgrade','bearish','crash','risk','decline']
    let score = 0
    headlines.forEach(h => {
      const l = h.toLowerCase()
      pos.forEach(w => { if (l.includes(w)) score++ })
      neg.forEach(w => { if (l.includes(w)) score-- })
    })
    return {
      sentiment: score > 1 ? 'POSITIVE' : score < -1 ? 'NEGATIVE' : 'NEUTRAL',
      score,
      headlines: headlines.slice(0, 3),
    }
  } catch { return { sentiment: 'NEUTRAL', headlines: [] } }
}

// ─── Alerts via Resend (email) + Twilio (SMS) ─────────────────────────────────
async function sendAlert(subject, body) {
  const results = []

  // Email — Resend (resend.com, free 3k/month)
  if (process.env.RESEND_API_KEY && process.env.ALERT_EMAIL) {
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from:    `PDT-1 <${process.env.ALERT_FROM_EMAIL ?? 'alerts@resend.dev'}>`,
          to:      [process.env.ALERT_EMAIL],
          subject: `[PDT-1] ${subject}`,
          text:    body,
        }),
      })
      results.push(r.ok ? '✓ email sent' : `✗ email ${r.status}`)
    } catch (e) { results.push(`✗ email: ${e.message}`) }
  }

  // SMS — Twilio
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
    try {
      const sid   = process.env.TWILIO_ACCOUNT_SID
      const auth  = process.env.TWILIO_AUTH_TOKEN
      const from  = process.env.TWILIO_FROM_PHONE
      const to    = process.env.ALERT_PHONE
      const creds = Buffer.from(`${sid}:${auth}`).toString('base64')
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method:  'POST',
        headers: { Authorization: `Basic ${creds}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body:    new URLSearchParams({ From: from, To: to, Body: `[PDT-1] ${subject}\n${body.slice(0, 280)}` }),
      })
      results.push(r.ok ? '✓ SMS sent' : `✗ SMS ${r.status}`)
    } catch (e) { results.push(`✗ SMS: ${e.message}`) }
  }

  if (!results.length) results.push('⚠ No alert channels configured — set RESEND_API_KEY/ALERT_EMAIL and/or TWILIO_* env vars')
  return results
}

// ─── Tool definitions ─────────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'get_account_summary',
    description: 'Get account balance, available cash, invested value.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_positions',
    description: 'Get all open positions: ticker, quantity, avg price, current price, P&L.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_pending_orders',
    description: 'Get all pending/unfilled orders.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'analyse_ticker',
    description: 'Fetch price history and compute RSI, MACD, SMA5/20/50, momentum score, reversion score, and news sentiment. ALWAYS call this before trading a ticker.',
    input_schema: {
      type: 'object',
      properties: {
        ticker: { type: 'string', description: 'T212 ticker e.g. AAPL_US_EQ' },
      },
      required: ['ticker'],
    },
  },
  {
    name: 'place_market_order',
    description: 'Place an immediate market order. Positive qty = BUY, negative = SELL.',
    input_schema: {
      type: 'object',
      properties: {
        ticker:   { type: 'string' },
        quantity: { type: 'number', description: 'Positive=buy negative=sell, can be fractional' },
        reason:   { type: 'string', description: 'Why you are placing this trade' },
      },
      required: ['ticker', 'quantity', 'reason'],
    },
  },
  {
    name: 'place_stop_loss',
    description: 'Place a stop-loss order. Use negative quantity. Set immediately after opening a position.',
    input_schema: {
      type: 'object',
      properties: {
        ticker:    { type: 'string' },
        quantity:  { type: 'number', description: 'Negative quantity for a sell stop-loss' },
        stopPrice: { type: 'number' },
      },
      required: ['ticker', 'quantity', 'stopPrice'],
    },
  },
  {
    name: 'place_limit_order',
    description: 'Place a limit order at a specific price.',
    input_schema: {
      type: 'object',
      properties: {
        ticker:     { type: 'string' },
        quantity:   { type: 'number' },
        limitPrice: { type: 'number' },
        reason:     { type: 'string' },
      },
      required: ['ticker', 'quantity', 'limitPrice', 'reason'],
    },
  },
  {
    name: 'cancel_order',
    description: 'Cancel a pending order by its ID.',
    input_schema: {
      type: 'object',
      properties: { orderId: { type: 'string' } },
      required: ['orderId'],
    },
  },
  {
    name: 'send_alert',
    description: 'Send email/SMS alert to the account owner. Use after every trade and at the end of each run.',
    input_schema: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        body:    { type: 'string' },
      },
      required: ['subject', 'body'],
    },
  },
]

// ─── Tool executor ────────────────────────────────────────────────────────────
async function executeTool(name, input) {
  switch (name) {
    case 'get_account_summary':  return await t212('/equity/account/summary')
    case 'get_positions':        return await t212('/equity/positions')
    case 'get_pending_orders':   return await t212('/equity/orders')

    case 'analyse_ticker': {
      const [daily, weekly, sentiment] = await Promise.all([
        fetchPriceHistory(input.ticker, '3mo', '1d'),
        fetchPriceHistory(input.ticker, '6mo', '1wk'),
        fetchSentiment(input.ticker),
      ])
      const signals       = computeSignals(daily)
      const weeklySignals = computeSignals(weekly)
      return {
        ticker:         input.ticker,
        dailySignals:   signals,
        weeklyTrend:    weeklySignals?.signal ?? 'UNKNOWN',
        newsSentiment:  sentiment,
        recommendation: signals?.signal ?? 'HOLD',
        summary: signals
          ? `${input.ticker}: ${signals.signal} (score ${signals.scores.total}) | RSI ${signals.rsi} | MACD ${signals.macd} | 1d ${signals.change1d}% | News ${sentiment.sentiment}`
          : `${input.ticker}: insufficient price data`,
      }
    }

    case 'place_market_order':
      return {
        ...(await t212('/equity/orders/market', 'POST', { ticker: input.ticker, quantity: input.quantity })),
        reason: input.reason,
      }

    case 'place_stop_loss':
      return await t212('/equity/orders/stop', 'POST', {
        ticker:    input.ticker,
        quantity:  input.quantity,
        stopPrice: input.stopPrice,
      })

    case 'place_limit_order':
      return await t212('/equity/orders/limit', 'POST', {
        ticker: input.ticker, quantity: input.quantity,
        limitPrice: input.limitPrice, timeValidity: 'DAY',
      })

    case 'cancel_order':
      return await t212(`/equity/orders/${input.orderId}`, 'DELETE')

    case 'send_alert':
      return { sent: await sendAlert(input.subject, input.body) }

    default:
      return { error: `Unknown tool: ${name}` }
  }
}

// ─── System prompt ────────────────────────────────────────────────────────────
function systemPrompt(dryRun, isLive) {
  return `You are PDT-1, an aggressive autonomous day trading agent on Trading 212 ${isLive ? 'LIVE' : 'PAPER'} Invest.

## Strategy stack (use ALL four on every scan)
1. MOMENTUM     — SMA5 > SMA20 > SMA50, price trending up, positive MACD → buy
2. MEAN REVERSION — RSI < 35 and price near SMA support → buy the dip
3. TECHNICALS   — MACD crossover, SMA crossovers, RSI extremes
4. NEWS SENTIMENT — positive headlines reinforce buys, negative reinforce sells/avoidance

## Every run, follow this process exactly
1. get_account_summary → know your cash and portfolio value
2. get_positions → review open positions; check P&L and whether stop-losses are placed
3. get_pending_orders → cancel any stale orders if needed
4. Scan watchlist: call analyse_ticker for EACH ticker below
5. Score each ticker across all 4 strategies
6. Execute trades on STRONG_BUY (score ≥ 4) or strong multi-strategy confluence
7. Immediately after each buy: place_stop_loss at 6-8% below entry
8. Close positions where signal has reversed to SELL/STRONG_SELL
9. send_alert with full session summary (trades placed, P&L, watchlist scores)

## Watchlist
AAPL_US_EQ, NVDA_US_EQ, MSFT_US_EQ, META_US_EQ, GOOGL_US_EQ, AMZN_US_EQ, TSLA_US_EQ, AMD_US_EQ, NFLX_US_EQ, CRM_US_EQ

## Position sizing (aggressive)
- STRONG_BUY: up to 8% of total portfolio value
- BUY:        up to 5% of total portfolio value
- Hard cap:   £2,000 per trade
- Max 5 concurrent positions
- Never deploy more than 80% of available cash

## Hard risk limits
- Stop-loss: 6-8% below entry (always set immediately after a buy)
- Daily loss limit: if total P&L < -15%, STOP all trading and alert immediately
- Never average down into a losing position

${dryRun
  ? '⚠️  DRY RUN MODE: Analyse fully, explain every decision, but do NOT call place_market_order / place_stop_loss / place_limit_order. Read-only tools and send_alert are fine.'
  : '✅ LIVE EXECUTION: Be decisive. Complete the full process. Place trades where signals are strong.'}

Today: ${new Date().toUTCString()} | US markets: 14:30–21:00 UTC`
}

// ─── Agentic loop ─────────────────────────────────────────────────────────────
async function runAgentLoop(instruction, history, dryRun, isLive) {
  const messages    = [...history, { role: 'user', content: instruction }]
  const agentLog    = []
  const trades      = []
  let   iterations  = 0

  let response = await client.messages.create({
    model: 'claude-sonnet-4-20250514', max_tokens: 4096,
    system: systemPrompt(dryRun, isLive), tools: TOOLS, messages,
  })

  while (response.stop_reason === 'tool_use' && iterations < 25) {
    iterations++
    messages.push({ role: 'assistant', content: response.content })

    const toolResultBlocks = []
    for (const block of response.content.filter(b => b.type === 'tool_use')) {
      agentLog.push({ type: 'call', tool: block.name, input: block.input })
      const result = await executeTool(block.name, block.input)
      agentLog.push({ type: 'result', tool: block.name, result })
      if (['place_market_order', 'place_stop_loss', 'place_limit_order'].includes(block.name)) {
        trades.push({ tool: block.name, input: block.input, result })
      }
      toolResultBlocks.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(result) })
    }

    messages.push({ role: 'user', content: toolResultBlocks })
    response = await client.messages.create({
      model: 'claude-sonnet-4-20250514', max_tokens: 4096,
      system: systemPrompt(dryRun, isLive), tools: TOOLS, messages,
    })
  }

  const reply = response.content.filter(b => b.type === 'text').map(b => b.text).join('\n')
  return { reply, agentLog, trades, iterations, updatedHistory: messages }
}

export { runAgentLoop }

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set' })
  if (!process.env.T212_API_KEY)      return res.status(500).json({ error: 'T212_API_KEY not set' })

  const {
    instruction = 'Run your full trading session: scan the watchlist, review all positions, and execute trades where signals are strong.',
    history = [],
    dryRun  = true,
  } = req.body

  try {
    const result = await runAgentLoop(instruction, history, dryRun, process.env.T212_LIVE === 'true')
    return res.status(200).json({ ...result, dryRun, isLive: process.env.T212_LIVE === 'true' })
  } catch (err) {
    console.error('[agent error]', err)
    return res.status(500).json({ error: err.message })
  }
}
