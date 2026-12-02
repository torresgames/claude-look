# Claude Look — Hermes Desktop plugin

A Claude-desktop-style look for Hermes Desktop, plus a Session panel and a plan-usage ring.
Forked from [aliilhami/hermes-claude-code-theme](https://github.com/aliilhami/hermes-claude-code-theme) (MIT).

**Uses no tokens.** It only changes the interface: no tools, prompts or model calls. Plan limits
come from Hermes' own `/usage`, which asks the `claude` CLI without sending a message.

![Claude Look: serif greeting, Session panel and plan-usage popover](assets/screenshot.png)

## Install

```bash
git clone https://github.com/torresgames/claude-look ~/.hermes/desktop-plugins/claude-look
```

Then enable it in **Settings → Plugins → Claude Look** (and keep `claude-code-theme` off).

## What it adds

| Feature | Where | Switch |
|---|---|---|
| Claude Look colour theme (flat neutral greys, sampled from Claude) | every screen | `theme` |
| Rounded message box, bubbles, menus, file viewer card | chat, menus | `skin` |
| Narrow centred chat column | chat | `narrow` |
| Serif greeting on empty chats (text editable) | empty chat | `greeting` |
| Replies as plain text, serif font | chat | `plainReplies`, `serif` |
| Roomier sidebar rows | sidebar | `sidebar` |
| Plan-usage ring + popover (5-hour / weekly limits) | beside model picker | `ring` |
| Session panel: Environment, Context, tokens, Connectors | top-right button | `panel` |

Change any of these in **Settings → Plugins → Claude Look**. No code needed.

## Staying working across Hermes updates

- **Lives outside the app.** This folder (`~/.hermes/desktop-plugins/claude-look/`) is never
  touched by Hermes updates.
- **Colours go through Hermes' theme system** (`THEMES_AREA`), so new or redesigned screens
  pick them up automatically.
- **Can't fail to load.** SDK pieces are read with fallbacks (`import * as SDK`), and every
  feature registers inside its own `guard()`. If an update removes something, only that feature
  turns off.
- **Styling hooks are named Hermes markers** (`data-slot`, `data-tour`). If one is renamed, that
  rule matches nothing and the detail reverts to Hermes' default. Nothing breaks.
- **Health check:** Settings → Plugins → Claude Look → *Health* lists which SDK features and
  screen hooks exist on your Hermes version, plus any feature that errored.

## Editing by hand

`plugin.js` is plain JavaScript loaded uncompiled. Hermes hot-reloads it on save.

- No JSX. Use `jsx()` / `jsxs()`. Only `@hermes/plugin-sdk`, `react` and `react/jsx-runtime`
  can be imported.
- Colours: `NEUTRAL_DARK` / `NEUTRAL_LIGHT` (the theme) and the `--ccl-*` variables at the top of `CSS`.
- Optional looks: `FEATURE_CSS`. Options and defaults: `DEFAULTS`. Settings rows: `FEATURES`.
- If a save breaks something, Hermes shows a toast with the error. Restore a copy from `backups/`.

## Notes

- Don't restart the Hermes gateway from a Claude Code terminal. It inherits `ANTHROPIC_BASE_URL`,
  and the Claude subscription provider then rejects every message.
- The original `claude-code-theme` plugin should stay off, so the two don't overlap.
