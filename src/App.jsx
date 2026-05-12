import { useState, useEffect, useCallback, useRef } from 'react'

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

function fmt(n, sym = '£') {
  if (n == null || isNaN(n)) return '—'
  return sym + Math.abs(n).toFixed(2)
}
function fmtPnl(n) {
  if (n == null || isNaN(n)) return { str: '—', cls: 'neu' }
  return { str: (n >= 0 ? '+' : '-') + '£' + Math.abs(n).toFixed(2), cls: n >= 0 ? 'pos' : 'neg' }
}

const WATCHLIST = ['AAPL_US_EQ','NVDA_US_EQ','MSFT_US_EQ','META_US_EQ','GOOGL_US_EQ','AMZN_US_EQ','TSLA_US_EQ','AMD_US_EQ','NFLX_US_EQ','CRM_US_EQ']

const STRATEGIES_DEFAULT = [
  { id:1, name:'Momentum',       meta:'SMA5 > SMA20 > SMA50 · MACD positive',  on:true  },
  { id:2, name:'Mean Reversion', meta:'RSI < 35 · buy oversold dips',           on:true  },
  { id:3, name:'Technicals',     meta:'RSI/MACD/SMA crossovers',                on:true  },
  { id:4, name:'News Sentiment', meta:'NLP headline scoring · NewsAPI',         on:true  },
  { id:5, name:'Stop-Loss Guard',meta:'6-8% trailing · auto-placed after buy',  on:true  },
]

const NAV = [
  { id:'dashboard',    label:'Dashboard',    icon:'⊞', group:'Overview' },
  { id:'agent',        label:'AI Agent',     icon:'⬡', group:'Agent'    },
  { id:'strategies',   label:'Strategies',   icon:'∿', group:'Agent'    },
  { id:'risk',         label:'Risk Controls',icon:'⊿', group:'Agent'    },
  { id:'alerts',       label:'Alerts',       icon:'◎', group:'Agent'    },
  { id:'transactions', label:'Transactions', icon:'↕', group:'History'  },
  { id:'performance',  label:'Performance',  icon:'◈', group:'History'  },
]

const RISK_CONFIG = [
  { key:'STRONG_BUY size',   val:'8% of portfolio (max £2,000)' },
  { key:'BUY size',          val:'5% of portfolio (max £2,000)' },
  { key:'Max positions',     val:'5 concurrent'                 },
  { key:'Stop-loss',         val:'6–8% below entry'             },
  { key:'Daily loss limit',  val:'-15% → halt all trading',   warn:true },
  { key:'Cash reserve',      val:'Min 20% always available'     },
  { key:'Trading hours',     val:'Mon–Fri 14:30–21:00 UTC'      },
]

// ─── CSS ──────────────────────────────────────────────────────────────────────
const CSS = `
  :root {
    --bg:#080808;--bg1:#0f0f0f;--bg2:#141414;--bg3:#1a1a1a;--bg4:#222;
    --bdr:rgba(255,255,255,.07);--bdr2:rgba(255,255,255,.13);
    --txt:#f0f0f0;--txt2:#888;--txt3:#555;
    --g:#00e676;--g2:#00b359;--gd:rgba(0,230,118,.08);--gd2:rgba(0,230,118,.15);
    --r:#ff4444;--rd:rgba(255,68,68,.08);
    --a:#ffab00;--ad:rgba(255,171,0,.08);
    --bl:#448aff;--bld:rgba(68,138,255,.08);
    --mono:'Space Mono',monospace;--sans:'DM Sans',sans-serif;
  }
  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
  html,body,#root{height:100%;overflow:hidden}
  body{background:var(--bg);color:var(--txt);font-family:var(--sans);-webkit-font-smoothing:antialiased}
  .hub{display:flex;height:100vh}

  /* sidebar */
  .sb{width:196px;min-width:196px;background:var(--bg1);border-right:1px solid var(--bdr);display:flex;flex-direction:column}
  .sb-logo{padding:18px 16px 14px;border-bottom:1px solid var(--bdr)}
  .sb-badge{display:inline-flex;align-items:center;gap:8px;background:var(--gd2);border:1px solid var(--g2);border-radius:4px;padding:6px 10px;margin-bottom:6px}
  .sb-dot{width:6px;height:6px;border-radius:50%;background:var(--g);box-shadow:0 0 6px var(--g)}
  .sb-name{font-family:var(--mono);font-size:11px;font-weight:700;color:var(--g);letter-spacing:.1em}
  .sb-sub{font-family:var(--mono);font-size:9px;color:var(--txt3);letter-spacing:.05em}
  .sb-nav{flex:1;padding:10px 0;overflow-y:auto}
  .sb-grp{font-family:var(--mono);font-size:9px;color:var(--txt3);letter-spacing:.12em;padding:8px 16px 3px;text-transform:uppercase}
  .sb-item{display:flex;align-items:center;gap:8px;padding:7px 16px;font-family:var(--mono);font-size:11px;color:var(--txt2);cursor:pointer;border-left:2px solid transparent;transition:all .15s}
  .sb-item:hover{color:var(--txt);background:var(--bg3)}
  .sb-item.on{color:var(--g);border-left-color:var(--g);background:var(--gd)}
  .ap{margin:0 10px 12px;background:var(--bg2);border:1px solid var(--bdr);border-radius:6px;padding:10px 12px;font-family:var(--mono)}
  .ap-lbl{font-size:9px;color:var(--txt3);letter-spacing:.1em;margin-bottom:8px}
  .ap-row{display:flex;align-items:center;justify-content:space-between}
  .ap-name{font-size:12px;color:var(--txt)}
  .toggle{width:36px;height:20px;border-radius:10px;border:none;cursor:pointer;position:relative;transition:background .2s}
  .toggle.on{background:var(--g2)} .toggle.off{background:var(--bg4);border:1px solid var(--bdr2)}
  .t-k{width:14px;height:14px;background:#fff;border-radius:50%;position:absolute;top:3px;transition:left .2s}
  .toggle.on .t-k{left:19px} .toggle.off .t-k{left:3px}
  .ap-st{display:flex;align-items:center;gap:5px;margin-top:6px}
  .pulse{width:6px;height:6px;border-radius:50%;background:var(--g);box-shadow:0 0 6px var(--g);animation:pulse 2s infinite}
  .pulse.off{background:var(--txt3);box-shadow:none;animation:none}
  @keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
  .ap-stlbl{font-size:10px;color:var(--g)} .ap-stlbl.off{color:var(--txt3)}

  /* topbar */
  .main{flex:1;overflow-y:auto;display:flex;flex-direction:column}
  .topbar{background:var(--bg1);border-bottom:1px solid var(--bdr);padding:11px 20px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:10;font-family:var(--mono)}
  .tb-l{display:flex;align-items:center;gap:12px}
  .tb-title{font-size:11px;color:var(--txt);letter-spacing:.1em}
  .env-live{font-size:10px;padding:3px 8px;border-radius:3px;background:var(--gd2);color:var(--g);border:1px solid var(--g2)}
  .env-demo{font-size:10px;padding:3px 8px;border-radius:3px;background:var(--ad);color:var(--a);border:1px solid rgba(255,171,0,.3)}
  .conn-ok{font-size:10px;color:var(--g2)}
  .tb-r{display:flex;align-items:center;gap:8px}
  .btn{font-size:10px;padding:5px 10px;border-radius:4px;border:1px solid var(--bdr2);background:transparent;color:var(--txt2);cursor:pointer;font-family:var(--mono);display:flex;align-items:center;gap:4px;transition:all .15s}
  .btn:hover{color:var(--txt);background:var(--bg3)}
  .btn:disabled{opacity:.4;cursor:not-allowed}
  .btn.danger{border-color:rgba(255,68,68,.35);color:var(--r)}
  .btn.danger:hover{background:var(--rd)}
  .btn.primary{border-color:var(--g2);color:var(--g)}
  .btn.primary:hover{background:var(--gd2)}
  .btn.amber{border-color:rgba(255,171,0,.35);color:var(--a)}

  /* content */
  .content{padding:16px 20px;display:flex;flex-direction:column;gap:14px}
  .err-bar{padding:8px 12px;background:var(--rd);border:1px solid rgba(255,68,68,.2);border-radius:4px;font-size:10px;color:var(--r);font-family:var(--mono)}

  /* metrics */
  .metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
  .metric{background:var(--bg2);border:1px solid var(--bdr);border-radius:6px;padding:14px;font-family:var(--mono)}
  .m-lbl{font-size:9px;color:var(--txt3);letter-spacing:.1em;margin-bottom:8px}
  .m-val{font-size:20px;font-weight:700;color:var(--txt)}
  .m-val.g{color:var(--g)} .m-val.r{color:var(--r)}
  .m-sub{font-size:9px;color:var(--txt3);margin-top:4px}
  .m-sub.g{color:var(--g2)}

  /* panels */
  .panel{background:var(--bg2);border:1px solid var(--bdr);border-radius:6px;overflow:hidden}
  .ph{padding:10px 14px;border-bottom:1px solid var(--bdr);display:flex;align-items:center;justify-content:space-between;font-family:var(--mono)}
  .ph-t{font-size:10px;color:var(--txt2);letter-spacing:.08em;display:flex;align-items:center;gap:7px}
  .ph-dot{width:5px;height:5px;border-radius:50%;background:var(--g)}
  .ph-dot.a{background:var(--a)} .ph-dot.b{background:var(--bl)} .ph-dot.r{background:var(--r)}
  .tabs{display:flex;gap:2px}
  .tab{font-size:9px;padding:3px 8px;border-radius:3px;color:var(--txt3);cursor:pointer;font-family:var(--mono);letter-spacing:.05em;transition:all .15s}
  .tab:hover{color:var(--txt2)} .tab.on{background:var(--bg4);color:var(--txt)}

  /* table */
  .tbl-wrap{overflow-x:auto}
  table{width:100%;border-collapse:collapse;font-family:var(--mono)}
  th{text-align:left;padding:7px 12px;color:var(--txt3);font-size:9px;font-weight:400;letter-spacing:.1em;border-bottom:1px solid var(--bdr)}
  td{padding:8px 12px;border-bottom:1px solid var(--bdr);color:var(--txt2);font-size:11px}
  tr:last-child td{border-bottom:none}
  tr:hover td{background:var(--bg3)}
  .tk{color:var(--txt);font-weight:700}
  .tag{font-size:9px;padding:2px 6px;border-radius:3px;letter-spacing:.04em;display:inline-block}
  .tag-buy{background:var(--gd2);color:var(--g)}
  .tag-sell{background:var(--rd);color:var(--r)}
  .tag-stop{background:var(--ad);color:var(--a)}
  .tag-open{background:var(--bld);color:var(--bl)}
  .tag-done{background:var(--bg4);color:var(--txt3);border:1px solid var(--bdr2)}
  .pos{color:var(--g)} .neg{color:var(--r)} .neu{color:var(--txt3)}

  /* grid */
  .g2{display:grid;grid-template-columns:1fr 280px;gap:14px}
  .g2b{display:grid;grid-template-columns:1fr 280px;gap:14px}
  .col{display:flex;flex-direction:column;gap:14px}

  /* strategies */
  .strat-row{display:flex;align-items:center;justify-content:space-between;padding:9px 14px;border-bottom:1px solid var(--bdr);font-family:var(--mono)}
  .strat-row:last-child{border-bottom:none}
  .s-name{font-size:11px;color:var(--txt);margin-bottom:2px}
  .s-meta{font-size:9px;color:var(--txt3)}
  .s-r{display:flex;align-items:center;gap:8px}
  .sm-t{width:30px;height:17px;border-radius:9px;border:none;cursor:pointer;position:relative;transition:background .2s}
  .sm-t.on{background:var(--g2)} .sm-t.off{background:var(--bg4);border:1px solid var(--bdr2)}
  .sm-k{width:11px;height:11px;background:#fff;border-radius:50%;position:absolute;top:3px;transition:left .2s}
  .sm-t.on .sm-k{left:16px} .sm-t.off .sm-k{left:3px}

  /* agent chat */
  .agent-chat{display:flex;flex-direction:column;gap:0;height:360px;overflow-y:auto;padding:12px 14px}
  .chat-msg{padding:8px 10px;border-radius:6px;font-size:12px;line-height:1.65;margin-bottom:8px;max-width:92%}
  .chat-msg.user{background:var(--gd2);color:var(--g);align-self:flex-end;border:1px solid var(--g2);font-family:var(--mono);font-size:11px}
  .chat-msg.agent{background:var(--bg3);color:var(--txt2);align-self:flex-start;border:1px solid var(--bdr2);white-space:pre-wrap;font-family:var(--sans)}
  .chat-msg.tool{background:var(--bld);color:var(--bl);align-self:flex-start;font-family:var(--mono);font-size:10px;border:1px solid rgba(68,138,255,.2)}
  .chat-msg.trade{background:var(--gd2);color:var(--g);align-self:flex-start;font-family:var(--mono);font-size:10px;border:1px solid var(--g2)}
  .chat-msg.err{background:var(--rd);color:var(--r);align-self:flex-start;font-family:var(--mono);font-size:10px}
  .chat-input-row{display:flex;gap:8px;padding:10px 14px;border-top:1px solid var(--bdr)}
  .chat-input{flex:1;background:var(--bg3);border:1px solid var(--bdr2);border-radius:4px;padding:7px 10px;font-size:12px;color:var(--txt);font-family:var(--sans);outline:none}
  .chat-input:focus{border-color:var(--g2)}
  .dryrun-row{display:flex;align-items:center;gap:8px;padding:8px 14px;border-top:1px solid var(--bdr);font-family:var(--mono);font-size:10px;color:var(--txt3)}

  /* agent status banner */
  .agent-banner{display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid var(--bdr);font-family:var(--mono);font-size:10px;flex-wrap:wrap;gap:8px}
  .ab-item{display:flex;align-items:center;gap:5px;color:var(--txt3)}
  .ab-val{color:var(--txt2)}
  .ab-val.g{color:var(--g)} .ab-val.a{color:var(--a)} .ab-val.r{color:var(--r)}

  /* watchlist table */
  .wl-signal{font-size:9px;padding:2px 6px;border-radius:3px;font-family:var(--mono)}
  .wl-STRONG_BUY{background:var(--gd2);color:var(--g);border:1px solid var(--g2)}
  .wl-BUY{background:var(--gd);color:var(--g2)}
  .wl-HOLD{background:var(--bg4);color:var(--txt3);border:1px solid var(--bdr2)}
  .wl-SELL{background:var(--rd);color:var(--r)}
  .wl-STRONG_SELL{background:var(--r);color:#fff}

  /* positions */
  .pos-row{display:flex;align-items:center;justify-content:space-between;padding:9px 14px;border-bottom:1px solid var(--bdr);font-family:var(--mono)}
  .pos-row:last-child{border-bottom:none}
  .pos-tk{font-size:12px;font-weight:700;color:var(--txt)}
  .pos-det{font-size:9px;color:var(--txt3);margin-top:2px}
  .mini-bar{width:50px;height:3px;background:var(--bg4);border-radius:2px;overflow:hidden}
  .mini-fill{height:3px;border-radius:2px}
  .pos-pnl{font-size:12px;font-weight:700;text-align:right;min-width:60px}

  /* chart */
  .chart-bars{display:flex;align-items:flex-end;gap:6px;height:90px;padding:12px 14px 0}
  .bar-col{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px}
  .bar-body{width:100%;border-radius:2px 2px 0 0}
  .bar-lbl{font-size:8px;color:var(--txt3);font-family:var(--mono)}
  .chart-sub{font-family:var(--mono);font-size:10px;color:var(--g2);text-align:right;padding:6px 14px 10px;border-top:1px solid var(--bdr);margin-top:4px}

  /* log */
  .log-body{max-height:100px;overflow-y:auto;padding:8px 12px}
  .log-line{font-size:10px;padding:2px 0;display:flex;gap:10px;font-family:var(--mono)}
  .log-t{color:var(--txt3);min-width:48px}
  .log-m{color:var(--txt2)}
  .log-m.g{color:var(--g2)} .log-m.r{color:var(--r)} .log-m.a{color:var(--a)} .log-m.b{color:var(--bl)}

  /* alert config */
  .alert-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  .inp{width:100%;background:var(--bg3);border:1px solid var(--bdr2);border-radius:4px;padding:7px 10px;font-size:11px;color:var(--txt);font-family:var(--mono);outline:none;margin-top:4px}
  .inp:focus{border-color:var(--g2)}
  .inp-label{font-size:10px;color:var(--txt3);font-family:var(--mono)}

  /* misc */
  .empty{padding:24px;text-align:center;font-family:var(--mono);font-size:10px;color:var(--txt3)}
  .spin-wrap{display:flex;align-items:center;gap:8px;padding:14px;font-family:var(--mono);font-size:10px;color:var(--txt3)}
  .spin{width:12px;height:12px;border:1px solid var(--bdr2);border-top-color:var(--g);border-radius:50%;animation:spin .8s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  ::-webkit-scrollbar{width:4px;height:4px}
  ::-webkit-scrollbar-track{background:transparent}
  ::-webkit-scrollbar-thumb{background:var(--bg4);border-radius:2px}
  .section-title{font-family:var(--mono);font-size:10px;color:var(--txt3);letter-spacing:.1em;margin-bottom:10px}
  .info-row{display:flex;justify-content:space-between;align-items:center;padding:8px 14px;border-bottom:1px solid var(--bdr);font-family:var(--mono);font-size:11px}
  .info-row:last-child{border-bottom:none}
  .info-key{color:var(--txt3);font-size:10px}
  .info-val{color:var(--txt)}
  .info-val.warn{color:var(--a)}
`

export default function App() {
  const [page,         setPage]         = useState('dashboard')
  const [agentOn,      setAgentOn]      = useState(false)
  const [loading,      setLoading]      = useState(false)
  const [error,        setError]        = useState('')
  const [connected,    setConnected]    = useState(false)
  const [account,      setAccount]      = useState(null)
  const [positions,    setPositions]    = useState([])
  const [orders,       setOrders]       = useState([])
  const [history,      setHistory]      = useState([])
  const [txTab,        setTxTab]        = useState('all')
  const [strategies,   setStrategies]   = useState(STRATEGIES_DEFAULT)
  const [chatDisplay,  setChatDisplay]  = useState([])
  const [chatHistory,  setChatHistory]  = useState([])
  const [instruction,  setInstruction]  = useState('')
  const [dryRun,       setDryRun]       = useState(true)
  const [agentLoading, setAgentLoading] = useState(false)
  const [lastRun,      setLastRun]      = useState(null)
  const [tradesTotal,  setTradesTotal]  = useState(0)
  const [logs,         setLogs]         = useState([
    { time:'—', msg:'PDT-1 initialised', cls:'g' },
    { time:'—', msg:'Waiting for T212 sync', cls:'a' },
  ])
  const logRef  = useRef(null)
  const chatRef = useRef(null)

  const addLog = useCallback((msg, cls='') => {
    const t = new Date().toTimeString().slice(0,5)
    setLogs(l => [...l.slice(-99), { time:t, msg, cls }])
  }, [])

  useEffect(() => {
    if (logRef.current)  logRef.current.scrollTop  = logRef.current.scrollHeight
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight
  }, [logs, chatDisplay])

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
      setPositions(Array.isArray(pos)       ? pos          : [])
      setOrders(Array.isArray(ords)         ? ords         : [])
      setHistory(Array.isArray(hist?.items) ? hist.items   : [])
      setConnected(true)
      addLog(`Synced — ${(Array.isArray(pos)?pos:[]).length} positions, ${(Array.isArray(ords)?ords:[]).length} orders`, 'g')
    } catch(e) {
      setError(e.message); addLog('Sync failed: '+e.message,'r'); setConnected(false)
    } finally { setLoading(false) }
  }, [addLog])

  const cancelOrder = async id => {
    try {
      await t212(`/equity/orders/${id}`,'DELETE')
      addLog(`Order ${id} cancelled`,'a'); fetchAll()
    } catch(e) { addLog('Cancel failed: '+e.message,'r') }
  }

  const runAgent = async () => {
    const msg = instruction.trim()
    setInstruction('')
    if (msg) setChatDisplay(d => [...d, { role:'user', content:msg }])
    setAgentLoading(true)
    try {
      const res = await fetch('/api/agent', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({
          instruction: msg || 'Run your full trading session: scan the watchlist, review all positions, and execute trades where signals are strong.',
          history: chatHistory,
          dryRun,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Agent error')
      data.agentLog?.forEach(l => {
        if (l.type === 'call') {
          setChatDisplay(d => [...d, { role:'tool', content:`⟳ ${l.tool}(${JSON.stringify(l.input??{}).slice(0,70)})` }])
        }
      })
      data.trades?.forEach(t => {
        const qty = t.input?.quantity ?? 0
        setChatDisplay(d => [...d, {
          role:'trade',
          content:`${qty > 0 ? '▲ BUY' : '▼ SELL'} ${Math.abs(qty)} × ${t.input?.ticker} — ${t.input?.reason ?? t.tool}`,
        }])
      })
      setChatDisplay(d => [...d, { role:'agent', content:data.reply }])
      setChatHistory(data.updatedHistory ?? [])
      setLastRun(new Date().toTimeString().slice(0,5))
      setTradesTotal(t => t + (data.trades?.length ?? 0))
      addLog(`Agent run complete — ${data.trades?.length ?? 0} trades, ${data.iterations} iterations`, 'g')
      if (!dryRun) fetchAll()
    } catch(e) {
      setChatDisplay(d => [...d, { role:'err', content:'✗ '+e.message }])
      addLog('Agent error: '+e.message,'r')
    } finally { setAgentLoading(false) }
  }

  const totalValue = account?.totalValue ?? null
  const available  = account?.cash?.availableToTrade ?? null
  const invested   = account?.investments?.currentValue ?? null
  const unrealised = account?.investments?.unrealizedProfitLoss ?? null

  const filteredTx = txTab === 'current' ? orders
    : txTab === 'past' ? history
    : [...orders, ...history]

  const navGroups = NAV.reduce((acc,n) => {
    acc[n.group] = acc[n.group] ?? []; acc[n.group].push(n); return acc
  }, {})

  return (
    <>
      <style>{CSS}</style>
      <div className="hub">

        {/* SIDEBAR */}
        <div className="sb">
          <div className="sb-logo">
            <div className="sb-badge"><div className="sb-dot"/><span className="sb-name">PDT-1</span></div>
            <div className="sb-sub">DAY TRADER HUB</div>
          </div>
          <div className="sb-nav">
            {Object.entries(navGroups).map(([grp,items]) => (
              <div key={grp}>
                <div className="sb-grp">{grp}</div>
                {items.map(n => (
                  <div key={n.id} className={`sb-item ${page===n.id?'on':''}`} onClick={() => setPage(n.id)}>
                    <span style={{width:14,textAlign:'center'}}>{n.icon}</span>{n.label}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="ap">
            <div className="ap-lbl">AGENT CONTROL</div>
            <div className="ap-row">
              <span className="ap-name">PDT-1</span>
              <button className={`toggle ${agentOn?'on':'off'}`}
                onClick={() => { setAgentOn(a=>!a); addLog(`Agent ${agentOn?'stopped':'started'}`, agentOn?'a':'g') }}>
                <div className="t-k"/>
              </button>
            </div>
            <div className="ap-st">
              <div className={`pulse ${agentOn?'':'off'}`}/>
              <span className={`ap-stlbl ${agentOn?'':'off'}`}>{agentOn ? (dryRun ? 'DRY RUN' : 'LIVE TRADING') : 'STOPPED'}</span>
            </div>
          </div>
        </div>

        {/* MAIN */}
        <div className="main">
          <div className="topbar">
            <div className="tb-l">
              <span className="tb-title">{NAV.find(n=>n.id===page)?.label?.toUpperCase()}</span>
              <span className={dryRun ? 'env-demo' : 'env-live'}>{dryRun ? '◯ DRY RUN' : '⬤ LIVE'}</span>
              {connected && <span className="conn-ok">✓ T212</span>}
              {lastRun && <span style={{fontSize:10,color:'var(--txt3)',fontFamily:'var(--mono)'}}>last run {lastRun}</span>}
            </div>
            <div className="tb-r">
              <button className="btn" onClick={fetchAll} disabled={loading}>{loading?'...':'⟳'} SYNC</button>
              <button className="btn amber" onClick={() => { setPage('agent'); runAgent() }} disabled={agentLoading}>
                {agentLoading ? '...' : '⬡ RUN AGENT'}
              </button>
              <button className={`btn ${agentOn?'danger':'primary'}`}
                onClick={() => { setAgentOn(a=>!a); addLog(`Agent ${agentOn?'stopped':'started'}`,agentOn?'a':'g') }}>
                {agentOn ? '■ STOP' : '▶ START'}
              </button>
            </div>
          </div>

          {error && <div className="content"><div className="err-bar">⚠ {error}</div></div>}

          {/* ══ DASHBOARD ══ */}
          {page === 'dashboard' && (
            <div className="content">
              <div className="metrics">
                <div className="metric">
                  <div className="m-lbl">PORTFOLIO VALUE</div>
                  <div className="m-val">{connected&&totalValue!=null?fmt(totalValue):'—'}</div>
                  <div className="m-sub">total account value</div>
                </div>
                <div className="metric">
                  <div className="m-lbl">UNREALISED P&L</div>
                  <div className={`m-val ${unrealised!=null?(unrealised>=0?'g':'r'):''}`}>
                    {connected&&unrealised!=null?fmtPnl(unrealised).str:'—'}
                  </div>
                  <div className="m-sub">open positions</div>
                </div>
                <div className="metric">
                  <div className="m-lbl">OPEN POSITIONS</div>
                  <div className="m-val">{connected?positions.length:'—'}</div>
                  <div className="m-sub">{connected?`${orders.length} pending orders`:'not connected'}</div>
                </div>
                <div className="metric">
                  <div className="m-lbl">AGENT TRADES</div>
                  <div className="m-val g">{tradesTotal}</div>
                  <div className="m-sub g">{dryRun?'dry run mode':'live mode'}</div>
                </div>
              </div>

              <div className="g2">
                {/* Transactions */}
                <div className="panel">
                  <div className="ph">
                    <span className="ph-t"><div className="ph-dot"/>TRANSACTIONS</span>
                    <div className="tabs">
                      {['all','current','past'].map(t=>(
                        <div key={t} className={`tab ${txTab===t?'on':''}`} onClick={()=>setTxTab(t)}>{t.toUpperCase()}</div>
                      ))}
                    </div>
                  </div>
                  <div className="tbl-wrap">
                    {loading ? <div className="spin-wrap"><div className="spin"/>Loading...</div>
                    : filteredTx.length===0 ? <div className="empty">{connected?'No transactions':'Run SYNC to load data'}</div>
                    : <table>
                        <thead><tr><th>TICKER</th><th>SIDE</th><th>QTY</th><th>PRICE</th><th>P&L</th><th>STATUS</th><th>TIME</th><th></th></tr></thead>
                        <tbody>
                          {filteredTx.slice(0,10).map((tx,i) => {
                            const qty   = tx.quantity ?? tx.filledQuantity ?? 0
                            const price = tx.limitPrice ?? tx.fillPrice ?? tx.stopPrice ?? null
                            const side  = qty < 0 ? 'sell' : 'buy'
                            const pnl   = tx.filledValue!=null ? fmtPnl(tx.filledValue-(tx.filledQuantity??0)*(tx.fillPrice??0)) : null
                            const time  = tx.dateCreated ? new Date(tx.dateCreated).toTimeString().slice(0,5) : '—'
                            const isOpen= !tx.dateExecuted && !tx.dateModified
                            return <tr key={i}>
                              <td><span className="tk">{(tx.ticker??'').replace('_US_EQ','')}</span></td>
                              <td><span className={`tag tag-${side}`}>{side.toUpperCase()}</span></td>
                              <td>{Math.abs(qty)}</td>
                              <td>{price?fmt(price):'MKT'}</td>
                              <td><span className={pnl?.cls??'neu'}>{pnl?.str??'—'}</span></td>
                              <td><span className={`tag ${isOpen?'tag-open':'tag-done'}`}>{isOpen?'OPEN':'FILLED'}</span></td>
                              <td style={{color:'var(--txt3)'}}>{time}</td>
                              <td>{isOpen && <button className="btn danger" style={{fontSize:9,padding:'2px 5px'}} onClick={()=>cancelOrder(tx.id)}>✕</button>}</td>
                            </tr>
                          })}
                        </tbody>
                      </table>
                    }
                  </div>
                </div>

                {/* Right col */}
                <div className="col">
                  {/* Strategies quick view */}
                  <div className="panel">
                    <div className="ph"><span className="ph-t"><div className="ph-dot"/>STRATEGIES</span>
                      <button className="btn" style={{fontSize:9,padding:'3px 7px'}} onClick={()=>setPage('strategies')}>MANAGE</button>
                    </div>
                    {strategies.map(s=>(
                      <div className="strat-row" key={s.id}>
                        <div><div className="s-name">{s.name}</div><div className="s-meta">{s.meta}</div></div>
                        <div className="s-r">
                          <button className={`sm-t ${s.on?'on':'off'}`}
                            onClick={()=>setStrategies(ss=>ss.map(x=>x.id===s.id?{...x,on:!x.on}:x))}>
                            <div className="sm-k"/>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {/* Risk quick view */}
                  <div className="panel">
                    <div className="ph"><span className="ph-t"><div className="ph-dot a"/>RISK CONFIG</span>
                      <button className="btn" style={{fontSize:9,padding:'3px 7px'}} onClick={()=>setPage('risk')}>EDIT</button>
                    </div>
                    {RISK_CONFIG.slice(0,4).map((r,i)=>(
                      <div className="info-row" key={i}>
                        <span className="info-key">{r.key}</span>
                        <span className={`info-val ${r.warn?'warn':''}`}>{r.val}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Positions + chart */}
              <div className="g2b">
                <div className="panel">
                  <div className="ph">
                    <span className="ph-t"><div className="ph-dot"/>OPEN POSITIONS</span>
                    <span style={{fontSize:10,color:'var(--txt3)',fontFamily:'var(--mono)'}}>{positions.length} ACTIVE</span>
                  </div>
                  {loading ? <div className="spin-wrap"><div className="spin"/>Loading...</div>
                  : positions.length===0 ? <div className="empty">{connected?'No open positions':'Connect T212'}</div>
                  : positions.slice(0,6).map((p,i)=>{
                      const pnl    = p.ppl ?? p.unrealizedProfitLoss ?? 0
                      const maxPnl = Math.max(...positions.map(x=>Math.abs(x.ppl??0)),1)
                      const barW   = Math.min(100,(Math.abs(pnl)/maxPnl)*100)
                      return <div className="pos-row" key={i}>
                        <div>
                          <div className="pos-tk">{(p.ticker??'').replace('_US_EQ','')}</div>
                          <div className="pos-det">{p.quantity} shares · avg {fmt(p.averagePrice)}</div>
                        </div>
                        <div className="mini-bar"><div className="mini-fill" style={{width:barW+'%',background:pnl>=0?'var(--g)':'var(--r)'}}/></div>
                        <div className={`pos-pnl ${pnl>=0?'pos':'neg'}`}>{fmtPnl(pnl).str}</div>
                      </div>
                    })
                  }
                </div>
                <div className="panel">
                  <div className="ph"><span className="ph-t"><div className="ph-dot"/>WEEKLY P&L</span></div>
                  <div className="chart-bars">
                    {[{d:'MON',h:60,pos:true},{d:'TUE',h:95,pos:true},{d:'WED',h:40,pos:false},{d:'THU',h:110,pos:true},{d:'FRI',h:80,pos:true}].map(b=>(
                      <div className="bar-col" key={b.d}>
                        <div className="bar-body" style={{height:b.h*.77+'px',background:b.pos?'var(--g2)':'var(--r)',opacity:.85}}/>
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
                  <span className="ph-t"><div className="ph-dot b"/>AGENT LOG</span>
                  <button className="btn" style={{fontSize:9}} onClick={()=>setLogs([])}>CLEAR</button>
                </div>
                <div className="log-body" ref={logRef}>
                  {logs.map((l,i)=>(
                    <div className="log-line" key={i}>
                      <span className="log-t">{l.time}</span>
                      <span className={`log-m ${l.cls}`}>{l.msg}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ══ AI AGENT ══ */}
          {page === 'agent' && (
            <div className="content">
              <div className="panel">
                <div className="ph">
                  <span className="ph-t"><div className="ph-dot"/>AI AGENT — PDT-1</span>
                  <div style={{display:'flex',gap:8,alignItems:'center'}}>
                    <span style={{fontSize:10,color:dryRun?'var(--a)':'var(--g)',fontFamily:'var(--mono)'}}>
                      {dryRun ? '⚠ DRY RUN' : '⬤ LIVE EXECUTION'}
                    </span>
                    <button className="btn" style={{fontSize:9}} onClick={()=>{setChatDisplay([]);setChatHistory([])}}>CLEAR</button>
                  </div>
                </div>

                {/* Agent status bar */}
                <div className="agent-banner">
                  <div className="ab-item">STRATEGIES <span className="ab-val g">{strategies.filter(s=>s.on).length}/{strategies.length} active</span></div>
                  <div className="ab-item">WATCHLIST <span className="ab-val">{WATCHLIST.length} tickers</span></div>
                  <div className="ab-item">LAST RUN <span className="ab-val">{lastRun ?? '—'}</span></div>
                  <div className="ab-item">TRADES <span className="ab-val g">{tradesTotal}</span></div>
                  <div className="ab-item">MODE <span className={`ab-val ${dryRun?'a':'g'}`}>{dryRun?'DRY RUN':'LIVE'}</span></div>
                </div>

                <div className="agent-chat" ref={chatRef}>
                  {chatDisplay.length===0 && (
                    <div className="empty" style={{marginTop:60,lineHeight:2}}>
                      Agent ready. Try one of these:<br/>
                      <span style={{color:'var(--g2)',fontFamily:'var(--mono)',fontSize:10}}>
                        "Run a full trading session"<br/>
                        "Scan the watchlist and show me signals"<br/>
                        "Review my positions and set stop-losses"<br/>
                        "Close any positions down more than 5%"
                      </span>
                    </div>
                  )}
                  {chatDisplay.map((m,i)=>(
                    <div key={i} className={`chat-msg ${m.role}`}>{m.content}</div>
                  ))}
                  {agentLoading && (
                    <div className="chat-msg agent">
                      <div className="spin-wrap" style={{padding:0}}><div className="spin"/>Agent scanning watchlist...</div>
                    </div>
                  )}
                </div>

                <div className="dryrun-row">
                  <button className={`sm-t ${!dryRun?'on':'off'}`} onClick={()=>setDryRun(d=>!d)}>
                    <div className="sm-k"/>
                  </button>
                  <span>{dryRun ? 'Dry run — agent will NOT place real orders' : '⚠ Live — agent WILL place real orders on T212'}</span>
                </div>

                <div className="chat-input-row">
                  <input
                    className="chat-input"
                    placeholder="Give the agent an instruction, or press Run to do a full session scan..."
                    value={instruction}
                    onChange={e=>setInstruction(e.target.value)}
                    onKeyDown={e=>e.key==='Enter'&&!agentLoading&&runAgent()}
                  />
                  <button className="btn primary" onClick={runAgent} disabled={agentLoading}>
                    {agentLoading?'...':'▶ RUN'}
                  </button>
                </div>
              </div>

              {/* Watchlist */}
              <div className="panel">
                <div className="ph"><span className="ph-t"><div className="ph-dot b"/>WATCHLIST</span>
                  <span style={{fontSize:10,color:'var(--txt3)',fontFamily:'var(--mono)'}}>10 TICKERS · SCANNED EACH RUN</span>
                </div>
                <div className="tbl-wrap">
                  <table>
                    <thead><tr><th>TICKER</th><th>STRATEGY COVERAGE</th><th>SIGNAL (LAST RUN)</th></tr></thead>
                    <tbody>
                      {WATCHLIST.map((tk,i)=>(
                        <tr key={i}>
                          <td><span className="tk">{tk.replace('_US_EQ','')}</span></td>
                          <td style={{color:'var(--txt3)',fontSize:10}}>Momentum · Reversion · RSI/MACD · News</td>
                          <td><span className="wl-signal wl-HOLD">PENDING SCAN</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══ STRATEGIES ══ */}
          {page === 'strategies' && (
            <div className="content">
              <div className="panel">
                <div className="ph"><span className="ph-t"><div className="ph-dot"/>STRATEGY MANAGER</span></div>
                {strategies.map(s=>(
                  <div className="strat-row" key={s.id}>
                    <div><div className="s-name">{s.name}</div><div className="s-meta">{s.meta}</div></div>
                    <div className="s-r">
                      <button className={`toggle ${s.on?'on':'off'}`}
                        onClick={()=>{setStrategies(ss=>ss.map(x=>x.id===s.id?{...x,on:!x.on}:x));addLog(`Strategy "${s.name}" ${s.on?'disabled':'enabled'}`,s.on?'a':'g')}}>
                        <div className="t-k"/>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="panel">
                <div className="ph"><span className="ph-t"><div className="ph-dot b"/>HOW SIGNALS ARE SCORED</span></div>
                {[
                  ['Momentum score',    'SMA5>SMA20 (+1), SMA5>SMA20>SMA50 (+2), MACD>0 (+1)'],
                  ['Mean reversion',    'RSI<35 (+2), RSI<45 (+1), RSI>65 (-2), RSI>55 (-1)'],
                  ['MACD',              'MACD line positive (+1), negative (-1)'],
                  ['Trend alignment',   'SMA5>SMA20>SMA50 (+2), opposite (-2)'],
                  ['STRONG_BUY',        'Total score ≥ 4 → execute trade (aggressive)'],
                  ['BUY',               'Total score ≥ 2 → execute trade (standard)'],
                  ['HOLD',              'Score -1 to +1 → no action'],
                  ['SELL/STRONG_SELL',  'Score ≤ -2 → close position if held'],
                ].map(([k,v],i)=>(
                  <div className="info-row" key={i}>
                    <span className="info-key">{k}</span>
                    <span style={{fontSize:10,color:'var(--txt2)',fontFamily:'var(--mono)',textAlign:'right',maxWidth:200}}>{v}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ══ RISK ══ */}
          {page === 'risk' && (
            <div className="content">
              <div className="panel">
                <div className="ph"><span className="ph-t"><div className="ph-dot a"/>RISK CONTROLS — AGGRESSIVE PROFILE</span></div>
                {RISK_CONFIG.map((r,i)=>(
                  <div className="info-row" key={i}>
                    <span className="info-key">{r.key}</span>
                    <span className={`info-val ${r.warn?'warn':''}`}>{r.val}</span>
                  </div>
                ))}
              </div>
              <div className="panel" style={{background:'var(--rd)',border:'1px solid rgba(255,68,68,.2)'}}>
                <div className="ph"><span className="ph-t"><div className="ph-dot r"/>IMPORTANT DISCLAIMER</span></div>
                <div style={{padding:'12px 14px',fontSize:11,color:'var(--r)',fontFamily:'var(--sans)',lineHeight:1.7}}>
                  This agent uses real money on your Trading 212 Invest account. Automated trading carries significant risk of loss. Always test in Dry Run mode first. The agent's risk controls are enforced via AI instructions — they are not a guaranteed hard technical limit. You are responsible for all trades placed.
                </div>
              </div>
            </div>
          )}

          {/* ══ ALERTS ══ */}
          {page === 'alerts' && (
            <div className="content">
              <div className="panel">
                <div className="ph"><span className="ph-t"><div className="ph-dot b"/>EMAIL ALERTS — RESEND</span></div>
                <div style={{padding:'14px',display:'flex',flexDirection:'column',gap:12}}>
                  <div><div className="inp-label">RESEND_API_KEY (set in Vercel env vars)</div><input className="inp" type="password" placeholder="re_xxxxxxxxxxxx" readOnly/></div>
                  <div><div className="inp-label">ALERT_EMAIL</div><input className="inp" type="email" placeholder="you@email.com" readOnly/></div>
                  <div><div className="inp-label">ALERT_FROM_EMAIL</div><input className="inp" placeholder="alerts@yourdomain.com" readOnly/></div>
                  <div style={{fontSize:10,color:'var(--txt3)',fontFamily:'var(--mono)'}}>
                    Sign up free at resend.com → get API key → add to Vercel env vars → redeploy
                  </div>
                </div>
              </div>
              <div className="panel">
                <div className="ph"><span className="ph-t"><div className="ph-dot b"/>SMS ALERTS — TWILIO</span></div>
                <div style={{padding:'14px',display:'flex',flexDirection:'column',gap:12}}>
                  <div><div className="inp-label">TWILIO_ACCOUNT_SID (set in Vercel env vars)</div><input className="inp" type="password" placeholder="ACxxxxxxxxxxxxxxxxx" readOnly/></div>
                  <div><div className="inp-label">TWILIO_AUTH_TOKEN</div><input className="inp" type="password" placeholder="your auth token" readOnly/></div>
                  <div><div className="inp-label">TWILIO_FROM_PHONE</div><input className="inp" placeholder="+14155551234" readOnly/></div>
                  <div><div className="inp-label">ALERT_PHONE</div><input className="inp" placeholder="+447700900000" readOnly/></div>
                  <div style={{fontSize:10,color:'var(--txt3)',fontFamily:'var(--mono)'}}>
                    Sign up at twilio.com → free trial includes test SMS credits
                  </div>
                </div>
              </div>
              <div className="panel">
                <div className="ph"><span className="ph-t"><div className="ph-dot"/>ALERT TRIGGERS</span></div>
                {[
                  ['Every trade placed',       'Immediate — BUY/SELL with ticker, qty, price, reason'],
                  ['Stop-loss triggered',       'Immediate — which position, loss amount'],
                  ['Daily loss > 10%',          'Warning alert — agent continues'],
                  ['Daily loss > 15%',          'Critical — agent halts all trading'],
                  ['End of session summary',    'Full P&L, trades placed, watchlist scores'],
                  ['Cron run complete',         'Every 15 min during market hours'],
                ].map(([k,v],i)=>(
                  <div className="info-row" key={i}>
                    <span className="info-key">{k}</span>
                    <span style={{fontSize:10,color:'var(--txt2)',textAlign:'right',maxWidth:220,fontFamily:'var(--sans)'}}>{v}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ══ TRANSACTIONS ══ */}
          {page === 'transactions' && (
            <div className="content">
              <div className="panel">
                <div className="ph">
                  <span className="ph-t"><div className="ph-dot"/>ALL TRANSACTIONS</span>
                  <div className="tabs">
                    {['all','current','past'].map(t=>(
                      <div key={t} className={`tab ${txTab===t?'on':''}`} onClick={()=>setTxTab(t)}>{t.toUpperCase()}</div>
                    ))}
                  </div>
                </div>
                <div className="tbl-wrap">
                  {loading ? <div className="spin-wrap"><div className="spin"/>Loading...</div>
                  : filteredTx.length===0 ? <div className="empty">{connected?'No transactions':'Run SYNC T212 to load data'}</div>
                  : <table>
                      <thead><tr><th>TICKER</th><th>SIDE</th><th>QTY</th><th>PRICE</th><th>FILLED</th><th>STATUS</th><th>DATE/TIME</th><th></th></tr></thead>
                      <tbody>
                        {filteredTx.map((tx,i)=>{
                          const qty   = tx.quantity ?? tx.filledQuantity ?? 0
                          const price = tx.limitPrice ?? tx.fillPrice ?? tx.stopPrice ?? null
                          const side  = qty<0?'sell':'buy'
                          const time  = tx.dateCreated?new Date(tx.dateCreated).toLocaleString('en-GB'):'—'
                          const isOpen= !tx.dateExecuted&&!tx.dateModified
                          return <tr key={i}>
                            <td><span className="tk">{(tx.ticker??'').replace('_US_EQ','')}</span></td>
                            <td><span className={`tag tag-${side}`}>{side.toUpperCase()}</span></td>
                            <td>{Math.abs(qty)}</td>
                            <td>{price?fmt(price):'MKT'}</td>
                            <td>{tx.filledQuantity?Math.abs(tx.filledQuantity):'—'}</td>
                            <td><span className={`tag ${isOpen?'tag-open':'tag-done'}`}>{isOpen?'OPEN':'FILLED'}</span></td>
                            <td style={{color:'var(--txt3)',fontSize:10}}>{time}</td>
                            <td>{isOpen&&<button className="btn danger" style={{fontSize:9,padding:'2px 5px'}} onClick={()=>cancelOrder(tx.id)}>✕ CANCEL</button>}</td>
                          </tr>
                        })}
                      </tbody>
                    </table>
                  }
                </div>
              </div>
            </div>
          )}

          {/* ══ PERFORMANCE ══ */}
          {page === 'performance' && (
            <div className="content">
              <div className="panel">
                <div className="ph"><span className="ph-t"><div className="ph-dot"/>PERFORMANCE</span></div>
                <div className="empty" style={{padding:32}}>
                  Performance analytics will populate once the agent has completed trading sessions.<br/>
                  <span style={{color:'var(--g2)',fontFamily:'var(--mono)',fontSize:10,marginTop:8,display:'block'}}>
                    → Go to AI Agent and run a full session to get started
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
