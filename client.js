/**
 * @local/dsh-n8n, browser half: an "n8n" sidebar entry whose main page shows the n8n editor inside DSH
 * (persistent frame in shell.overlay, positioned over a placeholder while the page is on screen).
 */
window.__ModuleLoader__.load({
  id: 'dsh-n8n',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const API = '/n8n'
    const PANEL = 'n8n'
    let ctxRef = null
    let state = null
    const subs = new Set()
    let timer = null

    const load = () => fetch(`${API}/ui/state`, { cache: 'no-store' }).then((r) => r.json()).then((d) => { state = d; subs.forEach((f) => f()) }).catch(() => {})
    const schedule = () => {
      clearInterval(timer)
      if (subs.size) timer = setInterval(() => { if (document.visibilityState !== 'hidden') load() }, 5000)
    }
    function useState() {
      const [, force] = React.useReducer((x) => x + 1, 0)
      React.useEffect(() => {
        subs.add(force)
        if (subs.size === 1) { load(); schedule() }
        return () => { subs.delete(force); if (!subs.size) clearInterval(timer) }
      }, [])
      return state
    }

    const CSS = `
.dn8-page{height:100%;display:flex;flex-direction:column;color:var(--dsw-alias-label-primary,#e6edf3);font-size:13px}
.dn8-tabs{display:flex;gap:4px;padding:8px 16px;border-bottom:1px solid var(--dsw-alias-border-l1,#30363d);align-items:center}
.dn8-body{flex:1;overflow:auto;padding:20px 28px}
.dn8-frame{flex:1;border:0;width:100%;background:#fff}
.dn8-btn{font:inherit;font-size:12px;padding:2px 9px;border-radius:6px;cursor:pointer;background:transparent;color:inherit;border:1px solid var(--dsw-alias-border-l2,#484f58);margin-left:4px}
.dn8-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:#8b949e}
.dn8-dot.up{background:#3fb950}.dn8-dot.down{background:#f85149}
.dn8-center{max-width:640px;margin:40px auto;display:flex;flex-direction:column;gap:14px}
.dn8-center h1{font-size:20px;margin:0}
.dn8-warn{padding:8px 12px;border-radius:8px;border:1px solid #ff6d5a;color:#ff6d5a}
.dn8-in{font:inherit;padding:6px 10px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,#484f58);background:var(--dsw-alias-bg-layer-1,#161b22);color:inherit;width:100%;box-sizing:border-box}
.dn8-btn.primary{background:#ff6d5a;color:#1c1917;border-color:#ff6d5a;font-weight:600;padding:6px 16px;font-size:13px;margin-left:0}
`
    const embed = { url: null, rect: null, visible: false, subs: new Set(), frame: null, nonce: 0 }
    let embedAck = false
    window.addEventListener('message', (e) => { if (e.data === 'dn8-ack') embedAck = true })
    const emitEmbed = () => embed.subs.forEach((f) => f())
    function embedCommand(cmd) {
      const w = embed.frame?.contentWindow
      embedAck = false
      try { w?.postMessage('dn8-' + cmd, '*') } catch { /* gone */ }
      setTimeout(() => {
        if (embedAck) return
        if (cmd === 'home') { try { embed.url = new URL(embed.url).origin + '/?dn8=' + Date.now() } catch { /* keep url */ } }
        embed.nonce++; emitEmbed()
      }, 400)
    }
    function EmbedHost() {
      const [, force] = React.useReducer((x) => x + 1, 0)
      React.useEffect(() => { embed.subs.add(force); return () => embed.subs.delete(force) }, [])
      if (!embed.url) return null
      const r = embed.rect
      const show = embed.visible && r && r.width > 0 && r.height > 0
      return h('iframe', { key: embed.nonce, ref: (el) => { embed.frame = el }, src: embed.url, title: 'n8n', style: {
        position: 'fixed', border: 0, background: '#fff', zIndex: 5,
        left: show ? r.left : 0, top: show ? r.top : 0, width: show ? r.width : 1, height: show ? r.height : 1,
        visibility: show ? 'visible' : 'hidden', pointerEvents: show ? 'auto' : 'none' } })
    }
    function EmbedSlot({ url }) {
      const ref = React.useRef(null)
      React.useLayoutEffect(() => {
        const origin = (u) => { try { return new URL(u).origin } catch { return u } }
        if (!embed.url || origin(embed.url) !== origin(url)) { embed.url = url; embed.nonce++ }
        const measure = () => {
          const el = ref.current
          if (!el) return
          const b = el.getBoundingClientRect()
          const rect = { left: b.left, top: b.top, width: b.width, height: b.height }
          const same = embed.rect && ['left', 'top', 'width', 'height'].every((k) => Math.abs(embed.rect[k] - rect[k]) < 0.5)
          if (!same || !embed.visible) { embed.rect = rect; embed.visible = true; emitEmbed() }
        }
        measure()
        const ro = new ResizeObserver(measure)
        ro.observe(ref.current)
        window.addEventListener('resize', measure)
        const tick = setInterval(measure, 500)
        return () => { ro.disconnect(); window.removeEventListener('resize', measure); clearInterval(tick); embed.visible = false; emitEmbed() }
      }, [url])
      return h('div', { ref, className: 'dn8-frame' })
    }

    function openInDshBrowser(url) {
      try {
        const sr = ctxRef?.sidebarRight
        if (!sr?.openTab) throw new Error('DSH right-sidebar browser is not available')
        sr.openTab('browser', { params: { url } })
        try { ctxRef.layout?.openRightbar(true, true) } catch { /* best effort */ }
      } catch (e) { alert('Could not open the DSH browser tab: ' + (e?.message ?? e)) }
    }

    function SettingsForm({ d, onDone }) {
      const [url, setUrl] = React.useState(d?.targetUrl || '')
      const [msg, setMsg] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const save = async () => {
        setBusy(true); setMsg('')
        try {
          const r = await fetch(`${API}/ui/config`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-n8n-token': globalThis.__DSH_N8N__?.token || '' }, body: JSON.stringify({ url }) })
          const j = await r.json().catch(() => ({}))
          if (!r.ok) { setMsg(j.error || 'Could not save (HTTP ' + r.status + ')'); setBusy(false); return }
          // The plugin restarts with the new address; show the new server from scratch.
          embed.url = null; embed.nonce++; emitEmbed()
          setMsg('Saved. Connecting to ' + j.url + ' …')
          setTimeout(() => { load(); setBusy(false); onDone?.() }, 2500)
        } catch (e) { setMsg('Could not save: ' + (e?.message ?? e)); setBusy(false) }
      }
      return h('div', { className: 'dn8-center' },
        h('h1', null, 'n8n server address'),
        h('div', null, 'Address of your n8n, for example http://192.168.1.10:5678 or https://n8n.example.com. Only the address is used, not a path.'),
        h('input', { className: 'dn8-in', value: url, placeholder: 'http://localhost:5678', onChange: (e) => setUrl(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') save() } }),
        h('div', null, h('button', { className: 'dn8-btn primary', disabled: busy, onClick: save }, 'Save'),
          onDone ? h('button', { className: 'dn8-btn', onClick: onDone }, 'Cancel') : null),
        msg ? h('div', { className: msg.startsWith('Saved') ? '' : 'dn8-warn' }, msg) : null)
    }
    function N8nPage() {
      const d = useState()
      const [editing, setEditing] = React.useState(false)
      const ready = d?.proxyListening
      const up = d?.up
      return h('div', { className: 'dn8-page' },
        h('div', { className: 'dn8-tabs' },
          h('b', null, 'n8n'),
          h('span', { style: { flex: 1 } }),
          d ? h('span', { style: { opacity: 0.7, marginRight: 8 } }, h('span', { className: 'dn8-dot ' + (up ? 'up' : 'down') }), up ? d.targetUrl : 'not reachable') : null,
          ready && up ? h('button', { className: 'dn8-btn', title: 'Reload the current n8n page', onClick: () => embedCommand('reload') }, '⟳ Reload') : null,
          ready && up ? h('button', { className: 'dn8-btn', title: 'Go to the n8n start page', onClick: () => embedCommand('home') }, 'Home') : null,
          d ? h('button', { className: 'dn8-btn', title: 'Change the n8n server address', onClick: () => setEditing(!editing) }, '⚙ Server') : null,
          d ? h('button', { className: 'dn8-btn', title: 'Open the n8n server directly in a DSH browser tab', onClick: () => openInDshBrowser(d.targetUrl) }, 'Browser tab') : null),
        !d ? h('div', { className: 'dn8-body' }, 'Connecting to DSH…')
          : editing ? h('div', { className: 'dn8-body' }, h(SettingsForm, { d, onDone: () => setEditing(false) }))
          : !ready ? h('div', { className: 'dn8-body' }, h('div', { className: 'dn8-center' },
              h('h1', null, 'Embed proxy is not running'),
              h('div', { className: 'dn8-warn' }, d.proxyError || 'The loopback proxy could not start (port already in use?). Change embedProxyPort in the plugin config.')))
          : !up ? h('div', { className: 'dn8-body' }, h('div', { className: 'dn8-center' },
              h('h1', null, 'n8n is not reachable'),
              h('div', null, `Nothing answers at ${d.targetUrl}. Check the server and your VPN/Tailscale connection; this page reconnects automatically. Wrong address? Use ⚙ Server above.`),
              d.error ? h('div', { className: 'dn8-warn' }, d.error) : null))
          : h(EmbedSlot, { url: d.embedUrl }))
    }

    function Icon({ size }) {
      const s = size || 20
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', 'aria-hidden': true },
        h('circle', { cx: 5.5, cy: 12, r: 2 }), h('circle', { cx: 18.5, cy: 6, r: 2 }), h('circle', { cx: 18.5, cy: 18, r: 2 }),
        h('path', { d: 'M7.5 12h3c3 0 3-6 6-6M10.5 12c3 0 3 6 6 6' }))
    }

    return {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs', 'layout'],
      apply(ctx) {
        ctxRef = ctx
        ctx.effect(() => { const t = document.createElement('style'); t.textContent = CSS; document.head.appendChild(t); return () => t.remove() })
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL }, N8nPage))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'n8n-embed', order: 1 }, EmbedHost))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL, order: 46, label: () => 'n8n' }, Icon))
      },
    }
  },
})
