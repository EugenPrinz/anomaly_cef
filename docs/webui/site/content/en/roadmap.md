---
title: Roadmap
description: Directions of the webui project for S.T.A.L.K.E.R. Anomaly - work after the open beta, future addon features, ideas under consideration.
lead: This section lists planned features that are not implemented yet. No dates are set, and the order of work may change.
---

::: plan These features are not available yet
Do not rely on them when developing addons. After a feature is implemented, its description is moved to the corresponding section of the documentation.
:::

## After the open beta

The open beta is released without the following, and the work continues after the release:

| Area | Scope |
|---|---|
| Security | Moving Chromium to a separate process with the Windows system sandbox enabled. Page processes currently run with the rights of the current user |
| Item windows | Web versions of looting, trading, repair and upgrades, and the workshop, as well as further work on the inventory |
| Auxiliary windows | Web versions of confirmation dialogs, the sleep menu, radial menus, the companion inventory and new game creation |
| HUD | Web versions of the minimap and the news feed |

## Features for addons

| Feature | Purpose |
|---|---|
| Watching values (`game.watch`) | Notifies a page when the result of an SDK function changes, without polling |
| Game time timers | Delayed actions that are stored in the saved game |
| Shared storage | Addon data available in all saved games |
| Model preview (`ui.preview3d`) | Displays a 3D model in any page element, not only in the item grid |
| Clipboard | Copying and pasting text, for example an equipment set |
| Multimedia | Video and animated backgrounds, views from surveillance cameras and a drone, photography through binoculars |
| Mini-games | Lock picking, terminal hacking, gambling |
| Accessibility | A colour scheme for players with colour vision deficiency |
| Addon isolation | A separate address for each addon, which prevents access to the data and code of other addons |

## Under consideration

No decision has been made on the following features:

- Displaying the PDA map on a phone in the home network. The feature requires an open network port, so it is possible only when explicitly enabled by the player, with an access key and without the right to change data.
- Game mechanics in JavaScript that work without an open page.
- An interface scale setting for 4K screens.
