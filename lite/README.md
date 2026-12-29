# blood-lite

The layer an agent needs on top of Blood Browser to do a person's browsing: task spaces that outlive a script, snapshots with refs, a kept sign-in, and a hand-off page for the steps only the person can do. The script API follows ego lite's `ego-browser nodejs`, so its scripts run here unchanged. No dependencies; Node.js 22 or later.

```sh
node lite/bin/blood-lite.mjs doctor         # which browser would run
node lite/bin/blood-lite.mjs nodejs -e 'const t = await createTaskSpace("hi"); await t.page("p1").goto("https://example.com"); console.log(await t.page("p1").snapshot()); await t.finish({ keep: [] })'
```

As an MCP server (`lite_guide`, `lite_run`, `lite_read_image`):

```json
{ "mcpServers": { "blood-lite": { "command": "node", "args": ["/path/to/lite/bin/blood-lite.mjs", "mcp"] } } }
```

[SKILL.md](SKILL.md) is the guide for agents.

## How it works

```
script ── unix socket ── daemon ── pipe ── blood-browser
                           └── hand-off page (HTTP, only while the user has control)
```

- **The daemon** starts with the first script and holds the browser, the spaces and their pages. It exits after 30 minutes without either.
- **No debugging port.** The browser is driven over a pipe. In Docker that pipe is the container's stdin and stdout, and nothing is published.
- **Intel Macs** have no upstream program. This fork builds one ([packaging/mac-x64](../packaging/mac-x64)): put it at `~/.blood-lite/bin/blood-browser`. Without it the browser runs in Docker, starting Colima if need be, which costs a virtual machine.
- **Refs and selectors** live in an isolated world, out of the page's sight.
- **While the user has control** the daemon refuses every command of every script for that space, so what they type is not readable then. Snapshots never print password fields.

## Hand-off from a phone

The page listens on `127.0.0.1:9388`. To reach it from a phone over Tailscale, put this in `~/.blood-lite/config.json` and run `blood-lite stop`:

```json
{ "viewHost": "tailscale" }
```

The link carries a random key in its fragment and dies when control goes back. The page is plain HTTP: use it on this computer or inside a VPN such as Tailscale, which encrypts it, not on an open network.

## Settings

`~/.blood-lite/config.json`, or the environment:

| Key | Variable | Default |
|---|---|---|
| `browser` | `BLOOD_BROWSER` | `~/.blood-lite/bin`, PATH or npm; `docker` forces Docker |
| `image` | `BLOOD_LITE_IMAGE` | the 0.1.12 release |
| `dockerBrowser` | `BLOOD_LITE_DOCKER_BROWSER` | a Linux `blood-browser` to run in the container instead of the image's |
| `dockerMemory` | `BLOOD_LITE_DOCKER_MEMORY` | `1400m` |
| `viewHost`, `viewPort` | `BLOOD_LITE_VIEW_HOST`, `BLOOD_LITE_VIEW_PORT` | `127.0.0.1`, `9388` |
| `idleMinutes` | `BLOOD_LITE_IDLE_MINUTES` | 30 |
| `proxy` | `BLOOD_LITE_PROXY` | |
| `viewport`, `lang` | | 1280×800 |
| | `BLOOD_LITE_HOME` | `~/.blood-lite` |

The profile in `~/.blood-lite/profile` holds signed-in cookies, unencrypted and readable only by you. Treat it like a password.

## Engine fixes in this fork

Not in the 0.1.12 release; the program for Intel Macs has them, and so has a build from source.

- Inline handlers (`onclick="…"`) see the page's own variables named `d` and `f`.
- The start of a document is no longer lost when the one before it reads a cookie or makes a synchronous request as it leaves. It hit about half the moves from one page of Google's sign-in to the next. `goto()` avoids it on 0.1.12 too; a link clicked in a page does not. `test/leaving.js` shows it.

## Known limits

- Some heavy pages (reddit.com) take well over 1 GB and crash; the Page comes back with `goto()`.

## Not there

- The user's own Chrome sign-ins: each site is signed in to once, here.
- Browser profiles, video and audio, extensions.
- Any disguise. Blood names itself to sites, and some will refuse it.

## Tests

```sh
cd lite && npm test                              # needs a blood-browser
node bin/blood-lite.mjs nodejs test/parity.js    # 19 jobs, 5 times each; also runs under ego-browser
```
