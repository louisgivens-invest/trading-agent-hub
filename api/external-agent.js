/**
 * api/external-agent.js
 *
 * Proxies requests from the Trading Hub UI to your external AI trading agent.
 *
 * Required Vercel environment variables:
 *   TRADING_AGENT_URL     — base URL of your external agent e.g. https://your-agent.com
 *   TRADING_AGENT_API_KEY — API key your external agent expects
 *
 * Usage from the frontend:
 *   fetch('/api/external-agent', {
 *     method: 'POST',
 *     headers: { 'Content-Type': 'application/json' },
 *     body: JSON.stringify({ message: 'Buy 1 share of Apple' })
 *   })
 */

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const agentUrl = process.env.TRADING_AGENT_URL
  const apiKey   = process.env.TRADING_AGENT_API_KEY

  if (!agentUrl) {
    return res.status(500).json({ error: 'TRADING_AGENT_URL not set in Vercel environment variables' })
  }
  if (!apiKey) {
    return res.status(500).json({ error: 'TRADING_AGENT_API_KEY not set in Vercel environment variables' })
  }

  const { message } = req.body

  if (!message) {
    return res.status(400).json({ error: 'Missing required field: message' })
  }

  try {
    const response = await fetch(`${agentUrl}/agent/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key':    apiKey,
      },
      body: JSON.stringify({ message }),
    })

    const text = await response.text()
    const data = text ? JSON.parse(text) : {}

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error ?? `External agent returned ${response.status}`,
      })
    }

    return res.status(200).json(data)

  } catch (err) {
    console.error('[external-agent error]', err)
    return res.status(502).json({ error: `Could not reach external agent: ${err.message}` })
  }
}
