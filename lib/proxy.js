/**
 * Loopback embed proxy for n8n.
 *
 * n8n answers with `X-Frame-Options: SAMEORIGIN`, so DSH cannot show it in a frame, and DSH Desktop runs at
 * dsh-app://app, which makes n8n's SameSite login cookie "third-party" (dropped). This proxy listens on
 * 127.0.0.1 only, forwards everything (HTTP and WebSocket) to the n8n server, removes X-Frame-Options and any
 * CSP frame-ancestors, rewrites Set-Cookie to SameSite=None; Secure; Partitioned, and presents n8n's own origin
 * in Host/Origin/Referer so n8n's origin checks (push connection) pass. n8n itself is not modified.
 */
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'

export function createEmbedProxy({ targetUrl, port, log, warn }) {
  const target = new URL(targetUrl)
  const secure = target.protocol === 'https:'
  const tport = Number(target.port || (secure ? 443 : 80))
  const lib = secure ? https : http
  let server = null
  let listening = false
  let lastError = null

  const fixCookie = (c) => {
    const s = String(c).replace(/;\s*SameSite=[^;]*/gi, '').replace(/;\s*Secure\b/gi, '').replace(/;\s*Partitioned\b/gi, '')
    return s + '; SameSite=None; Secure; Partitioned'
  }
  const rewriteHeaders = (headers) => {
    const out = { ...headers, host: target.host }
    for (const k of ['origin', 'referer']) {
      if (typeof out[k] === 'string') out[k] = out[k].replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, target.origin)
    }
    return out
  }
  const stripFrameAncestors = (csp) => String(csp).split(';').filter((d) => !/^\s*frame-ancestors\b/i.test(d)).join(';')
  const LISTENER =
    '<script>window.addEventListener("message",function(e){if(e.source!==window.parent)return;' +
    'if(e.data==="dn8-reload"){parent.postMessage("dn8-ack","*");location.reload()}' +
    'else if(e.data==="dn8-home"){parent.postMessage("dn8-ack","*");location.href="/"}})</script>'

  function start() {
    if (server) return
    server = http.createServer((req, res) => {
      const wantsHtml = req.method === 'GET' && /text\/html/.test(String(req.headers.accept ?? ''))
      const upHeaders = rewriteHeaders(req.headers)
      if (wantsHtml) delete upHeaders['accept-encoding'] // plain body so the listener can be injected
      const up = lib.request({ hostname: target.hostname, port: tport, method: req.method, path: req.url, headers: upHeaders }, (r) => {
        const headers = { ...r.headers }
        if (headers['set-cookie']) headers['set-cookie'] = [].concat(headers['set-cookie']).map(fixCookie)
        if (typeof headers.location === 'string') headers.location = headers.location.replace(target.origin, `http://127.0.0.1:${port}`)
        delete headers['x-frame-options']
        if (headers['content-security-policy']) headers['content-security-policy'] = stripFrameAncestors(headers['content-security-policy'])
        const isHtml = /text\/html/.test(String(headers['content-type'] ?? '')) && !headers['content-encoding']
        if (!isHtml) { res.writeHead(r.statusCode ?? 502, headers); r.pipe(res); return }
        const chunks = []
        r.on('data', (c) => chunks.push(c))
        r.on('end', () => {
          let html = Buffer.concat(chunks).toString('utf8')
          // n8n's CSP uses a nonce + strict-dynamic: the nonce must be copied onto our inline script.
          const nonce = /nonce-([A-Za-z0-9+/=_-]+)/.exec(String(headers['content-security-policy'] ?? ''))?.[1]
          const script = nonce ? LISTENER.replace('<script>', `<script nonce="${nonce}">`) : LISTENER
          html = html.includes('</head>') ? html.replace('</head>', script + '</head>') : script + html
          const body = Buffer.from(html, 'utf8')
          delete headers['content-length']; delete headers['transfer-encoding']
          headers['content-length'] = String(body.length)
          res.writeHead(r.statusCode ?? 502, headers)
          res.end(body)
        })
      })
      up.on('error', (e) => { lastError = e.message; if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' }); res.end('n8n unreachable: ' + e.message) })
      req.pipe(up)
    })
    server.on('upgrade', (req, socket, head) => {
      const onConnect = () => {
        const h = rewriteHeaders(req.headers)
        upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n')
        if (head?.length) upstream.write(head)
        socket.pipe(upstream).pipe(socket)
      }
      const upstream = secure ? tls.connect({ host: target.hostname, port: tport, servername: target.hostname }, onConnect) : net.connect(tport, target.hostname, onConnect)
      const kill = () => { socket.destroy(); upstream.destroy() }
      upstream.on('error', kill); socket.on('error', kill)
    })
    server.on('error', (e) => { lastError = e.message; warn?.(`embed proxy on ${port} failed: ${e.message}`); listening = false; server = null })
    server.listen(port, '127.0.0.1', () => { listening = true; log?.(`embed proxy at http://127.0.0.1:${port} -> ${target.origin}`) })
  }

  function stop() {
    try { server?.close() } catch { /* already closed */ }
    server = null
    listening = false
  }

  return { start, stop, get listening() { return listening }, get error() { return lastError }, url: `http://127.0.0.1:${port}` }
}
