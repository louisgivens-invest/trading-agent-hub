import { useState, useEffect, useCallback, useRef } from 'react'

// ─── All T212 calls go through the Vercel proxy ──────────────────────────────
async function t212(path, method = 'GET', body = null) {
  const res = await fetch('/api/t212', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, method, body }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `T212 error ${res.status}`)
  return data
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function fmt(n, sym = '£') {
  if (n === null || n === undefined || isNaN(n)) return '—'
  return sym + Number(Math.abs(n)).toFixed(2)
}
function fmtPnl(n) {
  if (n === null || n === undefined || isNaN(n)) return { str: '—', cls: 'neu' }
  return { str: (n >= 0 ? '+' : '-') + '£' + Math.abs(n).toFixed(2), cls: n >= 0 ? 'pos' : 'neg' }
}

// ─── Static mock data (strategies / risk) ────────────────────────────────────
const STRATEGIES_DEFAULT = [
  { id: 1, name: 'SMA Crossover',   meta: '5d / 20d · EMA',         pct: '+2.1%', pos: true,  on: true  },
  { id: 2, name: 'RSI Reversal',    meta: 'RSI 30/70 · overbought',  pct: '+0.8%', pos: true,  on: true  },
  { id: 3, name: 'News Sentiment',  meta: 'NLP feed · paused',       pct: '0.0%',  pos: null,  on: false },
  { id: 4, name: 'Stop-Loss Guard', meta: '2% trailing · always on', pct: 'active',pos: null,  on: true  },
]

const RISK_CONFIG = [
  { key: 'Max trade size',    val: '£500',      warn: false },
  { key: 'Daily loss limit',  val: '£200',      warn: true, used: 68, usedLabel: '68% used' },
  { key: 'Max open positions',val: '8',         warn: false },
  { key: 'Trading hours',     val: '08:00–16:30',warn: false },
  { key: 'Stop-loss default', val: '2% trail',  warn: false },
]

const NAV = [
  { id: 'dashboard',    label: 'Dashboard',    icon: '⊞', group: 'Overview' },
  { id: 'performance',  label: 'Performance',  icon: '◈', group: 'Overview' },
  { id: 'agent',        label: 'AI Agent',     icon: '⬡', group: 'Agent'    },
  { id: 'strategies',   label: 'Strategies',   icon: '∿', group: 'Agent'    },
  { id: 'risk',         label: 'Risk Controls',icon: '⊿', group: 'Agent'    },
  { id: 'transactions', label: 'Transactions', icon: '↕', group: 'History'  },
  { id: 'reports',      label: 'Reports',      icon: '▤', group: 'History'  },
]

// ─── CSS ─────────────────────────────────────────────────────────────────────
const CSS = `
  :root {
    --bg:  #080808; --bg1: #0f0f0f; --bg2: #141414; --bg3: #1a1a1a; --bg4: #222;
    --bdr: rgba(255,255,255,.07); --bdr2: rgba(255,255,255,.13);
    --txt: #f0f0f0; --txt2: #888; --txt3: #555;
    --g:   #00e676; --g2: #00b359; --gd: rgba(0,230,118,.08); --gd2: rgba(0,230,118,.15);
    --r:   #ff4444; --rd: rgba(255,68,68,.08);
    --a:   #ffab00; --ad: rgba(255,171,0,.08);
    --bl:  #448aff; --bld: rgba(68,138,255,.08);
    --mono: 'Space Mono', monospace;
    --sans: 'DM Sans', sans-serif;
  }
  *, *::before, *::after { box-sizing: border-box; margin:0; padding:0; }
  html,body,#root { height:100%; overflow:hidden; }
  body { background:var(--bg); color:var(--txt); font-family:var(--sans); -webkit-font-smoothing:antialiased; }

  .hub { display:flex; height:100vh; }

  /* ── Sidebar ── */
  .sb { width:196px; min-width:196px; background:var(--bg1); border-right:1px solid var(--bdr); display:flex; flex-direction:column; }
  .sb-logo { padding:18px 16px 14px; border-bottom:1px solid var(--bdr); }
  .sb-badge { display:inline-flex; align-items:center; gap:8px; background:var(--gd2); border:1px solid var(--g2); border-radius:4px; padding:6px 10px; margin-bottom:6px; }
  .sb-dot { width:6px; height:6px; border-radius:50%; background:var(--g); box-shadow:0 0 6px var(--g); }
  .sb-name { font-family:var(--mono); font-size:11px; font-weight:700; color:var(--g); letter-spacing:.1em; }
  .sb-sub  { font-family:var(--mono); font-size:9px; color:var(--txt3); letter-spacing:.05em; }
  .sb-nav  { flex:1; padding:10px 0; overflow-y:auto; }
  .sb-grp-lbl { font-family:var(--mono); font-size:9px; color:var(--txt3); letter-spacing:.12em; padding:8px 16px 3px; text-transform:uppercase; }
  .sb-item { display:flex; align-items:center; gap:8px; padding:7px 16px; font-size:13px; color:var(--txt2); cursor:pointer; border-left:2px solid transparent; transition:all .15s; font-family:var(--mono); font-size:11px; }
  .sb-item:hover { color:var(--txt); background:var(--bg3); }
  .sb-item.on { color:var(--g); border-left-color:var(--g); background:var(--gd); }
  .agent-pill { margin:0 10px 12px; background:var(--bg2); border:1px solid var(--bdr); border-radius:6px; padding:10px 12px; font-family:var(--mono); }
  .ap-lbl  { font-size:9px; color:var(--txt3); letter-spacing:.1em; margin-bottom:8px; }
  .ap-row  { display:flex; align-items:center; justify-content:space-between; }
  .ap-name { font-size:12px; color:var(--txt); }
  .toggle  { width:36px; height:20px; border-radius:10px; border:none; cursor:pointer; position:relative; transition:background .2s; }
  .toggle.on  { background:var(--g2); }
  .toggle.off { background:var(--bg4); border:1px solid var(--bdr2); }
  .t-knob { width:14px; height:14px; background:#fff; border-radius:50%; position:absolute; top:3px; transition:left .2s; }
  .toggle.on  .t-knob { left:19px; }
  .toggle.off .t-knob { left:3px;  }
  .ap-status { display:flex; align-items:center; gap:5px; margin-top:6px; }
  .pulse { width:6px; height:6px; border-radius:50%; background:var(--g); box-shadow:0 0 6px var(--g); animation:pulse 2s infinite; }
  .pulse.off { background:var(--txt3); box-shadow:none; animation:none; }
  @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.4} }
  .ap-st  { font-size:10px; color:var(--g); }
  .ap-st.off { color:var(--txt3); }

  /* ── Main ── */
  .main { flex:1; overflow-y:auto; display:flex; flex-direction:column; }
  .topbar { background:var(--bg1); border-bottom:1px solid var(--bdr); padding:11px 20px; display:flex; align-items:center; justify-content:space-between; position:sticky; top:0; z-index:10; font-family:var(--mono); }
  .tb-left { display:flex; align-items:center; gap:12px; }
  .tb-title { font-size:11px; color:var(--txt); letter-spacing:.1em; }
  .env-badge { font-size:10px; padding:3px 8px; border-radius:3px; cursor:pointer; font-family:var(--mono); transition:all .15s; }
  .env-badge.live { background:var(--gd2); color:var(--g); border:1px solid var(--g2); }
  .env-badge.demo { background:var(--ad);  color:var(--a); border:1px solid rgba(255,171,0,.3); }
  .conn-ok { font-size:10px; color:var(--g2); }
  .tb-right { display:flex; align-items:center; gap:8px; }
  .btn { font-size:10px; padding:5px 10px; border-radius:4px; border:1px solid var(--bdr2); background:transparent; color:var(--txt2); cursor:pointer; font-family:var(--mono); display:flex; align-items:center; gap:4px; transition:all .15s; }
  .btn:hover  { color:var(--txt); background:var(--bg3); }
  .btn:disabled { opacity:.4; cursor:not-allowed; }
  .btn.danger  { border-color:rgba(255,68,68,.35); color:var(--r); }
  .btn.danger:hover  { background:var(--rd); }
  .btn.primary { border-color:var(--g2); color:var(--g); }
  .btn.primary:hover { background:var(--gd2); }

  /* ── Content ── */
  .content { padding:16px 20px; display:flex; flex-direction:column; gap:14px; }
  .err-bar { padding:8px 12px; background:var(--rd); border:1px solid rgba(255,68,68,.2); border-radius:4px; font-size:10px; color:var(--r); font-family:var(--mono); }
  
  /* ── Metrics ── */
  .metrics { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; }
  .metric  { background:var(--bg2); border:1px solid var(--bdr); border-radius:6px; padding:14px; font-family:var(--mono); }
  .m-lbl { font-size:9px; color:var(--txt3); letter-spacing:.1em; margin-bottom:8px; }
  .m-val { font-size:20px; font-weight:700; color:var(--txt); }
  .m-val.g { color:var(--g); } .m-val.r { color:var(--r); }
  .m-sub { font-size:9px; color:var(--txt3); margin-top:4px; }
  .m-sub.g { color:var(--g2); }

  /* ── Panels ── */
  .panel { background:var(--bg2); border:1px solid var(--bdr); border-radius:6px; overflow:hidden; }
  .ph { padding:10px 14px; border-bottom:1px solid var(--bdr); display:flex; align-items:center; justify-content:space-between; font-family:var(--mono); }
  .ph-title { font-size:10px; color:var(--txt2); letter-spacing:.08em; display:flex; align-items:center; gap:7px; }
  .ph-dot { width:5px; height:5px; border-radius:50%; background:var(--g); }
  .ph-dot.a { background:var(--a); } .ph-dot.b { background:var(--bl); } .ph-dot.r { background:var(--r); }
  .tabs { display:flex; gap:2px; }
  .tab { font-size:9px; padding:3px 8px; border-radius:3px; color:var(--txt3); cursor:pointer; font-family:var(--mono); letter-spacing:.05em; transition:all .15s; }
  .tab:hover { color:var(--txt2); }
  .tab.on { background:var(--bg4); color:var(--txt); }

  /* ── Table ── */
  .tbl-wrap { overflow-x:auto; }
  table { width:100%; border-collapse:collapse; font-family:var(--mono); }
  th { text-align:left; padding:7px 12px; color:var(--txt3); font-size:9px; font-weight:400; letter-spacing:.1em; border-bottom:1px solid var(--bdr); }
  td { padding:8px 12px; border-bottom:1px solid var(--bdr); color:var(--txt2); font-size:11px; }
  tr:last-child td { border-bottom:none; }
  tr:hover td { background:var(--bg3); }
  .tk { color:var(--txt); font-weight:700; }
  .tag { font-size:9px; padding:2px 6px; border-radius:3px; letter-spacing:.04em; display:inline-block; }
  .tag-buy   { background:var(--gd2); color:var(--g); }
  .tag-sell  { background:var(--rd);  color:var(--r); }
  .tag-stop  { background:var(--ad);  color:var(--a); }
  .tag-open  { background:var(--bld); color:var(--bl); }
  .tag-done  { background:var(--bg4); color:var(--txt3); border:1px solid var(--bdr2); }
  .pos { color:var(--g); } .neg { color:var(--r); } .neu { color:var(--txt3); }

  /* ── Grid layouts ── */
  .g2  { display:grid; grid-template-columns:1fr 280px; gap:14px; }
  .g2b { display:grid; grid-template-columns:1fr 280px; gap:14px; }
  .col { display:flex; flex-direction:column; gap:14px; }

  /* ── Strategies ── */
  .strat-row { display:flex; align-items:center; justify-content:space-between; padding:9px 14px; border-bottom:1px solid var(--bdr); font-family:var(--mono); }
  .strat-row:last-child { border-bottom:none; }
  .strat-name { font-size:11px; color:var(--txt); margin-bottom:2px; }
  .strat-meta { font-size:9px; color:var(--txt3); }
  .strat-r { display:flex; align-items:center; gap:8px; }
  .sm-toggle { width:30px; height:17px; border-radius:9px; border:none; cursor:pointer; position:relative; transition:background .2s; }
  .sm-toggle.on  { background:var(--g2); }
  .sm-toggle.off { background:var(--bg4); border:1px solid var(--bdr2); }
  .sm-knob { width:11px; height:11px; background:#fff; border-radius:50%; position:absolute; top:3px; transition:left .2s; }
  .sm-toggle.on  .sm-knob { left:16px; }
  .sm-toggle.off .sm-knob { left:3px;  }

  /* ── Risk ── */
  .risk-row { display:flex; align-items:center; justify-content:space-between; padding:9px 14px; border-bottom:1px solid var(--bdr); font-family:var(--mono); font-size:11px; }
  .risk-row:last-child { border-bottom:none; }
  .rk { color:var(--txt3); font-size:10px; }
  .rv { color:var(--txt); } .rw { color:var(--a); }
  .rbar { height:3px; width:80px; background:var(--bg4); border-radius:2px; overflow:hidden; margin-top:4px; }
  .rfill { height:3px; background:var(--a); border-radius:2px; }

  /* ── Positions ── */
  .pos-row { display:flex; align-items:center; justify-content:space-between; padding:9px 14px; border-bottom:1px solid var(--bdr); font-family:var(--mono); }
  .pos-row:last-child { border-bottom:none; }
  .pos-tk  { font-size:12px; font-weight:700; color:var(--txt); }
  .pos-det { font-size:9px; color:var(--txt3); margin-top:2px; }
  .mini-bar { width:50px; height:3px; background:var(--bg4); border-radius:2px; overflow:hidden; }
  .mini-fill { height:3px; border-radius:2px; }
  .pos-pnl { font-size:12px; font-weight:700; text-align:right; min-width:60px; }

  /* ── Chart ── */
  .chart-bars { display:flex; align-items:flex-end; gap:6px; height:90px; padding:12px 14px 0; }
  .bar-col { flex:1; display:flex; flex-direction:column; align-items:center; gap:4px; }
  .bar-body { width:100%; border-radius:2px 2px 0 0; transition:opacity .15s; cursor:default; }
  .bar-body:hover { opacity:.7; }
  .bar-lbl { font-size:8px; color:var(--txt3); font-family:var(--mono); }
  .chart-sub { font-family:var(--mono); font-size:10px; color:var(--g2); text-align:right; padding:6px 14px 10px; border-top:1px solid var(--bdr); margin-top:4px; }

  /* ── Agent chat ── */
  .agent-chat { display:flex; flex-direction:column; gap:0; height:340px; overflow-y:auto; padding:12px 14px; }
  .chat-msg { padding:8px 10px; border-radius:6px; font-size:12px; line-height:1.6; margin-bottom:8px; font-family:var(--sans); max-width:90%; }
  .chat-msg.user   { background:var(--gd2); color:var(--g); align-self:flex-end; border:1px solid var(--g2); font-family:var(--mono); font-size:11px; }
  .chat-msg.agent  { background:var(--bg3); color:var(--txt2); align-self:flex-start; border:1px solid var(--bdr2); white-space:pre-wrap; }
  .chat-msg.tool   { background:var(--bld); color:var(--bl); align-self:flex-start; font-family:var(--mono); font-size:10px; border:1px solid rgba(68,138,255,.2); }
  .chat-msg.err    { background:var(--rd); color:var(--r); align-self:flex-start; font-family:var(--mono); font-size:10px; }
  .chat-input-row  { display:flex; gap:8px; padding:10px 14px; border-top:1px solid var(--bdr); }
  .chat-input { flex:1; background:var(--bg3); border:1px solid var(--bdr2); border-radius:4px; padding:7px 10px; font-size:12px; color:var(--txt); font-family:var(--sans); outline:none; }
  .chat-input:focus { border-color:var(--g2); }
  .dryrun-row { display:flex; align-items:center; gap:8px; padding:8px 14px; border-top:1px solid var(--bdr); font-family:var(--mono); font-size:10px; color:var(--txt3); }

  /* ── Log ── */
  .log-body { max-height:100px; overflow-y:auto; padding:8px 12px; }
  .log-line { font-size:10px; color:var(--txt3); padding:2px 0; display:flex; gap:10px; font-family:var(--mono); }
  .log-t  { color:var(--txt3); min-width:48px; }
  .log-m  { color:var(--txt2); }
  .log-m.g { color:var(--g2); } .log-m.r { color:var(--r); } .log-m.a { color:var(--a); }

  /* ── Setup panel ── */
  .setup { background:var(--bg2); border:1px solid var(--bdr); border-radius:8px; padding:20px; font-family:var(--mono); }
  .setup-title { font-size:12px; color:var(--g); margin-bottom:6px; }
  .setup-desc  { font-size:11px; color:var(--txt2); margin-bottom:14px; line-height:1.7; font-family:var(--sans); }
  .setup-warn  { font-size:10px; color:var(--a); padding:8px 12px; background:var(--ad); border:1px solid rgba(255,171,0,.2); border-radius:4px; margin-bottom:12px; line-height:1.7; }
  .input-row   { display:flex; gap:8px; margin-bottom:10px; align-items:center; }
  .input-lbl   { font-size:10px; color:var(--txt3); width:88px; }
  .inp { flex:1; background:var(--bg3); border:1px solid var(--bdr2); border-radius:4px; padding:7px 10px; font-size:11px; color:var(--txt); font-family:var(--mono); outline:none; }
  .inp:focus { border-color:var(--g2); }
  .btn-row { display:flex; gap:8px; margin-top:10px; align-items:center; }

  /* ── Misc ── */
  .empty { padding:24px; text-align:center; font-family:var(--mono); font-size:10px; color:var(--txt3); }
  .spin-wrap { display:flex; align-items:center; gap:8px; padding:14px; font-family:var(--mono); font-size:10px; color:var(--txt3); }
  .spin { width:12px; height:12px; border:1px solid var(--bdr2); border-top-color:var(--g); border-radius:50%; animation:spin .8s linear infinite; }
  @keyframes spin { to { transform:rotate(360deg); } }
  ::-webkit-scrollbar { width:4px; height:4px; }
  ::-webkit-scrollbar-track { background:transparent; }
  ::-webkit-scrollbar-thumb { background:var(--bg4); border-radius:2px; }
`

// ─── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [page,       setPage]       = useState('dashboard')
  const [agentOn,    setAgentOn]    = useState(false)
  const [loading,    setLoading]    = useState(false)
  const [error,      setError]      = useState('')
  const [connected,  setConnected]  = useState(false)

  // T212 data
  const [account,    setAccount]    = useState(null)
  const [positions,  setPositions]  = useState([])
  const [orders,     setOrders]     = useState([])
  const [history,    setHistory]    = useState([])
  const [txTab,      setTxTab]      = useState('all')

  // Strategies
  const [strategies, setStrategies] = useState(STRATEGIES_DEFAULT)

  // Agent
  const [chatHistory,   setChatHistory]   = useState([])    // messages for the API
  const [chatDisplay,   setChatDisplay]   = useState([])    // what the UI shows
  const [instruction,   setInstruction]   = useState('')
  const [dryRun,        setDryRun]        = useState(true)
  const [agentLoading,  setAgentLoading]  = useState(false)

  // Logs
  const [logs, setLogs] = useState([
    { time: '—', msg: 'PDT-1 initialised', cls: 'g' },
    { time: '—', msg: 'Waiting for T212 connection', cls: 'a' },
  ])
  const logRef   = useRef(null)
  const chatRef  = useRef(null)

  const addLog = useCallback((msg, cls = '') => {
    const t = new Date().toTimeString().slice(0, 5)
    setLogs(l => [...l.slice(-79), { time: t, msg, cls }])
  }, [])

  useEffect(() => {
    if (logRef.current)  logRef.current.scrollTop  = logRef.current.scrollHeight
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight
  }, [logs, chatDisplay])

  // ── Fetch all data ──────────────────────────────────────────────────────────
  const fetchAll = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const [summary, pos, ords, hist] = await Promise.all([
        t212('/equity/account/summary'),
        t212('/equity/positions'),
        t212('/equity/orders'),
        t212('/equity/history/orders?limit=30'),
      ])
      setAccount(summary)
      setPositions(Array.isArray(pos)         ? pos          : [])
      setOrders(Array.isArray(ords)           ? ords         : [])
      setHistory(Array.isArray(hist?.items)   ? hist.items   : [])
      setConnected(true)
      addLog(`Synced — ${(Array.isArray(pos) ? pos : []).length} positions, ${(Array.isArray(ords) ? ords : []).length} orders`, 'g')
    } catch (e) {
      setError(e.message)
      addLog('Sync failed: ' + e.message, 'r')
      setConnected(false)
    } finally { setLoading(false) }
  }, [addLog])

  // ── Cancel order ────────────────────────────────────────────────────────────
  const cancelOrder = async (id) => {
    try {
      await t212(`/equity/orders/${id}`, 'DELETE')
      addLog(`Order ${id} cancelled`, 'a')
      fetchAll()
    } catch (e) { addLog('Cancel failed: ' + e.message, 'r') }
  }

  // ── AI Agent ────────────────────────────────────────────────────────────────
  const runAgent = async () => {
    if (!instruction.trim()) return
    const userMsg = instruction.trim()
    setInstruction('')
    setChatDisplay(d => [...d, { role: 'user', content: userMsg }])
    setAgentLoading(true)

    try {
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction: userMsg, history: chatHistory, dryRun }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Agent error')

      // Show tool calls in chat
      if (data.toolResults?.length) {
        data.toolResults.forEach(tr => {
          setChatDisplay(d => [...d, {
            role: 'tool',
            content: `⟳ ${tr.tool}(${JSON.stringify(tr.input ?? {}).slice(0, 80)})`,
          }])
        })
        addLog(`Agent used ${data.toolResults.length} tool(s), ${data.iterations} iteration(s)`, 'g')
      }

      setChatDisplay(d => [...d, { role: 'agent', content: data.reply }])
      setChatHistory(data.updatedHistory ?? [])
      if (!dryRun) fetchAll()
    } catch (e) {
      setChatDisplay(d => [...d, { role: 'err', content: '✗ ' + e.message }])
      addLog('Agent error: ' + e.message, 'r')
    } finally { setAgentLoading(false) }
  }

  // ── Derived values ──────────────────────────────────────────────────────────
  const totalValue  = account?.totalValue                        ?? null
  const available   = account?.cash?.availableToTrade            ?? null
  const invested    = account?.investments?.currentValue         ?? null
  const unrealised  = account?.investments?.unrealizedProfitLoss ?? null

  const filteredTx = txTab === 'current' ? orders
    : txTab === 'past'    ? history
    : [...orders, ...history]

  const navGroups = NAV.reduce((acc, n) => {
    acc[n.group] = acc[n.group] ?? []
    acc[n.group].push(n)
    return acc
  }, {})

  const toggleStrategy = id => {
    const s = strategies.find(x => x.id === id)
    setStrategies(ss => ss.map(x => x.id === id ? { ...x, on: !x.on } : x))
    addLog(`Strategy "${s?.name}" ${s?.on ? 'disabled' : 'enabled'}`, s?.on ? 'a' : 'g')
  }

  return (
    <>
      <style>{CSS}</style>
      <div className="hub">

        {/* ── SIDEBAR ── */}
        <div className="sb">
          <div className="sb-logo">
            <div className="sb-badge">
              <div className="sb-dot" />
              <span className="sb-name">PDT-1</span>
            </div>
            <div className="sb-sub">DAY TRADER HUB</div>
          </div>
          <div className="sb-nav">
            {Object.entries(navGroups).map(([grp, items]) => (
              <div key={grp}>
                <div className="sb-grp-lbl">{grp}</div>
                {items.map(n => (
                  <div key={n.id} className={`sb-item ${page === n.id ? 'on' : ''}`} onClick={() => setPage(n.id)}>
                    <span style={{ width: 14, textAlign: 'center' }}>{n.icon}</span>
                    {n.label}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="agent-pill">
            <div className="ap-lbl">AGENT CONTROL</div>
            <div className="ap-row">
              <span className="ap-name">PDT-1</span>
              <button
                className={`toggle ${agentOn ? 'on' : 'off'}`}
                onClick={() => { setAgentOn(a => !a); addLog(`Agent ${agentOn ? 'stopped' : 'started'}`, agentOn ? 'a' : 'g') }}
              >
                <div className="t-knob" />
              </button>
            </div>
            <div className="ap-status">
              <div className={`pulse ${agentOn ? '' : 'off'}`} />
              <span className={`ap-st ${agentOn ? '' : 'off'}`}>
                {agentOn ? 'LIVE TRADING' : 'STOPPED'}
              </span>
            </div>
          </div>
        </div>

        {/* ── MAIN ── */}
        <div className="main">
          <div className="topbar">
            <div className="tb-left">
              <span className="tb-title">{NAV.find(n => n.id === page)?.label?.toUpperCase()}</span>
              <span className="env-badge demo">◯ PAPER MODE</span>
              {connected && <span className="conn-ok">✓ T212 CONNECTED</span>}
            </div>
            <div className="tb-right">
              <button className="btn" onClick={fetchAll} disabled={loading}>{loading ? '...' : '⟳'} SYNC T212</button>
              <button className={`btn ${agentOn ? 'danger' : 'primary'}`}
                onClick={() => { setAgentOn(a => !a); addLog(`Agent ${agentOn ? 'stopped' : 'started'}`, agentOn ? 'a' : 'g') }}>
                {agentOn ? '■ STOP AGENT' : '▶ START AGENT'}
              </button>
            </div>
          </div>

          {error && <div className="content"><div className="err-bar">⚠ {error}</div></div>}

          {/* ════════════ DASHBOARD ════════════ */}
          {page === 'dashboard' && (
            <div className="content">

              {/* Metrics */}
              <div className="metrics">
                <div className="metric">
                  <div className="m-lbl">PORTFOLIO VALUE</div>
                  <div className="m-val">{connected && totalValue !== null ? fmt(totalValue) : '—'}</div>
                  <div className="m-sub">total account value</div>
                </div>
                <div className="metric">
                  <div className="m-lbl">UNREALISED P&L</div>
                  <div className={`m-val ${unrealised !== null ? (unrealised >= 0 ? 'g' : 'r') : ''}`}>
                    {connected && unrealised !== null ? fmtPnl(unrealised).str : '—'}
                  </div>
                  <div className="m-sub">open positions</div>
                </div>
                <div className="metric">
                  <div className="m-lbl">OPEN POSITIONS</div>
                  <div className="m-val">{connected ? positions.length : '—'}</div>
                  <div className="m-sub">{connected ? `${orders.length} pending orders` : 'not connected'}</div>
                </div>
                <div className="metric">
                  <div className="m-lbl">AVAILABLE CASH</div>
                  <div className="m-val g">{connected && available !== null ? fmt(available) : '—'}</div>
                  <div className="m-sub g">{connected && invested !== null ? fmt(invested) + ' invested' : 'connect T212'}</div>
                </div>
              </div>

              {/* Transactions + right col */}
              <div className="g2">
                <div className="panel">
                  <div className="ph">
                    <span className="ph-title"><div className="ph-dot" />TRANSACTIONS</span>
                    <div className="tabs">
                      {['all', 'current', 'past'].map(t => (
                        <div key={t} className={`tab ${txTab === t ? 'on' : ''}`} onClick={() => setTxTab(t)}>{t.toUpperCase()}</div>
                      ))}
                    </div>
                  </div>
                  <div className="tbl-wrap">
                    {loading
                      ? <div className="spin-wrap"><div className="spin" />Loading...</div>
                      : filteredTx.length === 0
                        ? <div className="empty">{connected ? 'No transactions' : 'Connect T212 — run SYNC T212 above'}</div>
                        : (
                          <table>
                            <thead>
                              <tr><th>TICKER</th><th>SIDE</th><th>QTY</th><th>PRICE</th><th>P&L</th><th>STATUS</th><th>TIME</th><th></th></tr>
                            </thead>
                            <tbody>
                              {filteredTx.slice(0, 10).map((tx, i) => {
                                const qty   = tx.quantity ?? tx.filledQuantity ?? 0
                                const price = tx.limitPrice ?? tx.fillPrice ?? tx.stopPrice ?? null
                                const side  = qty < 0 ? 'sell' : 'buy'
                                const pnl   = tx.filledValue != null ? fmtPnl(tx.filledValue - (tx.filledQuantity ?? 0) * (tx.fillPrice ?? 0)) : null
                                const time  = tx.dateCreated ? new Date(tx.dateCreated).toTimeString().slice(0, 5) : '—'
                                const isOpen = !tx.dateExecuted && !tx.dateModified
                                return (
                                  <tr key={i}>
                                    <td><span className="tk">{(tx.ticker ?? '').replace('_US_EQ', '')}</span></td>
                                    <td><span className={`tag tag-${side}`}>{side.toUpperCase()}</span></td>
                                    <td>{Math.abs(qty)}</td>
                                    <td>{price ? fmt(price) : 'MKT'}</td>
                                    <td><span className={pnl?.cls ?? 'neu'}>{pnl?.str ?? '—'}</span></td>
                                    <td><span className={`tag ${isOpen ? 'tag-open' : 'tag-done'}`}>{isOpen ? 'OPEN' : 'FILLED'}</span></td>
                                    <td style={{ color: 'var(--txt3)' }}>{time}</td>
                                    <td>{isOpen && <button className="btn danger" style={{ fontSize: 9, padding: '2px 5px' }} onClick={() => cancelOrder(tx.id)}>✕</button>}</td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        )
                    }
                  </div>
                </div>

                <div className="col">
                  {/* Strategies */}
                  <div className="panel">
                    <div className="ph">
                      <span className="ph-title"><div className="ph-dot" />STRATEGIES</span>
                      <button className="btn" style={{ fontSize: 9, padding: '3px 7px' }}>+ ADD</button>
                    </div>
                    {strategies.map(s => (
                      <div className="strat-row" key={s.id}>
                        <div>
                          <div className="strat-name">{s.name}</div>
                          <div className="strat-meta">{s.meta}</div>
                        </div>
                        <div className="strat-r">
                          <span style={{ fontSize: 10, color: s.pos === true ? 'var(--g)' : s.pos === false ? 'var(--r)' : 'var(--txt3)' }}>{s.pct}</span>
                          <button className={`sm-toggle ${s.on ? 'on' : 'off'}`} onClick={() => toggleStrategy(s.id)}>
                            <div className="sm-knob" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Risk */}
                  <div className="panel">
                    <div className="ph"><span className="ph-title"><div className="ph-dot a" />RISK CONTROLS</span></div>
                    {RISK_CONFIG.map((r, i) => (
                      <div className="risk-row" key={i}>
                        <div className="rk">{r.key}</div>
                        <div>
                          <div className={r.warn ? 'rw' : 'rv'}>{r.val}{r.warn ? ` (${r.usedLabel})` : ''}</div>
                          {r.warn && <div className="rbar"><div className="rfill" style={{ width: r.used + '%' }} /></div>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Positions + Chart */}
              <div className="g2b">
                <div className="panel">
                  <div className="ph">
                    <span className="ph-title"><div className="ph-dot" />OPEN POSITIONS</span>
                    <span style={{ fontSize: 10, color: 'var(--txt3)', fontFamily: 'var(--mono)' }}>{positions.length} ACTIVE</span>
                  </div>
                  {loading
                    ? <div className="spin-wrap"><div className="spin" />Loading...</div>
                    : positions.length === 0
                      ? <div className="empty">{connected ? 'No open positions' : 'Connect T212 to view positions'}</div>
                      : positions.slice(0, 6).map((p, i) => {
                          const pnl   = p.ppl ?? p.unrealizedProfitLoss ?? 0
                          const maxPnl = Math.max(...positions.map(x => Math.abs(x.ppl ?? 0)), 1)
                          const barW  = Math.min(100, (Math.abs(pnl) / maxPnl) * 100)
                          return (
                            <div className="pos-row" key={i}>
                              <div>
                                <div className="pos-tk">{(p.ticker ?? '').replace('_US_EQ', '')}</div>
                                <div className="pos-det">{p.quantity} shares · avg {fmt(p.averagePrice)}</div>
                              </div>
                              <div className="mini-bar">
                                <div className="mini-fill" style={{ width: barW + '%', background: pnl >= 0 ? 'var(--g)' : 'var(--r)' }} />
                              </div>
                              <div className={`pos-pnl ${pnl >= 0 ? 'pos' : 'neg'}`}>{fmtPnl(pnl).str}</div>
                            </div>
                          )
                        })
                  }
                </div>
                <div className="panel">
                  <div className="ph"><span className="ph-title"><div className="ph-dot" />WEEKLY P&L</span></div>
                  <div className="chart-bars">
                    {[{d:'MON',h:60,pos:true},{d:'TUE',h:95,pos:true},{d:'WED',h:40,pos:false},{d:'THU',h:110,pos:true},{d:'FRI',h:80,pos:true}].map(b => (
                      <div className="bar-col" key={b.d}>
                        <div className="bar-body" style={{ height: b.h * 0.77 + 'px', background: b.pos ? 'var(--g2)' : 'var(--r)', opacity: .85 }} />
                        <span className="bar-lbl">{b.d}</span>
                      </div>
                    ))}
                  </div>
                  <div className="chart-sub">+£1,240 THIS WEEK</div>
                </div>
              </div>

              {/* Agent log */}
              <div className="panel">
                <div className="ph">
                  <span className="ph-title"><div className="ph-dot b" />AGENT LOG</span>
                  <button className="btn" style={{ fontSize: 9 }} onClick={() => setLogs([])}>CLEAR</button>
                </div>
                <div className="log-body" ref={logRef}>
                  {logs.map((l, i) => (
                    <div className="log-line" key={i}>
                      <span className="log-t">{l.time}</span>
                      <span className={`log-m ${l.cls}`}>{l.msg}</span>
                    </div>
                  ))}
                </div>
              </div>

            </div>
          )}

          {/* ════════════ AI AGENT ════════════ */}
          {page === 'agent' && (
            <div className="content">
              <div className="panel">
                <div className="ph">
                  <span className="ph-title"><div className="ph-dot" />AI AGENT — PDT-1</span>
                  <span style={{ fontSize: 10, color: dryRun ? 'var(--a)' : 'var(--g)', fontFamily: 'var(--mono)' }}>
                    {dryRun ? '⚠ DRY RUN' : '⬤ LIVE EXECUTION'}
                  </span>
                </div>
                <div className="agent-chat" ref={chatRef}>
                  {chatDisplay.length === 0 && (
                    <div className="empty" style={{ marginTop: 60 }}>
                      Give the agent an instruction below.<br />
                      Example: "Review my positions and suggest stop-losses"
                    </div>
                  )}
                  {chatDisplay.map((m, i) => (
                    <div key={i} className={`chat-msg ${m.role}`}>{m.content}</div>
                  ))}
                  {agentLoading && (
                    <div className="chat-msg agent">
                      <div className="spin-wrap" style={{ padding: 0 }}><div className="spin" />Agent thinking...</div>
                    </div>
                  )}
                </div>
                <div className="dryrun-row">
                  <button className={`sm-toggle ${dryRun ? 'off' : 'on'}`} onClick={() => setDryRun(d => !d)}>
                    <div className="sm-knob" />
                  </button>
                  <span>{dryRun ? 'Dry run (no real orders placed)' : '⚠ Live mode — agent CAN place real orders'}</span>
                  <button className="btn danger" style={{ marginLeft: 'auto' }} onClick={() => { setChatDisplay([]); setChatHistory([]) }}>CLEAR CHAT</button>
                </div>
                <div className="chat-input-row">
                  <input
                    className="chat-input"
                    placeholder="e.g. Check my positions and apply 2% trailing stop-losses..."
                    value={instruction}
                    onChange={e => setInstruction(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && !agentLoading && runAgent()}
                  />
                  <button className="btn primary" onClick={runAgent} disabled={agentLoading || !instruction.trim()}>
                    {agentLoading ? '...' : '▶ RUN'}
                  </button>
                </div>
              </div>

              <div className="setup" style={{ fontSize: 11, lineHeight: 1.8 }}>
                <div className="setup-title">// AGENT SETUP REQUIRED</div>
                <div className="setup-desc">
                  The AI agent uses the Anthropic API. Set <code style={{ color: 'var(--g)' }}>ANTHROPIC_API_KEY</code> in your Vercel environment variables to enable it.
                  Also ensure <code style={{ color: 'var(--g)' }}>T212_API_KEY</code> and <code style={{ color: 'var(--g)' }}>T212_API_SECRET</code> are set.
                  <br /><br />
                  Always test with <strong style={{ color: 'var(--a)' }}>Dry Run ON</strong> before enabling live execution.
                </div>
              </div>
            </div>
          )}

          {/* ════════════ TRANSACTIONS ════════════ */}
          {page === 'transactions' && (
            <div className="content">
              <div className="panel">
                <div className="ph">
                  <span className="ph-title"><div className="ph-dot" />ALL TRANSACTIONS</span>
                  <div className="tabs">
                    {['all', 'current', 'past'].map(t => (
                      <div key={t} className={`tab ${txTab === t ? 'on' : ''}`} onClick={() => setTxTab(t)}>{t.toUpperCase()}</div>
                    ))}
                  </div>
                </div>
                <div className="tbl-wrap">
                  {loading
                    ? <div className="spin-wrap"><div className="spin" />Loading...</div>
                    : filteredTx.length === 0
                      ? <div className="empty">{connected ? 'No transactions' : 'Run SYNC T212 to load data'}</div>
                      : (
                        <table>
                          <thead>
                            <tr><th>TICKER</th><th>SIDE</th><th>QTY</th><th>PRICE</th><th>FILLED</th><th>STATUS</th><th>DATE / TIME</th><th></th></tr>
                          </thead>
                          <tbody>
                            {filteredTx.map((tx, i) => {
                              const qty   = tx.quantity ?? tx.filledQuantity ?? 0
                              const price = tx.limitPrice ?? tx.fillPrice ?? tx.stopPrice ?? null
                              const side  = qty < 0 ? 'sell' : 'buy'
                              const time  = tx.dateCreated ? new Date(tx.dateCreated).toLocaleString('en-GB') : '—'
                              const isOpen = !tx.dateExecuted && !tx.dateModified
                              return (
                                <tr key={i}>
                                  <td><span className="tk">{(tx.ticker ?? '').replace('_US_EQ', '')}</span></td>
                                  <td><span className={`tag tag-${side}`}>{side.toUpperCase()}</span></td>
                                  <td>{Math.abs(qty)}</td>
                                  <td>{price ? fmt(price) : 'MKT'}</td>
                                  <td>{tx.filledQuantity ? Math.abs(tx.filledQuantity) : '—'}</td>
                                  <td><span className={`tag ${isOpen ? 'tag-open' : 'tag-done'}`}>{isOpen ? 'OPEN' : 'FILLED'}</span></td>
                                  <td style={{ color: 'var(--txt3)', fontSize: 10 }}>{time}</td>
                                  <td>{isOpen && <button className="btn danger" style={{ fontSize: 9, padding: '2px 5px' }} onClick={() => cancelOrder(tx.id)}>✕ CANCEL</button>}</td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      )
                  }
                </div>
              </div>
            </div>
          )}

          {/* ════════════ STRATEGIES ════════════ */}
          {page === 'strategies' && (
            <div className="content">
              <div className="panel">
                <div className="ph">
                  <span className="ph-title"><div className="ph-dot" />STRATEGY MANAGER</span>
                  <button className="btn primary">+ ADD STRATEGY</button>
                </div>
                {strategies.map(s => (
                  <div className="strat-row" key={s.id}>
                    <div>
                      <div className="strat-name">{s.name}</div>
                      <div className="strat-meta">{s.meta}</div>
                    </div>
                    <div className="strat-r">
                      <span style={{ fontSize: 10, color: s.pos === true ? 'var(--g)' : 'var(--txt3)' }}>{s.pct}</span>
                      <button className={`toggle ${s.on ? 'on' : 'off'}`} onClick={() => toggleStrategy(s.id)}>
                        <div className="t-knob" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ════════════ RISK ════════════ */}
          {page === 'risk' && (
            <div className="content">
              <div className="panel">
                <div className="ph"><span className="ph-title"><div className="ph-dot a" />RISK CONTROLS</span></div>
                {RISK_CONFIG.map((r, i) => (
                  <div className="risk-row" key={i}>
                    <div className="rk">{r.key}</div>
                    <div>
                      <div className={r.warn ? 'rw' : 'rv'}>{r.val}{r.warn ? ` (${r.usedLabel})` : ''}</div>
                      {r.warn && <div className="rbar"><div className="rfill" style={{ width: r.used + '%' }} /></div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ════════════ PERFORMANCE / REPORTS ════════════ */}
          {(page === 'performance' || page === 'reports') && (
            <div className="content">
              <div className="setup">
                <div className="setup-title">// {page.toUpperCase()}</div>
                <div className="setup-desc">This section will be populated once your agent has trading history. Connect T212 and run the agent to start generating data.</div>
                <div className="btn-row">
                  <button className="btn primary" onClick={() => setPage('agent')}>▶ GO TO AI AGENT</button>
                  <button className="btn" onClick={() => setPage('dashboard')}>← DASHBOARD</button>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </>
  )
}
