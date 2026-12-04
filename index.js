/**
 * dsh-n8n: the n8n editor of your own server inside DeepSeek Harness.
 *
 *  - lib/proxy.js  loopback proxy that removes X-Frame-Options and fixes the login cookie
 *  - index.js      starts the proxy, serves /n8n/ui/state (reachability) and /n8n/ui/config (save the URL)
 *  - client.js     sidebar entry + main page with a persistent frame and a small settings form
 */
import http from 'node:http'
import https from 'node:https'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createEmbedProxy } from './lib/proxy.js'

export const name = 'n8n'
export const inject = ['webServer']

const TOKEN_KEY = Symbol.for('dsh-n8n/token')

/** Only an http(s) origin is accepted; returns the normalised origin or null. */
export function normalizeUrl(input) {
  try {
    const u = new URL(String(input ?? '').trim())
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.origin
  } catch { return null }
}

export function apply(ctx, config = {}) {
  const log = (m) => ctx.logger?.info?.('[n8n] ' + m)
  const warn = (m) => ctx.logger?.warn?.('[n8n] ' + m)
  const targetUrl = normalizeUrl(config.url) ?? 'http://localhost:5678'
  const startPath = String(config.startPath ?? '/').startsWith('/') ? String(config.startPath ?? '/') : '/'
  const port = Number(config.embedProxyPort ?? 5679)

  const proxy = createEmbedProxy({ targetUrl, port, log, warn })
  proxy.start()
  ctx.effect(() => () => proxy.stop())

  // The settings write needs a token that only the (authenticated) DSH page receives.
  const token = (globalThis[TOKEN_KEY] ??= randomBytes(24).toString('hex'))
  ctx.on?.('webserver/index-inject', (table) => { table.push({ kind: 'global', name: '__DSH_N8N__', value: { token } }) })
  const tokenOk = (req) => {
    const got = Buffer.from(String(req.headers['x-dsh-n8n-token'] ?? ''))
    const want = Buffer.from(token)
    return got.length === want.length && timingSafeEqual(got, want)
  }

  const probe = () => new Promise((resolve) => {
    const u = new URL(targetUrl)
    const req = (u.protocol === 'https:' ? https : http).request({ hostname: u.hostname, port: u.port, path: '/healthz', method: 'GET', timeout: 3000 }, (r) => { r.resume(); resolve({ up: (r.statusCode ?? 500) < 500 }) })
    req.on('timeout', () => { req.destroy(new Error('timeout')) })
    req.on('error', (e) => resolve({ up: false, error: e.message }))
    req.end()
  })
  const sendJson = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: '/n8n/ui/state',
    handler: async (_req, res) => {
      const p = await probe()
      sendJson(res, 200, { targetUrl, up: p.up, error: p.error ?? null, proxyListening: proxy.listening, proxyError: proxy.error, embedUrl: proxy.url + startPath, startPath })
    },
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: '/n8n/ui/config',
    handler: async (req, res) => {
      try {
        if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
        if (!tokenOk(req)) return sendJson(res, 403, { error: 'Reload the DSH page once (the plugin was just installed or updated).' })
        const chunks = []; let n = 0
        for await (const c of req) { n += c.length; if (n > 16384) return sendJson(res, 413, { error: 'body too large' }); chunks.push(c) }
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
        const url = normalizeUrl(body.url)
        if (!url) return sendJson(res, 400, { error: 'Enter a full address such as http://192.168.1.10:5678 or https://n8n.example.com' })
        const editor = ctx.get?.('configEditor')
        const entry = ctx.fiber?.entry
        if (!editor || !entry) return sendJson(res, 409, { error: 'This DSH version cannot save plugin settings from the page. Edit the plugin config in cordis.patch.yml instead (see README).' })
        sendJson(res, 200, { ok: true, url })
        // Saving restarts the plugin (new proxy target), so answer first.
        await editor.edit(entry, (current, inherited) => ({ ...(inherited ?? {}), ...(current ?? {}), url }))
      } catch (e) {
        if (!res.headersSent) sendJson(res, 500, { error: String(e?.message ?? e) })
      }
    },
  }))
}
