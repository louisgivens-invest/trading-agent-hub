/**
 * api/cron.js
 * Vercel cron job — runs PDT-1 automatically every 15 minutes during market hours.
 *
 * Schedule is set in vercel.json:
 *   "crons": [{ "path": "/api/cron", "schedule": "0,15,30,45 14-20 * * 1-5" }]
 *
 * That runs Mon–Fri at :00, :15, :30, :45 past 14:00–20:00 UTC
 * (covers US market hours 14:30–21:00 UTC with a small buffer)
 */

import { runAgentLoop } from './agent.js'

export default async function handler(req, res) {
  // Vercel cron sends GET requests. Protect against external calls.
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.authorization
    if (auth !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: 'Unauthorised' })
    }
  }

  // Only run during US market hours (14:30–21:00 UTC, Mon–Fri)
  const now    = new Date()
  const day    = now.getUTCDay()    // 0=Sun 6=Sat
  const hour   = now.getUTCHours()
  const minute = now.getUTCMinutes()
  const timeUTC = hour * 60 + minute

  const marketOpen  = 14 * 60 + 30  // 14:30 UTC
  const marketClose = 21 * 60        // 21:00 UTC

  if (day === 0 || day === 6) {
    return res.status(200).json({ skipped: true, reason: 'Weekend — markets closed' })
  }
  if (timeUTC < marketOpen || timeUTC >= marketClose) {
    return res.status(200).json({ skipped: true, reason: `Outside market hours (current UTC: ${hour}:${String(minute).padStart(2,'0')})` })
  }

  console.log(`[cron] PDT-1 run triggered at ${now.toUTCString()}`)

  try {
    const dryRun = process.env.AGENT_DRY_RUN !== 'false'   // default DRY RUN unless explicitly disabled
    const isLive = process.env.T212_LIVE === 'true'

    const result = await runAgentLoop(
      'Run your full trading session: scan the entire watchlist, review all open positions, manage stop-losses, and execute trades where you see strong multi-strategy signals.',
      [],   // fresh history each cron run
      dryRun,
      isLive,
    )

    console.log(`[cron] Complete — ${result.trades.length} trades, ${result.iterations} iterations`)
    console.log(`[cron] Summary: ${result.reply.slice(0, 300)}`)

    return res.status(200).json({
      ok:         true,
      tradesCount: result.trades.length,
      iterations:  result.iterations,
      dryRun,
      isLive,
      summary:    result.reply.slice(0, 500),
    })
  } catch (err) {
    console.error('[cron error]', err)
    return res.status(500).json({ error: err.message })
  }
}
