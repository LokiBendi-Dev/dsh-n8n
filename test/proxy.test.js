import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { once } from 'node:events'
import { createEmbedProxy } from '../lib/proxy.js'
import { normalizeUrl } from '../index.js'

async function freePort() {
  const s = net.createServer(); s.listen(0, '127.0.0.1'); await once(s, 'listening')
  const { port } = s.address(); s.close(); await once(s, 'close'); return port
}

async function setup() {
  const seen = {}
  const upstream = http.createServer((req, res) => {
    seen.host = req.headers.host; seen.origin = req.headers.origin
    if (req.url === '/redirect') { res.writeHead(302, { location: `http://${req.headers.host}/home` }); return res.end() }
    if (req.url === '/api') { res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': ['n8n-auth=abc; Path=/; HttpOnly; SameSite=Lax'] }); return res.end('{"ok":true}') }
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'x-frame-options': 'SAMEORIGIN',
      'content-security-policy': "script-src 'nonce-XYZ' 'strict-dynamic'; frame-ancestors 'self'; object-src 'none'",
    })
    res.end('<html><head><title>n8n</title></head><body>hi</body></html>')
  })
  upstream.on('upgrade', (req, socket) => {
    seen.wsOrigin = req.headers.origin
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\npong')
    socket.end()
  })
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening')
  const target = `http://127.0.0.1:${upstream.address().port}`
  const port = await freePort()
  const proxy = createEmbedProxy({ targetUrl: target, port })
  proxy.start()
  while (!proxy.listening) await new Promise((r) => setTimeout(r, 10))
  return { seen, upstream, proxy, port, target, close: () => { proxy.stop(); upstream.close(); upstream.closeAllConnections?.() } }
}

test('removes X-Frame-Options and frame-ancestors, injects the listener with the CSP nonce', async () => {
  const t = await setup()
  try {
    const r = await fetch(`http://127.0.0.1:${t.port}/`, { headers: { accept: 'text/html' } })
    assert.equal(r.headers.get('x-frame-options'), null)
    assert.ok(!/frame-ancestors/.test(r.headers.get('content-security-policy')))
    assert.ok(/script-src 'nonce-XYZ'/.test(r.headers.get('content-security-policy')))
    const html = await r.text()
    assert.ok(html.includes('<script nonce="XYZ">'))
    assert.ok(html.includes('dn8-reload'))
    assert.equal(t.seen.host, new URL(t.target).host)
  } finally { t.close() }
})

test('rewrites cookies for third-party frames and Location headers', async () => {
  const t = await setup()
  try {
    const r = await fetch(`http://127.0.0.1:${t.port}/api`)
    const cookie = r.headers.get('set-cookie')
    assert.ok(/SameSite=None/.test(cookie) && /Secure/.test(cookie) && /Partitioned/.test(cookie) && !/SameSite=Lax/.test(cookie))
    const rd = await fetch(`http://127.0.0.1:${t.port}/redirect`, { redirect: 'manual' })
    assert.equal(rd.headers.get('location'), `http://127.0.0.1:${t.port}/home`)
  } finally { t.close() }
})

test('forwards WebSocket upgrades with the target origin', async () => {
  const t = await setup()
  try {
    const sock = net.connect(t.port, '127.0.0.1')
    sock.write(`GET /rest/push HTTP/1.1\r\nHost: 127.0.0.1:${t.port}\r\nOrigin: http://127.0.0.1:${t.port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`)
    let data = ''
    for await (const c of sock) data += c
    assert.ok(data.startsWith('HTTP/1.1 101'))
    assert.equal(t.seen.wsOrigin, t.target)
  } finally { t.close() }
})

test('normalizeUrl accepts only http(s) origins', () => {
  assert.equal(normalizeUrl('http://100.1.2.3:5678/workflow/x?y=1'), 'http://100.1.2.3:5678')
  assert.equal(normalizeUrl(' https://n8n.example.com/ '), 'https://n8n.example.com')
  assert.equal(normalizeUrl('javascript:alert(1)'), null)
  assert.equal(normalizeUrl('n8n.example.com'), null)
  assert.equal(normalizeUrl(''), null)
})
