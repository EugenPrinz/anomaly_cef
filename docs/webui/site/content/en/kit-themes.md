---
title: Themes and textures
description: The appearance of the webui interface - CSS themes, --kit-* variables, built-in themes, game textures and icons on pages.
lead: Colours, sizes and fonts of the UI kit are CSS variables with the `--kit-` prefix. A theme changes the values of the variables and applies to all windows.
---

## Creating a theme {#start}

Specify the theme file in the manifest:

@same 1

Set the values of the variables:

@same 2

The full list of variables is in the file [`kit/css/tokens.css`](repo:mods/webui/gamedata/webui/kit/css/tokens.css).

## How themes are applied {#addon-themes}

The engine adds the themes of all enabled addons to each page after its own styles. The order is set by [addon priorities](wiki:manifest#order): a theme loaded later takes precedence. Paths to fonts and images are relative to the theme file.

It is recommended to change variables and not internal classes of pages: class names may change in new versions.

To turn off themes on a particular page, add this element to it:

@same 3

## Built-in themes {#builtin}

| Theme | Description |
|---|---|
| `pda` | The green palette of the PDA screen |
| `contrast` | Increased contrast and large text |
| `compact` | Reduced sizes, animation turned off. Can be combined with other themes |

A page applies a theme with `kit.theme.use('pda')` and changes individual variables with `kit.theme.set({ '--kit-accent': '#4fb3b0' })`.

## Variables {#design}

| Group | Examples |
|---|---|
| Surfaces | `--kit-bg`, `--kit-bg-2`, `--kit-bg-overlay` |
| Accent and states | `--kit-accent`, `--kit-good`, `--kit-warn`, `--kit-bad`, `--kit-info` |
| Item categories | `--kit-cat-weapon` and others |
| Fonts | `--kit-font`, `--kit-fs` |
| Sizes | `--kit-control-h`, `--kit-row-h`, `--kit-cell`, `--kit-radius` |
| Animation | `--kit-anim`. The value `0s` turns animation off |

A variable set on an element applies only inside it. For example, `style="--kit-cell: 56px"` changes the cell size of one grid.

## Design recommendations {#layout}

- A page that covers the whole screen is always 1080 CSS pixels high. Sizes correspond to 1080p and are scaled automatically.
- Areas without a background are transparent, and the game is visible through them.
- Animate small elements and only the `transform` and `opacity` properties. Repainting large areas reduces the frame rate.
- Avoid the `backdrop-filter` property, large shadows on animated elements and endless animations.

## Game textures and icons {#game-textures}

Pages can use game textures, including those from `.db` archives and Mod Organizer 2 mods. The engine converts them to PNG:

| Address | Content |
|---|---|
| `/tex/<file>.png` | A whole texture. The address `/tex/ui/ui_common.png` corresponds to the file `textures\ui\ui_common.dds` |
| `/tex-region/<id>.png` | A named atlas region from `configs\ui\textures_descr\*.xml` |
| `/tex-regions.json` | A list of named regions with their coordinates |
| `/icon/<section>.png` | The item icon used in the inventory |

The results are kept in memory until `webui_reload` is run. An atlas region can be set as the background of an element with the `data-tex="<id>"` attribute.

Fonts of the game interface are stored as bitmap textures and cannot be used in CSS. The UI kit uses similar system fonts.

## Component textures {#skin}

In the game, components of the UI kit are displayed with the textures of the original interface. If the textures are not available, for example in a browser preview, a simplified appearance is used.

| Component | Atlas region |
|---|---|
| Window | `ui_inGame2_demo_player_info_window` |
| Panel, card | `ui_icons_PDA_dialog_frame` |
| List, multi-line field, grid | `ui_inGame2_listbox` |
| Tooltip, menu | `ui_icons_PDA_tooltips` |
| Dialog | `ui_inGame2_message_box` |
| Button | `ui_button_ordinary_{e,h,t,d}` |
| Primary button | `ui_inGame2_Mp_bigbuttone_{e,h,t,d}` |
| Tab | `ui_button_tablist_{e,h,t,d}` |
| Input field, select | `ui_inGame2_edit_box_1`, `ui_cb_button_{e,h}` |
| Checkbox | `ui_checker_{e,h,t,d}` |
| Progress indicator | `ui_inGame2_inventory_status_bar` |
| Scroll bar | `ui_scroll_box_back`, `ui_scroll_back_back` |

The suffixes denote states: `e` is normal, `h` is hovered, `t` is pressed or selected, `d` is disabled.

The texture of a component can be replaced when the page is initialized. The value `null` returns the component to the simplified appearance, and the parameter `skin: false` turns textures off completely:

@same 4
