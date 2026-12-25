---
title: Network
description: Internet access for webui addons - the hosts, embeds and sites keys, the consent request, game.net functions.
lead: Network access is closed until the player allows it. An addon lists its sites in the manifest and can access only those sites.
---

@since net.site_open

## Types of access

| Manifest key | Capability |
|---|---|
| `hosts = api.example.com` | Data requests with `fetch` to the given domain and its subdomains over HTTPS |
| `embeds = youtube` | The YouTube player in a frame on a page of the addon |
| `sites = youtube, google` | A whole site displayed in a separate layer over the page |

All of them require the `network` permission:

@same 1

The `hosts` key accepts up to 8 domains. IP addresses, `localhost` and names without a dot are not allowed.

## The consent request {#question}

@fig consent-net-en.webp "The request lists the sites and the consequences. The allowing buttons become active after 5 seconds"

- "Always allow" is available after the player confirms trust in the addon. The decision is saved together with the list of sites: if the list changes, the request appears again.
- "Until I quit the game" is valid for the current session and is not saved.
- The `webui_network 0` command turns off the network for all addons.

## Requesting access from code

```js
if (await game.net.state() !== 'on') {
	await game.net.request();   // a refusal is an E_PERMISSION error
}
const r = await fetch('https://api.example.com/news.json');
const news = await r.json();
```

The `game.net.state()` function returns `on`, `ask`, `off` or `undeclared`. Request access in response to an action of the player, such as pressing a button, and not when a window opens: this way the purpose of the request is clear from the context.

The server must allow cross-origin requests (CORS). Otherwise `fetch` fails, as in any browser.

## YouTube player

@same 3

Only addresses of the form `youtube-nocookie.com/embed/` are allowed in the frame.

## A whole site {#sites}

```js
const box = el.getBoundingClientRect();
await game.net.site_open('youtube', 'stalker anomaly', box.left, box.top, box.width, box.height);

kit.bridge.on('webui.site', (m) => {
	if (m.url) title.value = m.title;             // also loading, back, forward
	if (m.blocked) toast('This site is not allowed');
	if (m.error) showStub('error');               // the page failed to load
	if (m.closed) showStub(m.closed);             // 'permission', 'crash' or 'other'
});

await game.net.site_go('back');                   // back, forward, reload, stop, home
await game.net.site_close();
```

The second argument of `site_open` is a search query. An empty string opens the home page of the site, and a value of the form `v=<id>` opens a YouTube video.

The site is displayed in a separate browser over the given area. It has no access to the game or the page of the addon, signing in to accounts is disabled, and cookies are stored separately.

The page of the addon controls the site layer with the following functions:

| Function | Use |
|---|---|
| `game.net.site_rect` | Updates the position when the page is resized or scrolled |
| `game.net.site_show(false)` | Hides the site temporarily, for example when a menu opens over it. Playback is paused |
| `game.net.site_close` | Closes the site |

One site can be open on a page. If a module of another addon opens a new one, the previous site is closed with the reason `other`.

A complete example is the [YouTube and Google](wiki:addons#youtube) addon. The functions are described in the [reference](wiki:sdk-reference#ns-net).
