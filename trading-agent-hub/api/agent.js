/**
 * api/agent.js
 * Vercel serverless function — runs the AI trading agent via Anthropic API.
 * Claude uses tools to read positions and place orders on Trading 212.
 *
 * Usage from frontend:
 *   fetch('/api/agent', {
 *     method: 'POST',
 *     headers: { 'Content-Type': 'application/json' },
 *     body: JSON.stringify({ instruction: 'Review my positions and apply stop-losses', history: [] })
 *   })
 */

import Anthropic from '@anthropic-ai/sdk'

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

// ─── T212 helper (server-side, same auth as the proxy) ───────────────────────
async function t212(path, method = 'GET', body = null) {
  const apiKey    = process.env.T212_API_KEY
  const apiSecret = process.env.T212_API_SECRET
  const useLive   = process.env.T212_LIVE === 'true'
  const base      = useLive
    ? 'https://live.trading212.com/api/v0'
    : 'https://demo.trading212.com/api/v0'
  const credentials = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')

  const opts = {
    method,
    headers: { Authorization: `Basic ${credentials}`, 'Content-Type': 'application/json' },
  }
  if (body && method !== 'GET') opts.body = JSON.stringify(body)

  const res  = await fetch(`${base}${path}`, opts)
  const text = await res.text()
  return text ? JSON.parse(text) : {}
}

// ─── Tool definitions (sent to Claude) ───────────────────────────────────────
const tools = [
  {
    name: 'get_account_summary',
    description: 'Get the current account balance, available cash, and invested value.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_positions',
    description: 'Get all currently open positions including ticker, quantity, average price, current price, and P&L.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_pending_orders',
    description: 'Get all pending (unfilled) orders.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_order_history',
    description: 'Get recent filled or cancelled orders.',
    input_schema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Number of orders to return (max 50)', default: 20 },
      },
      required: [],
    },
  },
  {
    name: 'place_market_order',
    description: 'Place a market order. Positive quantity = BUY, negative quantity = SELL. Use this to open or close positions immediately.',
    input_schema: {
      type: 'object',
      properties: {
        ticker:   { type: 'string',  description: 'T212 ticker symbol e.g. AAPL_US_EQ' },
        quantity: { type: 'number',  description: 'Positive to buy, negative to sell. Can be fractional.' },
        extendedHours: { type: 'boolean', description: 'Allow fill outside standard hours', default: false },
      },
      required: ['ticker', 'quantity'],
    },
  },
  {
    name: 'place_stop_order',
    description: 'Place a stop (stop-loss) order. Triggers a market order when the stopPrice is reached.',
    input_schema: {
      type: 'object',
      properties: {
        ticker:    { type: 'string', description: 'T212 ticker symbol e.g. AAPL_US_EQ' },
        quantity:  { type: 'number', description: 'Positive to buy-stop, negative to sell-stop (stop-loss)' },
        stopPrice: { type: 'number', description: 'Price at which the stop triggers' },
      },
      required: ['ticker', 'quantity', 'stopPrice'],
    },
  },
  {
    name: 'place_limit_order',
    description: 'Place a limit order. Fills at limitPrice or better.',
    input_schema: {
      type: 'object',
      properties: {
        ticker:     { type: 'string', description: 'T212 ticker symbol e.g. AAPL_US_EQ' },
        quantity:   { type: 'number', description: 'Positive to buy, negative to sell' },
        limitPrice: { type: 'number', description: 'Limit price' },
        timeValidity: { type: 'string', enum: ['DAY', 'GTC'], description: 'Day or Good-Till-Cancelled', default: 'DAY' },
      },
      required: ['ticker', 'quantity', 'limitPrice'],
    },
  },
  {
    name: 'cancel_order',
    description: 'Cancel a pending order by its ID.',
    input_schema: {
      type: 'object',
      properties: {
        orderId: { type: 'string', description: 'The order ID to cancel' },
      },
      required: ['orderId'],
    },
  },
]

// ─── Tool executor ────────────────────────────────────────────────────────────
async function executeTool(name, input) {
  switch (name) {
    case 'get_account_summary':
      return await t212('/equity/account/summary')

    case 'get_positions':
      return await t212('/equity/positions')

    case 'get_pending_orders':
      return await t212('/equity/orders')

    case 'get_order_history': {
      const limit = input.limit ?? 20
      return await t212(`/equity/history/orders?limit=${limit}`)
    }

    case 'place_market_order':
      return await t212('/equity/orders/market', 'POST', {
        ticker: input.ticker,
        quantity: input.quantity,
        extendedHours: input.extendedHours ?? false,
      })

    case 'place_stop_order':
      return await t212('/equity/orders/stop', 'POST', {
        ticker: input.ticker,
        quantity: input.quantity,
        stopPrice: input.stopPrice,
      })

    case 'place_limit_order':
      return await t212('/equity/orders/limit', 'POST', {
        ticker: input.ticker,
        quantity: input.quantity,
        limitPrice: input.limitPrice,
        timeValidity: input.timeValidity ?? 'DAY',
      })

    case 'cancel_order':
      return await t212(`/equity/orders/${input.orderId}`, 'DELETE')

    default:
      return { error: `Unknown tool: ${name}` }
  }
}

// ─── Main handler ─────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set in environment variables.' })
  }
  if (!process.env.T212_API_KEY) {
    return res.status(500).json({ error: 'T212_API_KEY not set in environment variables.' })
  }

  const { instruction, history = [], dryRun = true } = req.body

  if (!instruction) {
    return res.status(400).json({ error: 'Missing field: instruction' })
  }

  const useLive = process.env.T212_LIVE === 'true'

  const systemPrompt = `You are PDT-1, a personal day trading agent managing a Trading 212 ${useLive ? 'LIVE' : 'PAPER'} account.

Your job is to:
1. Review the current portfolio and market positions when asked
2. Apply trading strategies (SMA crossover, RSI, stop-losses) based on the user's instructions
3. Place, modify, or cancel orders using the available tools
4. Always explain your reasoning before placing any order
5. Respect risk controls: never place a single order above £500, stop trading if daily losses exceed £200

${dryRun ? `⚠️  DRY RUN MODE: Analyse and explain what you would do, but DO NOT call place_market_order, place_stop_order, or place_limit_order. You may still call read-only tools.` : `✅ LIVE MODE: You may use all tools including order placement.`}

Trading 212 ticker format: SYMBOL_US_EQ for US stocks (e.g. AAPL_US_EQ, NVDA_US_EQ).
Sell orders must use negative quantity.
Always check current positions before placing orders.`

  const messages = [
    ...history,
    { role: 'user', content: instruction },
  ]

  const agentLog = []    // what the agent did
  const toolResults = [] // results for the response

  try {
    // Agentic loop — Claude can call multiple tools in sequence
    let response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 2048,
      system: systemPrompt,
      tools,
      messages,
    })

    let iterations = 0
    const MAX_ITERATIONS = 10

    while (response.stop_reason === 'tool_use' && iterations < MAX_ITERATIONS) {
      iterations++
      const assistantMessage = { role: 'assistant', content: response.content }
      messages.push(assistantMessage)

      const toolUseBlocks = response.content.filter(b => b.type === 'tool_use')
      const toolResultBlocks = []

      for (const block of toolUseBlocks) {
        agentLog.push({ type: 'tool_call', tool: block.name, input: block.input })

        const result = await executeTool(block.name, block.input)

        agentLog.push({ type: 'tool_result', tool: block.name, result })
        toolResults.push({ tool: block.name, input: block.input, result })

        toolResultBlocks.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: JSON.stringify(result),
        })
      }

      messages.push({ role: 'user', content: toolResultBlocks })

      response = await client.messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 2048,
        system: systemPrompt,
        tools,
        messages,
      })
    }

    // Extract final text response
    const finalText = response.content
      .filter(b => b.type === 'text')
      .map(b => b.text)
      .join('\n')

    return res.status(200).json({
      reply: finalText,
      agentLog,
      toolResults,
      dryRun,
      iterations,
      // Return updated history for the frontend to pass back next time
      updatedHistory: messages,
    })
  } catch (err) {
    console.error('[agent error]', err)
    return res.status(500).json({ error: err.message })
  }
}
