<p align="center"><img src="icon.svg" width="72" alt="dsh-n8n icon"></p>

<h1 align="center">dsh-n8n</h1>

<p align="center">Your <a href="https://n8n.io">n8n</a> editor as a sidebar entry in <a href="https://github.com/deepseek-ai">DeepSeek Harness (DSH)</a>. No separate browser tab, no bookmark: click <b>n8n</b> and your own server opens inside DSH.</p>

## What it does

- Adds an **n8n** entry to the left sidebar. The page shows the real n8n editor of the server you configured.
- The n8n frame stays alive while you switch to other DSH panels, so an open workflow is not lost.
- Toolbar: reachability dot, **Reload**, **Home**, **⚙ Server** (change the address), **Browser tab** (open n8n in DSH's own browser tab).
- Shows a clear message when the server or your VPN is not reachable, and reconnects by itself.
- It only **displays** n8n. It does not start, stop or change your n8n, and it does not use the n8n API.

## Install (on any PC that has DSH)

1. In DSH open **Plugins → Add plugin** and enter:

   ```
   github:LokiBendi-Dev/dsh-n8n
   ```

   Enable it. (Installing a plugin that is not from the official catalog may ask for confirmation.)
2. Reload the DSH page once (the settings form needs it).
3. Click **n8n** in the left sidebar → **⚙ Server** → enter the address of your n8n, e.g. `http://192.168.1.10:5678` or `https://n8n.example.com` → **Save**.
4. Log in to n8n inside the frame. The login is kept.

Prefer files? Clone the repo and in DSH add `link:<path to the cloned folder>` instead.

## Settings

The ⚙ Server form writes the address into your DSH profile for you. By hand, add this to `~/.dsh/profiles/<profile>/cordis.patch.yml` (the id must stay `n8n`) and re-enable the plugin:

| Setting | Default | Meaning |
| --- | --- | --- |
| `url` | `http://localhost:5678` | Address of your n8n server (origin only, no path) |
| `startPath` | `/` | Page opened first inside n8n |
| `embedProxyPort` | `5679` | Local port of the helper proxy; change only if 5679 is taken |

```yaml
- id: n8n
  name: dsh-n8n
  config:
    url: http://192.168.1.10:5678
    startPath: /
    embedProxyPort: 5679
```

## Why a helper proxy?

n8n sends `X-Frame-Options: SAMEORIGIN`, so no other app may show it in a frame. DSH Desktop also runs at `dsh-app://app`, which makes n8n's login cookie "third-party", and it would be dropped. The plugin therefore starts a tiny proxy that listens on **`127.0.0.1` only** (not reachable from your network), forwards everything (including n8n's live WebSocket) to your server, removes the frame-blocking header, and re-issues cookies as `SameSite=None; Secure; Partitioned`. Your n8n is not modified and no other site is affected.

## Security and privacy

- The proxy binds to `127.0.0.1` only. Anything on your PC can reach it, so treat it like opening n8n in a browser on this PC. Your n8n login still protects it.
- Nothing is sent anywhere except to the n8n address you configured. No telemetry, no AI calls, no token cost.
- Saving the address needs a per-session token that only the DSH page receives.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "n8n is not reachable" | Check the address (⚙ Server), the server, and VPN / Tailscale on this PC |
| "Embed proxy is not running" | Port 5679 is taken. Set another `embedProxyPort` and re-enable the plugin |
| Page stays white | Use **Reload**; check that the address has the right `http`/`https` |
| Logged out all the time | Make sure you opened n8n through the sidebar entry (the proxy), not a copied URL |
| ⚙ Save says "Reload the DSH page" | Reload the DSH page once, then save again |
| n8n is behind a reverse proxy that requires a special header / SSO | Not supported yet; open an issue |

## Development

```
npm test        # proxy + address validation tests (no dependencies)
npm run check   # syntax check
```

Tested with DSH 0.2.x on Windows and a self-hosted n8n. The plugin has no runtime dependencies.

## License

MIT, see [LICENSE](LICENSE).
