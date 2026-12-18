# dialogs_web — the talk with an NPC as a web window

An addon that replaces the native talk window (`CUITalkWnd` / `talk_16.xml`) with a page of the kit. Window id
`talk` (`[windows] talk = talk.html`). **No Lua of its own.**

## What the player gets

- the native frame (`ui_inGame2_dialog_main_window`, same place and size as `talk_16.xml`, scaled to 1080);
- the NPC card on the left: portrait, name, faction, rank, reputation, attitude (friend / neutral / enemy);
- the conversation of this talk: scrollable, names in the game's colors (NPC `ui_7`, player `ui_lime`), the words a bit
  larger and with more line spacing than the native font, game markup (`%c[...]`, `\n`) kept; iconed messages
  (`give_talk_message2`, the items/money given in a talk) with their icon; a "new phrases ↓" mark when the player
  scrolled up to read;
- the answers, numbered like the native "1." … "0.";
- the buttons: Trade (or Upgrade for a mechanic) with the sprint-toggle key, Leave with the use key.

Keys as in the native window: `1`…`9`, `0` — that answer; arrows + Enter; the use key (`kUSE`) and Esc — leave when
the talk can be left, else the "goodbye" answer (the native accelerators of a finalizer); `kSPRINT_TOGGLE` — trade /
upgrade. Mouse: click an answer. A selected answer locks the list until the engine's update (its double-click guard).

## How it works

The talk stays the game's own: `CUITalkWnd` is still the controller (dialog XML, preconditions and actions, info
portions, sounds, the camera turn, the NPC's head, the PDA news registry). In web mode the engine does not draw the
native view and keeps a mirror of the talk for Lua; the page only shows it and selects:

| SDK (kit, `scripts\webui_kit_api.script`) | engine (core, `webui.*`) |
|---|---|
| `talk.state(from_n)` → `{ open, npc, actor, mode, seq, log: [{ n, who: actor\|npc\|icon, name, text, caption?, texture? }], questions: [{ id, text, num, final }], trade, upgrade, can_break, osoznanie, covered }` | `webui.talk_state(from_n)` (JSON) |
| `talk.ask(id)`, `talk.trade()`, `talk.upgrade()`, `talk.close()` — only the view the engine opened as the talk window | `webui.talk_ask/trade/upgrade/close` |
| event `talk` `{ kind: open\|update\|covered\|uncovered\|close, seq, state }` (the change since this page's last event) | `on_webui_event("", "talk", "<kind> <seq>")` |
| `game_object.character_name / character_community / character_icon / character_rank / rank_name / reputation_name / relation / goodwill / is_trader` | — (existing Lua) |

Trade and upgrade from the talk open their windows (native or web) over the talk; the engine hides the talk view while
something covers it and shows it again after (`covered` / `uncovered`). The phrases other addons put into the talk
(`[dialog]` of an addon.ltx, e.g. the barter) are ordinary dialog phrases: they show and work here as in the native
window.

## Native back

`webui_window talk native` (or `webui_mode native`, or `webui_addon dialogs_web off`) — the next talk opens the native
window. The choice is made when a talk starts. If the page fails to load, the engine draws the native view for the
rest of that talk.

## What needed the engine / the SDK (asked from the core and the kit sessions)

- **engine (core):** routing at `CUITalkWnd::Show` (`webui::route("talk")`, view `talk`), not drawing the native
  view in web mode while still feeding it (news registry, `ui_talk_show/hide`), the mirror model (log incl. the NPC's
  start phrase and iconed messages, questions, flags), `webui.talk_state/ask/trade/upgrade/close`, the `talk` event,
  hiding the view while trade/upgrade covers the talk, Esc = native `kQUIT`, the native fallback on a load error.
  Spec: notes `dialogs_web_requests.md` (section A).
- **SDK (kit):** `talk.*` functions and the `talk` event (writes only for the talk view, no question), `rank_name`,
  `reputation_name`, the sample talk in `kit\js\mock.js`.

## In a browser

`python mods\webui\gamedata\webui\kit\tools\preview_server.py --game <Anomaly> --port 8098`, then
`http://localhost:8098/addons/dialogs_web/talk.html` — the kit's mock plays a short talk with a trader.

## Files

`addon.ltx`, `talk.html`, `talk.js`, `talk.css`, `README.md`.
