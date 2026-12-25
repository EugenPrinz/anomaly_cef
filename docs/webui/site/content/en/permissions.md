---
title: Permissions and security
description: Permissions of webui addons, the permission request, permanent restrictions, protection measures and their limits.
lead: By default an addon can only read game data. Other capabilities are declared in the manifest, and for potentially dangerous actions the game asks the player for consent.
---

## Permission model

1. An addon declares the permissions it needs in the manifest: `permissions = storage, money.write`.
2. Ordinary permissions take effect at once. Dangerous permissions require the player's confirmation.
3. On the first call of a function with a dangerous permission, the game shows a request. The page waits for the answer.
4. The player can change the decision in the addon list or with the `webui_permission` command.

A permission that is not declared in the manifest cannot be granted: the call fails with the `E_PERMISSION` error without a request.

## List of permissions {#table}

@sdk-permissions

## The permission request {#question}

@fig consent-en.webp "The request is displayed by the game. A page of an addon can neither create it nor answer it"

| Answer | Effect |
|---|---|
| "Always allow" | The permission is granted and the decision is saved |
| "Only now" | The current call is allowed |
| "Deny", the `Esc` key or no answer within a minute | The call is rejected. The request is not shown again until the game restarts |

The buttons become active 0.7 seconds after the request appears, to prevent accidental confirmation. Network access follows a [stricter procedure](wiki:network#question).

On the page, a refusal is handled as an ordinary error:

```js
try {
	await game.actor.give_money(100);
} catch (e) {
	if (e.code === 'E_PERMISSION') toast('The reward is not available without permission');
	else throw e;
}
```

Permissions can be changed manually with the `webui_permission <addon> <permission> on|session|off|ask|default` command. The value `session` is valid until the game exits.

## Permanent restrictions {#never}

The following actions are not available to pages, whatever permissions they have:

- running code inside `<script>` elements and handlers such as `onclick="..."`, as well as `eval` and `new Function`;
- accessing files on the computer and `file://` addresses, downloading files, opening new windows, using WebRTC;
- accessing sites that are not listed in the manifest or not allowed by the player;
- accessing the game from nested frames and third-party sites;
- sending messages larger than 1 MB and making more than 120 SDK calls a second. Lower limits apply to operations with money, items and time;
- running strings as Lua code. A function name is used only to look it up in the list of allowed functions.

WebAssembly and Web Workers are supported.

## Limits of the protection {#open}

::: warn Permissions apply only to addon pages
Lua scripts of mods are not restricted by permissions. As in any Anomaly mod, they have access to everything the game can do.
:::

Take the following limitations into account when installing and developing addons:

- Chromium processes run without a system sandbox. A vulnerability in the browser could give access with the rights of the current user, so external content is not loaded without the player's consent. The sandbox is part of the [roadmap](wiki:roadmap).
- A module that extends another page shares its JavaScript environment. Isolation of modules from each other is not supported.
- `localStorage` and IndexedDB are shared by all addons. Store addon data with `game.storage`: the engine keeps it separately for each addon.

## Protection measures {#measures}

| Measure | Implementation |
|---|---|
| Restricted access to the game | The `window.webui` object is available only to the main document at `https://webui.local/`. The source of each message is checked again in the game process |
| Sender identification | The addon is identified by the address from which the document was loaded. A page cannot change it |
| Navigation control | A page cannot navigate to an external address or to a page of another addon |
| Request filtering | Allowed are `webui.local`, `data:`, `blob:` and the domains listed by the addon, if the player has granted the `network` permission. The rules also apply to workers and redirects |
| Content Security Policy | Applied to each response. Blocks inline and external scripts, objects and form submission |
| Validation of SDK calls | Argument types and ranges, the existence of sections and objects, and the call rate are checked |
| Protection of the permission request | The request is displayed on a separate page of the game. Pages and themes of addons do not affect it |
| Restricted debugging | DevTools are available only with the `-dbg` switch. The remote debugging port is always closed |
| Call log | With the `-dbg` switch, each SDK call is written to the log together with the addon and the result |
