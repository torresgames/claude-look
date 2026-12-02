import { useCallback, useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'
import * as SDK from '@hermes/plugin-sdk'
// ─────────────────────────────────────────────────────────────────────────────────────────────
// UPDATE SAFETY: everything from the SDK is read off one namespace with a fallback. A named import
// of something a future Hermes renames would stop the WHOLE plugin from loading; this way only the
// feature that needs it switches off (and Settings → Plugins → Claude Look → Health shows which).
// ─────────────────────────────────────────────────────────────────────────────────────────────
const host = SDK.host
const atom = SDK.atom
const useValue = SDK.useValue
const Popover = SDK.Popover, PopoverContent = SDK.PopoverContent, PopoverTrigger = SDK.PopoverTrigger
const Input = SDK.Input || 'input'
const COMPOSER_ACTIONS = (SDK.COMPOSER_AREAS && SDK.COMPOSER_AREAS.actions) || 'composer.actions'
const STATUSBAR_RIGHT = (SDK.STATUSBAR_AREAS && SDK.STATUSBAR_AREAS.right) || 'statusBar.right'
const TITLEBAR_RIGHT = (SDK.TITLEBAR_AREAS && SDK.TITLEBAR_AREAS.right) || 'titleBar.right'
const THEMES_AREA = SDK.THEMES_AREA || 'themes'
const setAccentOverride = typeof SDK.setAccentOverride === 'function' ? SDK.setAccentOverride : () => {}
const useTheme = typeof SDK.useTheme === 'function' ? SDK.useTheme : () => ({})
const HAS = {
  popover: !!(Popover && PopoverContent && PopoverTrigger),
  themes: typeof SDK.useTheme === 'function',
  panes: !!(host && typeof host.revealPane === 'function'),
  slashUsage: !!(host && typeof host.request === 'function'),
  toolsets: !!(host && host.toolsets && typeof host.toolsets.list === 'function'),
  skills: !!(host && host.skills && typeof host.skills.list === 'function')
}
// Switch from the SDK when present, else a plain checkbox with the same props.
const Switch = SDK.Switch || (({ checked, onCheckedChange }) =>
  jsx('input', { type: 'checkbox', checked: !!checked, onChange: e => onCheckedChange && onCheckedChange(e.target.checked) }))
// Errors caught per feature (shown under Health); a failing feature never takes the others down.
const $errors = atom({})
function guard(name, fn) {
  try { return fn() } catch (e) {
    $errors.set({ ...$errors.get(), [name]: String((e && e.message) || e) })
    console.warn('[claude-look] ' + name + ' disabled:', e)
    return undefined
  }
}
// Claude Look: a fork of aliilhami/hermes-claude-code-theme (MIT) restyled toward the Claude
// desktop app, plus a right-hand "Session" panel (environment, context, connectors).
// UI only: it adds no tools, prompts or model calls, so it does not change token use.

// Claude Code Theme: a Claude Code-inspired look for Hermes Desktop. CSS + SDK slots only.
const STYLE_ID = 'claude-look-css'

const CSS = `
/* Palette: light and dark palettes */
:root {
  --ccl-bg: #f9f9f8; --ccl-side: #f2f2f0; --ccl-panel: #f9f9f8; --ccl-card: #ffffff; --ccl-subtle: #f0f0ee; --ccl-hover: #eaeae8;
  --ccl-bubble: #ececea; --ccl-row-active: #e6e6e3; --ccl-row-open: #eeeeec;
  --ccl-border: #e3e3e0; --ccl-border-strong: #d2d2ce; --ccl-divider: #ebebe8;
  --ccl-text: #1f1f1f; --ccl-code: #1f2328; --ccl-muted: #6b6b6b; --ccl-icon: #5c5c5c;
  --ccl-check: var(--ccl-text); --ccl-selection: #dcdcd8;
  --ccl-accent: #3d3d3d; --ccl-send-bg: #c96442; --ccl-send-fg: #ffffff;
  --ccl-shadow: rgba(0,0,0,0.07); --ccl-shadow-sm: rgba(0,0,0,0.05); --ccl-shadow-xs: rgba(0,0,0,0.035);
  --ccl-serif: ui-serif, 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
}
:root.dark {
  --ccl-bg: #181818; --ccl-side: #1f1f1f; --ccl-panel: #181818; --ccl-card: #303030; --ccl-subtle: #232323; --ccl-hover: #2a2a2a;
  --ccl-bubble: #2c2c2c; --ccl-row-active: #2c2c2c; --ccl-row-open: #262626;
  --ccl-border: #2e2e2e; --ccl-border-strong: #3d3d3d; --ccl-divider: #262626;
  --ccl-text: #ececec; --ccl-code: #e6edf3; --ccl-muted: #9b9b9b; --ccl-icon: #a8a8a8;
  --ccl-selection: #3d3d3d;
  --ccl-accent: #bdbdbd; --ccl-send-bg: #c96442; --ccl-send-fg: #ffffff;
  --ccl-shadow: rgba(0,0,0,0.4); --ccl-shadow-sm: rgba(0,0,0,0.3); --ccl-shadow-xs: rgba(0,0,0,0.2);
}
/* One surface colour everywhere */
:root, .dark {
  --ui-chat-surface-background: var(--ccl-bg) !important;
  --ui-sidebar-surface-background: var(--ccl-side) !important;
  --dt-background: var(--ccl-bg) !important;
}
/* Hide the statue chat backdrop regardless of the Appearance toggle */
img[src*='filler-bg0'] {
  display: none !important;
}
/* Side-panel file viewer. The whole ZONE (tab strip + editor) is the card;
   [data-tree-group] wraps both. Only zones holding a file viewer qualify. */
[data-tree-group]:has(aside :is(.cm-editor, .preview-source-code, [data-preview-markdown])) {
  background: var(--ccl-card) !important;
  border: 1px solid var(--ccl-border) !important;
  border-radius: 16px !important;
  box-shadow: 0 2px 12px var(--ccl-shadow) !important;
  margin: 6px 12px 8px 4px !important;
  overflow: hidden !important;
}
[data-tree-group]:has(aside :is(.cm-editor, .preview-source-code, [data-preview-markdown])) :is([data-zone-tabstrip], [data-panel-header], [data-zone-body], aside) {
  background: var(--ccl-card) !important;
}
/* The inner editor goes flat: no second card inside the first. */
aside:is(:has(.cm-editor), :has(.preview-source-code), :has([data-preview-markdown])) {
  background: var(--ccl-card) !important;
  border: 0 !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  margin: 0 !important;
}
aside:is(:has(.cm-editor), :has(.preview-source-code), :has([data-preview-markdown])) .border-b {
  border-bottom-color: var(--ccl-divider) !important;
}
aside .bg-background,
aside .cm-editor,
aside .cm-editor .cm-gutters,
aside .cm-scroller,
aside .preview-source-code,
aside .preview-source-code pre,
aside [data-preview-markdown] {
  background: var(--ccl-card) !important;
}
aside .cm-editor .cm-gutters {
  border-right: 0 !important;
  color: var(--ccl-muted) !important;
}
aside .cm-editor .cm-content,
aside .preview-source-code {
  font-family: 'SF Mono', Menlo, Monaco, Consolas, monospace !important;
}
aside .cm-editor .cm-content { color: var(--ccl-code) !important; caret-color: var(--ccl-code) !important; }
aside .cm-editor .cm-cursor { border-left-color: var(--ccl-code) !important; }
aside .cm-editor .cm-activeLine,
aside .cm-editor .cm-activeLineGutter {
  background: var(--ccl-subtle) !important;
}
aside .cm-editor .cm-selectionBackground,
aside .cm-editor.cm-focused .cm-selectionBackground {
  background: var(--ccl-selection) !important;
}
/* Left sidebar: selected row + icon colours */
:root, .dark {
  --ui-row-active-background: var(--ccl-row-active) !important;
  --ui-row-open-background: var(--ccl-row-open) !important;
}
[data-tour='sessions-sidebar'] :is(.bg-\\(--ui-row-active-background\\), .bg-\\(--ui-row-open-background\\)) {
  border-radius: 6px !important;
}
[data-tour='sessions-sidebar'] .bg-\\(--ui-row-active-background\\) {
  color: var(--ccl-text) !important;
}
[data-tour='sessions-sidebar'] button:not([data-row-actions] button) svg {
  color: var(--ccl-icon) !important;
}
/* Working-session arc: same corners as the selected row */
.arc-border.arc-row, :root.dark .arc-border.arc-row {
  --arc-radius: 6px !important;
}
[data-tour='sessions-sidebar'] [data-working='true'],
.arc-border.arc-row { border-radius: 6px !important; }
/* Dropdown menus (filter/sort etc.): white rounded popover */
:is([data-slot='dropdown-menu-content'], [data-slot='dropdown-menu-sub-content'], [role='menu'][data-radix-menu-content]) {
  background: var(--ccl-card) !important;
  border: 1px solid var(--ccl-border) !important;
  border-radius: 12px !important;
  box-shadow: 0 2px 4px var(--ccl-shadow-sm), 0 6px 16px var(--ccl-shadow) !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  padding: 4px !important;
  min-width: 200px !important;
}
:is([data-slot='dropdown-menu-item'], [data-slot='dropdown-menu-checkbox-item'], [data-slot='dropdown-menu-radio-item'], [data-slot='dropdown-menu-sub-trigger']) {
  border-radius: 8px !important;
  min-height: 28px !important;
  padding-inline: 8px !important;
  font-size: 13px !important;
  color: var(--ccl-text) !important;
}
:is([data-slot='dropdown-menu-item'], [data-slot='dropdown-menu-checkbox-item'], [data-slot='dropdown-menu-radio-item'], [data-slot='dropdown-menu-sub-trigger']):is([data-highlighted], [data-state='open']) {
  background: var(--ccl-hover) !important;
  color: var(--ccl-text) !important;
}
[role='menu'] :is([data-slot='dropdown-menu-item'], [data-slot='dropdown-menu-sub-trigger']) svg { color: var(--ccl-muted) !important; }
[role='menu'] :is([data-slot='dropdown-menu-checkbox-item'], [data-slot='dropdown-menu-radio-item']) [data-state='checked'] svg,
[role='menu'] [data-state='checked'] > span svg { color: var(--ccl-check) !important; }
[data-slot='dropdown-menu-label'] {
  color: var(--ccl-muted) !important;
  font-size: 12px !important;
  font-weight: 500 !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  padding: 6px 8px 2px !important;
}
[data-slot='dropdown-menu-separator'] {
  background: var(--ccl-divider) !important;
  margin: 4px 6px !important;
  height: 1px !important;
}
/* User message: right-aligned, fit-content, soft grey, no border */
[data-slot='aui_user-message-root'] {
  align-items: flex-end !important;
}
[data-slot='aui_user-message-root'] .composer-human-message {
  width: fit-content !important;
  max-width: min(85%, 640px) !important;
  margin-left: auto !important;
  background: var(--ccl-bubble) !important;
  border: 0 !important;
  border-radius: 12px !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  padding: 10px 18px !important;
  color: var(--ccl-text) !important;
}
[data-slot='aui_user-message-root'] .composer-human-message::before,
[data-slot='aui_user-message-root'] .composer-human-message::after {
  display: none !important;
}

/* Composer: style ONLY the inner surface (root wrapper stays untouched,
   otherwise you get two borders). White, one pale border, soft halo. */
[data-slot='composer-root'] {
  --composer-fill: var(--ccl-card) !important;
}
[data-slot='composer-surface'] {
  background: var(--ccl-card) !important;
  border: 1px solid var(--ccl-border) !important;
  border-radius: 20px !important;
  box-shadow: 0 1px 3px var(--ccl-shadow-xs), 0 6px 20px var(--ccl-shadow-xs) !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  outline: none !important;
}
[data-slot='composer-surface']:focus-within {
  border-color: var(--ccl-border-strong) !important;
}
[data-slot='composer-surface'] button[type='submit'] {
  background: var(--ccl-send-bg) !important;
  color: var(--ccl-send-fg) !important;
  border-radius: 10px !important;
}

/* Session panel */
:root, .dark {
  --context-usage-conversation: #4a8cf7 !important;  /* Messages — blue */
  --context-usage-mcp: #e07a4f !important;           /* MCP tools — orange */
  --context-usage-tools: #3fb68b !important;         /* System tools — green */
  --context-usage-system: #8f8f8f !important;        /* System prompt — grey */
  --context-usage-skills: #a3a3a3 !important;
  --context-usage-memory: #b8b8b8 !important;
  --context-usage-rules: #7a7a7a !important;
  --context-usage-subagents: #9b7bf0 !important;     /* Subagents — purple */
}
.ccl-stack { display: flex; height: 6px; border-radius: 3px; overflow: hidden; background: var(--ccl-subtle); gap: 1px; }
.ccl-stack > span { display: block; height: 100%; min-width: 2px; }
.ccl-legend { display: grid; gap: 2px; }
.ccl-leg { display: flex; align-items: center; gap: 10px; min-height: 26px; }
.ccl-leg .ccl-sw { width: 10px; height: 10px; border-radius: 2.5px; flex: none; }
.ccl-leg .ccl-lbl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ccl-muted); }
.ccl-leg .ccl-val { color: var(--ccl-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ccl-leg .ccl-pct { min-width: 46px; text-align: right; color: var(--ccl-text); }
.ccl-panel { height: 100%; overflow-y: auto; padding: 16px 18px 24px; color: var(--ccl-text); font-size: 14px; background: var(--ccl-panel); border-left: 1px solid var(--ccl-divider); }
.ccl-sec { padding: 6px 0 14px; border-bottom: 1px solid var(--ccl-divider); margin-bottom: 12px; }
.ccl-sec:last-child { border-bottom: 0; }
.ccl-h { font-size: 14px; font-weight: 500; margin: 4px 0 10px; }
.ccl-row { display: flex; align-items: center; gap: 10px; min-height: 30px; padding: 3px 6px; margin: 0 -6px; border-radius: 8px; width: calc(100% + 12px); background: none; border: 0; color: inherit; text-align: left; font: inherit; }
button.ccl-row { cursor: pointer; }
button.ccl-row:hover { background: var(--ccl-hover); }
.ccl-row .ccl-ic { width: 18px; display: grid; place-items: center; color: var(--ccl-icon); flex: none; }
.ccl-row .ccl-lbl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ccl-row .ccl-val { color: var(--ccl-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.ccl-dim { color: var(--ccl-muted); }
.ccl-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.ccl-badge { width: 20px; height: 20px; border-radius: 5px; display: grid; place-items: center; font-size: 11px; font-weight: 600; background: var(--ccl-subtle); color: var(--ccl-icon); flex: none; }
.ccl-more { background: none; border: 0; padding: 4px 0; color: var(--ccl-muted); cursor: pointer; font: inherit; }
.ccl-more:hover { color: var(--ccl-text); }
`

// Optional looks, each behind its own switch. They target named Hermes hooks (data-slot / data-tour);
// if an update renames one, that rule simply matches nothing — nothing breaks, the detail reverts.
const cssString = v => "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[\n\r]/g, ' ') + "'"
const FEATURE_CSS = {
  narrow: () => `:root { --composer-width: 48rem !important; }`,
  greeting: prefs => `
[data-slot='aui_intro'] .fit-text { display: none !important; }
[data-slot='aui_intro'] > div::before {
  content: ${cssString(prefs.greetingText || 'What can I help with?')};
  display: block; font-family: var(--ccl-serif);
  font-size: 2.4rem; line-height: 1.15; font-weight: 400; letter-spacing: -0.01em;
  color: var(--ccl-text); margin-bottom: 10px;
}
[data-slot='aui_intro'] p { color: var(--ccl-muted) !important; }`,
  plainReplies: () => `
[data-slot='aui_assistant-message-root'] { background: transparent !important; border: 0 !important; box-shadow: none !important; }
[data-slot='aui_assistant-message-content'] :is(h1, h2, h3) { font-weight: 600 !important; }
[data-slot='aui_assistant-message-content'] a { color: var(--ccl-text) !important; text-decoration: underline; text-underline-offset: 2px; }`,
  serif: () => `
[data-slot='aui_assistant-message-content'] :is(p, li, blockquote, h1, h2, h3, h4) {
  font-family: var(--ccl-serif) !important; font-size: 1.02rem; line-height: 1.65;
}`,
  sidebar: () => `
[data-tour='sessions-sidebar'] { font-size: 13.5px; }
[data-tour='sessions-sidebar'] :is(.bg-\\(--ui-row-active-background\\), .bg-\\(--ui-row-open-background\\)) { border-radius: 8px !important; }`
}
function buildCss(prefs) {
  // Skin off: keep the colour variables (top block) + panel styles, drop the shape overrides.
  const cut = CSS.indexOf('/* One surface colour everywhere */')
  let out = prefs.skin === false && cut > 0
    ? CSS.slice(0, cut) + CSS.slice(CSS.indexOf('/* Session panel */'))
    : CSS
  for (const [key, make] of Object.entries(FEATURE_CSS)) {
    if (prefs[key] !== false) out += '\n/* feature: ' + key + ' */' + guard('css:' + key, () => make(prefs)) 
  }
  return out
}
function apply() {
  let el = document.getElementById(STYLE_ID)
  if (!el) {
    el = document.createElement('style')
    el.id = STYLE_ID
    document.head.appendChild(el)
  }
  const paint = () => { el.textContent = buildCss($prefs.get()) }
  paint()
  const stop = typeof $prefs.listen === 'function' ? $prefs.listen(paint) : null
  return () => { stop && stop(); el.remove() }
}


// ── Context window + plan limits (context ring + popover) ──
const fmtK = n => n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n || 0)

function Bar({ pct, color }) {
  return jsx('div', { style: { height: 6, borderRadius: 3, background: 'var(--ccl-divider)', overflow: 'hidden' },
    children: jsx('div', { style: { width: Math.min(100, Math.max(0, pct)) + '%', height: '100%', background: color || 'var(--ccl-text)' } }) })
}

// ── Accent setting (per light/dark, stored per user) ──
// All user-editable options (Settings → Plugins → Claude Look). Stored per user by Hermes.
const DEFAULTS = {
  theme: true,          // use the Claude Look colour theme
  skin: true,           // rounded composer, bubbles, menus, sidebar rows
  narrow: true,         // narrower centred chat column
  greeting: true,       // serif greeting on an empty chat
  greetingText: 'What can I help with?',
  plainReplies: true,   // replies as plain text (no card)
  serif: true,          // serif font for replies
  sidebar: true,        // roomier sidebar rows
  ring: true,           // plan-usage ring beside the model picker
  panel: true,          // Session panel button (top right)
  accentEnabled: false, accentLight: '#3d3d3d', accentDark: '#bdbdbd'
}
const HEX = /^#[0-9a-f]{6}$/i
let store = null
const $prefs = atom(DEFAULTS)
function setPref(key, value) {
  const next = { ...$prefs.get(), [key]: value }
  $prefs.set(next)
  store && store.set('prefs', next)
}

function AccentSync() {
  const prefs = useValue($prefs)
  const { resolvedMode } = useTheme()
  useEffect(() => {
    const hex = resolvedMode === 'dark' ? prefs.accentDark : prefs.accentLight
    setAccentOverride(prefs.accentEnabled && HEX.test(hex) ? hex : null)
  }, [prefs, resolvedMode])
  return null
}

function ColorField({ label, prefKey }) {
  const prefs = useValue($prefs)
  const value = prefs[prefKey]
  return jsxs('label', { style: { display: 'flex', alignItems: 'center', gap: 10 }, children: [
    jsx('span', { style: { width: 120, fontSize: 13 }, children: label }),
    jsx('input', { type: 'color', value: HEX.test(value) ? value : '#000000', disabled: !prefs.accentEnabled,
      onChange: e => setPref(prefKey, e.target.value),
      style: { width: 32, height: 28, padding: 0, border: '1px solid var(--ccl-border)', borderRadius: 6, background: 'none' } }),
    jsx(Input, { value, disabled: !prefs.accentEnabled, style: { width: 110 },
      onChange: e => setPref(prefKey, e.target.value.trim()) })
  ] })
}

const FEATURES = [
  ['theme', 'Claude Look theme', 'Flat neutral colours on every screen (uses Hermes\' theme system).'],
  ['skin', 'Rounded composer, bubbles and menus', 'Claude-style shapes for the message box, your messages and dropdowns.'],
  ['narrow', 'Narrow chat column', 'Centre the conversation at a comfortable reading width.'],
  ['greeting', 'Greeting on empty chats', 'Replace the big wordmark with a serif greeting.'],
  ['plainReplies', 'Plain replies', 'Show replies as text on the page instead of a card.'],
  ['serif', 'Serif replies', 'Show assistant replies in a serif font.'],
  ['sidebar', 'Roomier sidebar', 'Slightly larger sidebar rows.'],
  ['ring', 'Plan usage ring', 'Circle beside the model picker with your plan limits.'],
  ['panel', 'Session panel', 'Top-right button for the Environment / Context / Connectors panel.']
]
function ToggleRow({ k, title, desc }) {
  const prefs = useValue($prefs)
  return jsxs('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }, children: [
    jsxs('div', { children: [
      jsx('div', { style: { fontSize: 14, fontWeight: 500 }, children: title }),
      jsx('div', { style: { fontSize: 12, color: 'var(--ccl-muted)' }, children: desc })] }),
    jsx(Switch, { checked: k === 'accentEnabled' ? !!prefs[k] : prefs[k] !== false, onCheckedChange: v => setPref(k, v) })] })
}
// Health: which SDK pieces this Hermes provides and which screen hooks exist right now.
// Pure local checks — no network, no model, no tokens.
const HOOKS = [
  ['Message box', "[data-slot='composer-surface']"],
  ['Replies', "[data-slot='aui_assistant-message-content']"],
  ['Your messages', "[data-slot='aui_user-message-root']"],
  ['Empty-chat greeting', "[data-slot='aui_intro']"],
  ['Sidebar', "[data-tour='sessions-sidebar']"]
]
function Health() {
  const errors = useValue($errors)
  const [tick, setTick] = useState(0)
  const mark = ok => jsx('span', { style: { color: ok ? '#3fb950' : 'var(--ccl-muted)', width: 16, display: 'inline-block' }, children: ok ? '✓' : '–' })
  const line = (ok, label, note) => jsxs('div', { style: { fontSize: 13, display: 'flex', gap: 6 }, children: [mark(ok), jsx('span', { children: label }),
    note ? jsx('span', { style: { color: 'var(--ccl-muted)' }, children: note }) : null] })
  return jsxs('div', { style: { display: 'grid', gap: 6, paddingTop: 8, borderTop: '1px solid var(--ccl-divider)' }, children: [
    jsxs('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }, children: [
      jsx('div', { style: { fontSize: 14, fontWeight: 500 }, children: 'Health' }),
      jsx('button', { type: 'button', onClick: () => setTick(tick + 1), style: { fontSize: 12, color: 'var(--ccl-muted)', background: 'none', border: 0, cursor: 'pointer', textDecoration: 'underline' }, children: 'Re-check' })] }),
    jsx('div', { style: { fontSize: 12, color: 'var(--ccl-muted)' }, children: 'After a Hermes update, anything missing here just falls back to Hermes\' default look.' }),
    line(HAS.themes, 'Theme system'), line(HAS.popover, 'Popovers (usage ring)'), line(HAS.panes, 'Docked panes (Session panel)'),
    line(HAS.slashUsage, 'Plan limits via /usage'), line(HAS.skills, 'Skills count'), line(HAS.toolsets, 'Connectors list'),
    ...HOOKS.map(([label, sel]) => line(!!document.querySelector(sel), label, document.querySelector(sel) ? '' : 'not on this screen')),
    ...Object.entries(errors).map(([k, v]) => line(false, 'Error in ' + k, v))
  ] }, tick)
}
function SettingsPage() {
  const prefs = useValue($prefs)
  return jsxs('div', { style: { display: 'grid', gap: 16, maxWidth: 560 }, children: [
    ...FEATURES.map(([k, title, desc]) => jsx(ToggleRow, { k, title, desc }, k)),
    jsxs('label', { style: { display: 'grid', gap: 6 }, children: [
      jsx('span', { style: { fontSize: 14, fontWeight: 500 }, children: 'Greeting text' }),
      jsx(Input, { value: prefs.greetingText || '', disabled: prefs.greeting === false, maxLength: 80,
        onChange: e => setPref('greetingText', e.target.value) })] }),
    jsx(ToggleRow, { k: 'accentEnabled', title: 'Custom accent colour', desc: 'Off: the theme\'s neutral accent.' }),
    jsx(ColorField, { label: 'Light mode', prefKey: 'accentLight' }),
    jsx(ColorField, { label: 'Dark mode', prefKey: 'accentDark' }),
    jsx(Health, {}),
    jsx('button', { type: 'button', onClick: () => { $prefs.set(DEFAULTS); store && store.set('prefs', DEFAULTS) },
      style: { justifySelf: 'start', fontSize: 12, color: 'var(--ccl-muted)', background: 'none', border: 0, cursor: 'pointer', textDecoration: 'underline' },
      children: 'Reset to defaults' })
  ] })
}

// ── Registered Hermes theme ──
// Painting through Hermes' own theme tokens (not per-screen CSS) means every surface — chat,
// Bots, Capabilities, settings, and screens added in future updates — picks these colours up.
const NEUTRAL_DARK = {
  background: '#181818', foreground: '#ececec', card: '#303030', cardForeground: '#ececec',
  muted: '#232323', mutedForeground: '#9b9b9b', popover: '#262626', popoverForeground: '#ececec',
  primary: '#ececec', primaryForeground: '#181818', secondary: '#2a2a2a', secondaryForeground: '#ececec',
  accent: '#2a2a2a', accentForeground: '#ececec', border: '#2e2e2e', input: '#303030',
  ring: '#5a5a5a', midground: '#8a8a8a', composerRing: '#3d3d3d',
  destructive: '#e5484d', destructiveForeground: '#ffffff',
  sidebarBackground: '#1f1f1f', sidebarBorder: '#262626', userBubble: '#2c2c2c', userBubbleBorder: '#2c2c2c'
}
const NEUTRAL_LIGHT = {
  background: '#f9f9f8', foreground: '#1f1f1f', card: '#ffffff', cardForeground: '#1f1f1f',
  muted: '#f0f0ee', mutedForeground: '#6b6b6b', popover: '#ffffff', popoverForeground: '#1f1f1f',
  primary: '#1f1f1f', primaryForeground: '#ffffff', secondary: '#ececea', secondaryForeground: '#1f1f1f',
  accent: '#ececea', accentForeground: '#1f1f1f', border: '#e3e3e0', input: '#e3e3e0',
  ring: '#a0a0a0', midground: '#6b6b6b', composerRing: '#d2d2ce',
  destructive: '#d93036', destructiveForeground: '#ffffff',
  sidebarBackground: '#f2f2f0', sidebarBorder: '#e6e6e3', userBubble: '#ececea', userBubbleBorder: '#ececea'
}
const THEME_NAME = 'claude-look'
const CLAUDE_LOOK_THEME = {
  name: THEME_NAME, label: 'Claude Look', description: 'Flat neutral greys in the style of the Claude desktop app',
  colors: NEUTRAL_LIGHT, darkColors: NEUTRAL_DARK
}
// Theme follows the "Claude Look theme" switch: on → select it (remembering the previous theme),
// off → restore the previous one. Picking another theme by hand afterwards is respected.
function ThemeSync() {
  const prefs = useValue($prefs)
  const t = useTheme()
  useEffect(() => {
    if (!store || typeof t.setTheme !== 'function') return
    const available = (t.availableThemes || []).some(x => x && x.name === THEME_NAME)
    const applied = store.get('themeApplied', false)
    if (prefs.theme !== false && !applied && available) {
      if (t.themeName && t.themeName !== THEME_NAME) store.set('themeBefore', t.themeName)
      t.setTheme(THEME_NAME); store.set('themeApplied', true)
    } else if (prefs.theme === false && applied) {
      if (t.themeName === THEME_NAME) t.setTheme(store.get('themeBefore', 'nous'))
      store.set('themeApplied', false)
    }
  }, [prefs.theme, t.availableThemes, t.themeName])
  return null
}
// Parse the plan-limit rows out of /usage's text. Handles both renderings Hermes uses:
//   "Session: 88% remaining (12% used) • resets in 3h"   and   "Session (5h)  ███░░  12% used  ·  resets in 3h"
function parseUsageOutput(text) {
  const rows = [], notes = []
  for (const raw of String(text || '').split('\n')) {
    const l = raw.replace(/\*\*/g, '').trim()
    if (!l) continue
    const m = l.match(/(\d+(?:\.\d+)?)%\s*used/i)
    if (m) {
      const label = l.split(/:\s|\s{2,}/)[0].replace(/^[^\w(]+/, '').trim()
      const r = l.match(/(?:•|·)\s*(.*)$/)
      rows.push({ label, pct: parseFloat(m[1]), reset: r ? r[1].replace(/^resets/i, 'Resets') : '' })
    } else if (/^Unavailable:/i.test(l)) notes.push(l)
  }
  let plan = ''
  const pm = String(text || '').match(/\b(Pro|Max(?:\s*\d+x)?|Team|Enterprise|Free)\b/i)
  if (pm) plan = pm[1].replace(/^\w/, c => c.toUpperCase())
  return { plan, rows, note: rows.length ? notes.join(' ') : (notes.join(' ') || 'No plan limits reported for this provider.') }
}
// "Resets in 1h 20m (2026-12-01 22:39 EST)" -> "Resets at 10:39 PM" (today) / "Resets Mon 12:00 PM"
function prettyReset(reset) {
  const m = String(reset || '').match(/\((\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})/)
  if (!m) return String(reset || '').replace(/\s*\(.*\)\s*$/, '')
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString()
    ? 'Resets at ' + time
    : 'Resets ' + d.toLocaleDateString([], { weekday: 'short' }) + ' ' + time
}

// ── Plan usage limits: shared store + Claude-style ring beside the model picker ──
const LIMITS_MIN_GAP_MS = 60000
const $limits = atom(null)
let limitsAt = 0, limitsSid = null, limitsInFlight = false
function refreshLimits(sid, force) {
  if (!sid || limitsInFlight) return
  if (!force && sid === limitsSid && Date.now() - limitsAt < LIMITS_MIN_GAP_MS) return
  limitsInFlight = true
  // Hermes' own /usage, answered by the gateway; for the Claude subscription provider the plan block
  // comes from Claude Code's get_usage probe — no Messages request, so no tokens.
  host.request('slash.exec', { session_id: sid, command: '/usage' })
    .then(r => $limits.set(parseUsageOutput(r && r.output)))
    .catch(() => $limits.set({ plan: '', rows: [], note: 'Could not fetch limits.' }))
    .finally(() => { limitsInFlight = false; limitsAt = Date.now(); limitsSid = sid })
}
const RING_BLUE = '#3b82f6'
function LimitRing({ pct }) {
  const r = 7, c = 2 * Math.PI * r, v = Math.min(100, Math.max(0, pct || 0))
  return jsxs('svg', { width: 18, height: 18, viewBox: '0 0 18 18', children: [
    jsx('circle', { cx: 9, cy: 9, r, fill: 'none', stroke: 'var(--ccl-border-strong)', strokeWidth: 2 }),
    jsx('circle', { cx: 9, cy: 9, r, fill: 'none', stroke: v > 90 ? '#e5484d' : RING_BLUE, strokeWidth: 2,
      strokeDasharray: c, strokeDashoffset: c * (1 - v / 100), strokeLinecap: 'round', transform: 'rotate(-90 9 9)' })
  ] })
}
function UsageRing({ ctx }) {
  const prefs = useValue($prefs)
  const sid = useValue(host.state.focusedSessionId)
  const busyMap = useValue(host.state.busyBySession)
  const busy = !!(sid && busyMap && busyMap[sid])
  const limits = useValue($limits)
  const [open, setOpen] = useState(false)
  useEffect(() => { if (sid && !busy) refreshLimits(sid, false) }, [sid, busy])
  useEffect(() => { if (open && sid) refreshLimits(sid, false) }, [open, sid])
  if (prefs.ring === false || !HAS.popover) return null
  const rows = (limits && limits.rows) || []
  const first = rows[0]
  const muted = { color: 'var(--ccl-muted)' }
  return jsxs(Popover, { open, onOpenChange: setOpen, children: [
    jsx(PopoverTrigger, { asChild: true, children: jsx('button', {
      type: 'button', title: first ? `${first.label}: ${Math.round(first.pct)}% used` : 'Plan usage limits',
      'aria-label': 'Plan usage limits', 'data-slot': 'ccl-usage-ring',
      style: { display: 'grid', placeItems: 'center', width: 28, height: 28, borderRadius: 8, border: 0, cursor: 'pointer',
        background: open ? 'var(--ccl-hover)' : 'transparent' },
      children: jsx(LimitRing, { pct: first ? first.pct : 0 }) }) }),
    jsx(PopoverContent, { side: 'top', align: 'end', sideOffset: 8, 'data-slot': 'ccl-usage-popover',
      style: { width: 560, maxWidth: '90vw', padding: '16px 18px 18px', background: 'var(--ccl-card)', border: '1px solid var(--ccl-border)',
        borderRadius: 16, boxShadow: '0 2px 4px var(--ccl-shadow-sm), 0 10px 30px var(--ccl-shadow)', color: 'var(--ccl-text)', fontSize: 14 },
      children: jsxs('div', { style: { display: 'grid', gap: 16 }, children: [
        jsxs('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }, children: [
          jsx('span', { style: muted, children: 'Plan usage limits' + (limits && limits.plan ? ' · ' + limits.plan : '') }),
          jsx('button', { type: 'button', onClick: () => ctx.os.openExternal('https://claude.ai/settings/usage'),
            style: { background: 'none', border: 0, color: 'var(--ccl-text)', cursor: 'pointer', font: 'inherit' }, children: 'See all →' })] }),
        !limits ? jsx('span', { style: muted, children: 'Loading…' }) : null,
        ...rows.map(r => jsxs('div', { style: { display: 'grid', gap: 8 }, children: [
          jsxs('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10 }, children: [
            jsx('span', { style: { flex: 1 }, children: r.label }),
            r.reset ? jsx('span', { style: muted, children: prettyReset(r.reset) }) : null,
            jsx('span', { style: { ...muted, minWidth: 36, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }, children: Math.round(r.pct) + '%' })] }),
          jsx(Bar, { pct: r.pct, color: r.pct > 90 ? '#e5484d' : RING_BLUE })] }, r.label)),
        limits && limits.note && !rows.length ? jsx('span', { style: muted, children: limits.note }) : null
      ] }) })
  ] })
}
// ── Session panel (right side, like Claude's details panel) ──
// Reads only what the app already has (state atoms, gateway RPC, local REST). No model calls.
function splitPath(p) {
  if (!p) return { name: '', parent: '' }
  const m = p.match(/^\/Users\/[^/]+/)
  const t = m ? '~' + p.slice(m[0].length) : p
  const parts = t.split('/').filter(Boolean)
  const name = parts.pop() || t
  return { name, parent: parts.join('/').replace(/^(?!~)/, t.startsWith('/') ? '/' : '') }
}
function Row({ icon, label, value, onClick, title, children }) {
  return jsxs(onClick ? 'button' : 'div', {
    type: onClick ? 'button' : undefined, className: 'ccl-row', onClick, title,
    children: [
      jsx('span', { className: 'ccl-ic', children: icon }),
      jsx('span', { className: 'ccl-lbl', children: label }),
      value != null ? jsx('span', { className: 'ccl-val', children: value }) : null,
      children || null
    ] })
}
function Dot({ on, title }) {
  return jsx('span', { className: 'ccl-dot', title, style: { background: on ? '#3fb950' : 'var(--ccl-muted)' } })
}
// Line icons (16px, stroke = currentColor) — like Claude's panel.
const ICON_PATHS = {
  computer: [['rect', { x: 2, y: 3, width: 12, height: 8, rx: 1.2 }], ['path', { d: 'M1 13.5h14' }]],
  folder: [['path', { d: 'M1.8 4.2a1 1 0 0 1 1-1h3.1l1.5 1.6h5.8a1 1 0 0 1 1 1v6.4a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z' }]],
  profile: [['circle', { cx: 8, cy: 5.6, r: 2.6 }], ['path', { d: 'M3 13.6c.7-2.4 2.7-3.6 5-3.6s4.3 1.2 5 3.6' }]],
  model: [['rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.5 }], ['path', { d: 'M6.5 1.8v2.2M9.5 1.8v2.2M6.5 12v2.2M9.5 12v2.2M1.8 6.5H4M1.8 9.5H4M12 6.5h2.2M12 9.5h2.2' }]],
  memory: [['path', { d: 'M8 3.2C6.6 1.9 4 2.6 4 4.8c-1.6.3-2.3 2.4-1 3.6-.8 1.6.4 3.5 2.2 3.3.5 1.5 2.1 1.8 2.8 1.1V3.2zM8 3.2c1.4-1.3 4-.6 4 1.6 1.6.3 2.3 2.4 1 3.6.8 1.6-.4 3.5-2.2 3.3-.5 1.5-2.1 1.8-2.8 1.1' }]],
  skills: [['path', { d: 'M8 1.8l1.5 4.2 4.3 1.5-4.3 1.5L8 13.2 6.5 9 2.2 7.5 6.5 6z' }]],
  settings: [['circle', { cx: 8, cy: 8, r: 2.2 }], ['path', { d: 'M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M3.5 12.5l1.3-1.3M11.2 4.8l1.3-1.3' }]],
  plus: [['path', { d: 'M8 3v10M3 8h10' }]],
  up: [['path', { d: 'M8 13V3M4 7l4-4 4 4' }]], down: [['path', { d: 'M8 3v10M4 9l4 4 4-4' }]],
  cache: [['path', { d: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3' }]], calls: [['path', { d: 'M5.5 2.5l-1 11M11.5 2.5l-1 11M2.5 6h11M2 10.5h11' }]],
  chevron: [['path', { d: 'M6 4l4 4-4 4' }]]
}
function Icon({ name, size = 16 }) {
  const parts = ICON_PATHS[name] || []
  return jsx('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3,
    strokeLinecap: 'round', strokeLinejoin: 'round', children: parts.map(([tag, attrs], i) => jsx(tag, attrs, i)) })
}
// Stable colour per connector name, for the letter badges.
function badgeColor(name) {
  let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360
  return `hsl(${h} 55% 42%)`
}
// Hermes' context breakdown (local token estimate per category — no model call). Throttled.
const BREAKDOWN_MIN_GAP_MS = 30000
function useBreakdown(sid, busy) {
  const [data, setData] = useState(null)
  const last = useRef({ sid: null, at: 0 })
  useEffect(() => {
    if (!sid || busy || !HAS.slashUsage) return
    const now = Date.now()
    if (last.current.sid === sid && now - last.current.at < BREAKDOWN_MIN_GAP_MS) return
    last.current = { sid, at: now }
    let live = true
    host.request('session.context_breakdown', { session_id: sid })
      .then(r => { if (live) setData(r || null) }, () => { if (live) setData(null) })
    return () => { live = false }
  }, [sid, busy])
  return data
}
function ContextBreakdown({ data, usage }) {
  const [openFiles, setOpenFiles] = useState(false)
  const max = (data && data.context_max) || (usage && usage.context_max) || 0
  const cats = ((data && data.categories) || []).filter(c => c && c.tokens > 0)
  const used = (data && data.context_used) || (usage && usage.context_used) || cats.reduce((a, c) => a + c.tokens, 0)
  if (!max) return jsx('div', { className: 'ccl-dim', children: 'Send a message to see context use.' })
  const pct = Math.min(100, (used / max) * 100)
  const share = t => (t / max) * 100
  const fmtPct = v => (v < 0.05 ? '0.0' : v.toFixed(1)) + '%'
  const free = Math.max(0, max - used)
  const files = (data && data.context_files) || []
  return jsxs('div', { style: { display: 'grid', gap: 10 }, children: [
    jsxs('div', { style: { display: 'flex', justifyContent: 'space-between' }, children: [
      jsx('span', { style: { fontSize: 14 }, children: Math.round(pct) + '% used' }),
      jsx('span', { className: 'ccl-dim', style: { fontVariantNumeric: 'tabular-nums' }, children: `${fmtK(used)} / ${fmtK(max)}` })] }),
    jsx('div', { className: 'ccl-stack', children: cats.length
      ? cats.map(c => jsx('span', { title: c.label, style: { width: share(c.tokens) + '%', background: c.color } }, c.id))
      : [jsx('span', { style: { width: pct + '%', background: 'var(--context-usage-conversation)' } }, 'u')] }),
    cats.length ? jsxs('div', { className: 'ccl-legend', children: [
      ...cats.map(c => jsxs('div', { className: 'ccl-leg', children: [
        jsx('span', { className: 'ccl-sw', style: { background: c.color } }),
        jsx('span', { className: 'ccl-lbl', children: c.label }),
        jsx('span', { className: 'ccl-val', children: fmtK(c.tokens) }),
        jsx('span', { className: 'ccl-val ccl-pct', children: fmtPct(share(c.tokens)) })] }, c.id)),
      jsxs('div', { className: 'ccl-leg', children: [
        jsx('span', { className: 'ccl-sw', style: { background: 'var(--ccl-subtle)' } }),
        jsx('span', { className: 'ccl-lbl', children: 'Free space' }),
        jsx('span', { className: 'ccl-val', children: fmtK(free) }),
        jsx('span', { className: 'ccl-val ccl-pct', children: fmtPct(share(free)) })] })] }) : null,
    files.length ? jsxs('div', { children: [
      jsxs('button', { type: 'button', className: 'ccl-row', onClick: () => setOpenFiles(v => !v), children: [
        jsx('span', { className: 'ccl-ic', style: { transform: openFiles ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }, children: jsx(Icon, { name: 'chevron', size: 12 }) }),
        jsx('span', { className: 'ccl-lbl', children: 'Context files' }),
        jsx('span', { className: 'ccl-val', children: String(files.length) })] }),
      openFiles ? jsx('div', { style: { paddingLeft: 28 }, children: files.map((f, i) => jsxs('div', { className: 'ccl-leg', title: f.path + (f.loaded ? '' : ' (' + f.status + ')'), children: [
        jsx('span', { className: 'ccl-lbl', style: { color: f.loaded ? 'inherit' : 'var(--ccl-muted)' }, children: f.label || f.path }),
        jsx('span', { className: 'ccl-val', children: fmtK(f.est_tokens) })] }, i)) }) : null] }) : null
  ] })
}
function SessionPanel({ ctx }) {
  const cwd = useValue(host.state.cwd)
  const gateway = useValue(host.state.gateway)
  const model = useValue(host.state.model)
  const appProfile = useValue(host.state.profile)
  const chatProfile = useValue(host.state.focusedSessionProfile)
  const usage = useValue(host.state.focusedUsage)
  const sid = useValue(host.state.focusedSessionId)
  const busyMap = useValue(host.state.busyBySession)
  const busy = !!(sid && busyMap && busyMap[sid])
  const profile = chatProfile || appProfile
  const [servers, setServers] = useState(null)
  const [skills, setSkills] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const breakdown = useBreakdown(sid, busy)

  const loadConnectors = useCallback(() => {
    const api = window.hermesDesktop && window.hermesDesktop.api
    const viaMcp = api
      ? Promise.resolve(api({ path: '/api/mcp/servers' })).then(r => (r && r.servers || []).map(x => ({
          name: x.name, on: x.enabled !== false, tools: Array.isArray(x.tools) ? x.tools.length : null })))
      : Promise.reject(new Error('no desktop api'))
    viaMcp
      .catch(() => host.toolsets.list().then(l => (l || []).filter(t => /^mcp[-_:]/i.test(t.name)).map(t => ({
        name: t.label || t.name.replace(/^mcp[-_:]/i, ''), on: !!t.enabled, tools: t.tools ? t.tools.length : null }))))
      .then(setServers, () => setServers([]))
    if (HAS.skills) host.skills.list().then(l => setSkills(Array.isArray(l) ? l : (l && l.skills) || []), () => setSkills([]))
  }, [])
  useEffect(() => { loadConnectors() }, [profile, loadConnectors])

  const p = splitPath(cwd)
  const used = (usage && usage.context_used) || 0, max = (usage && usage.context_max) || 0
  const pct = max ? (usage.context_percent ?? (used / max) * 100) : 0
  const nav = path => () => host.navigate(path)
  const list = servers || []
  const shown = showAll ? list : list.slice(0, 5)
  const barColor = v => (v > 85 ? '#d81b60' : 'var(--ccl-accent)')

  return jsxs('div', { className: 'ccl-panel', 'data-slot': 'ccl-session-panel', children: [
    jsxs('div', { className: 'ccl-sec', children: [
      jsx('div', { className: 'ccl-h', children: 'Environment' }),
      jsx(Row, { icon: jsx(Icon, { name: 'computer' }), label: 'This computer', title: 'Gateway: ' + gateway, children: jsx(Dot, { on: gateway === 'open', title: gateway }) }),
      cwd ? jsx(Row, { icon: jsx(Icon, { name: 'folder' }), title: cwd + ' (click to show in Finder)', onClick: () => ctx.os.revealPath(cwd),
        label: jsxs('span', { children: [p.name, p.parent ? jsx('span', { className: 'ccl-dim', children: ' · ' + p.parent }) : null] }) }) : null,
      jsx(Row, { icon: jsx(Icon, { name: 'profile' }), label: 'Profile', value: profile || 'default' }),
      jsx(Row, { icon: jsx(Icon, { name: 'model' }), label: 'Model', value: model || '—' }),
      jsx(Row, { icon: jsx(Icon, { name: 'memory' }), label: 'Memory', value: 'Open', onClick: nav('/memory') }),
      jsx(Row, { icon: jsx(Icon, { name: 'skills' }), label: 'Skills', onClick: nav('/capabilities?tab=skills'),
        value: skills ? String(skills.filter(s => s && s.enabled !== false).length) : '…' }),
      jsx(Row, { icon: jsx(Icon, { name: 'settings' }), label: 'Settings', value: 'Open', onClick: nav('/settings') })
    ] }),
    jsxs('div', { className: 'ccl-sec', children: [
      jsx('div', { className: 'ccl-h', children: 'Context' }),
      jsx(ContextBreakdown, { data: breakdown, usage }),
    ] }),
    usage ? jsxs('div', { className: 'ccl-sec', children: [
      jsx('div', { className: 'ccl-h', children: 'This session' }),
      jsx(Row, { icon: jsx(Icon, { name: 'up' }), label: 'Input tokens', value: fmtK(usage.input) }),
      jsx(Row, { icon: jsx(Icon, { name: 'down' }), label: 'Output tokens', value: fmtK(usage.output) }),
      usage.cache_hit_pct != null ? jsx(Row, { icon: jsx(Icon, { name: 'cache' }), label: 'Cache hits', value: Math.round(usage.cache_hit_pct) + '%' }) : null,
      jsx(Row, { icon: jsx(Icon, { name: 'calls' }), label: 'Model calls', value: String(usage.calls || 0) }),
      usage.compressions ? jsx(Row, { icon: '⇲', label: 'Compactions', value: String(usage.compressions) }) : null,
      usage.cost_usd ? jsx(Row, { icon: '$', label: 'List-price estimate', value: '$' + Number(usage.cost_usd).toFixed(2) }) : null
    ] }) : null,
    jsxs('div', { className: 'ccl-sec', children: [
      jsx('div', { className: 'ccl-h', children: 'Connectors' }),
      servers === null ? jsx('div', { className: 'ccl-dim', children: 'Loading…' })
        : !list.length ? jsx(Row, { icon: jsx(Icon, { name: 'plus' }), label: 'Add a connector', onClick: nav('/capabilities?tab=connectors') })
        : jsxs('div', { children: [
            ...shown.map(sv => jsx(Row, {
              icon: jsx('span', { className: 'ccl-badge', style: { background: badgeColor(sv.name), color: '#fff' }, children: (sv.name[0] || '?').toUpperCase() }),
              label: sv.name, value: sv.tools != null ? sv.tools + ' tools' : null,
              title: sv.on ? 'Enabled' : 'Disabled', onClick: nav('/capabilities?tab=connectors'),
              children: jsx(Dot, { on: sv.on }) }, sv.name)),
            list.length > 5 ? jsx('button', { type: 'button', className: 'ccl-more', onClick: () => setShowAll(v => !v),
              children: showAll ? 'Show less' : `Show all ${list.length}` }) : null,
            jsx('button', { type: 'button', className: 'ccl-more', style: { display: 'block' }, onClick: loadConnectors, children: 'Refresh' })] })
    ] })
  ] })
}

// Session panel: a real docked pane to the right of the chat (pushes the chat over, like Claude
// Code's side panel). The top-right button adds the pane when opened and removes it when closed —
// the same conditional-pane pattern Hermes' Bot Mode uses — and the open state is remembered.
const PANE_ID = 'session-panel'
const PANE_FULL_ID = 'claude-look:' + PANE_ID
const $panelOpen = atom(false)
let paneCtx = null
let disposePane = null
function mountPane() {
  if (!paneCtx || disposePane) return
  disposePane = paneCtx.register({
    id: PANE_ID, area: 'panes', title: 'Session',
    data: { placement: 'right', dock: { pane: 'workspace', pos: 'right' }, width: '320px' },
    render: () => jsx(SessionPanel, { ctx: paneCtx })
  })
  try { host.undismissPane && host.undismissPane(PANE_FULL_ID) } catch {}
  setTimeout(() => { try { host.revealPane && host.revealPane(PANE_FULL_ID) } catch {} }, 0)
}
function unmountPane() {
  if (disposePane) { disposePane(); disposePane = null }
}
function setPanelOpen(open) {
  $panelOpen.set(open)
  store && store.set('panelOpen', open)
  open ? mountPane() : unmountPane()
}
function PanelToggle() {
  const open = useValue($panelOpen)
  const prefs = useValue($prefs)
  useEffect(() => { if (prefs.panel === false && open) setPanelOpen(false) }, [prefs.panel])
  if (prefs.panel === false || !HAS.panes) return null
  return jsx('button', {
    type: 'button', title: open ? 'Hide Session panel' : 'Show Session panel', 'aria-label': 'Toggle Session panel',
    'aria-pressed': open, 'data-slot': 'ccl-panel-toggle', onClick: () => setPanelOpen(!open),
    style: { display: 'grid', placeItems: 'center', width: 24, height: 24, borderRadius: 6, border: 0, cursor: 'pointer',
      background: open ? 'var(--ccl-hover)' : 'transparent', color: open ? 'var(--ccl-text)' : 'var(--ccl-icon)' },
    children: jsxs('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, children: [
      jsx('rect', { x: 1.5, y: 2.5, width: 13, height: 11, rx: 2 }),
      jsx('line', { x1: 10, y1: 2.5, x2: 10, y2: 13.5 })] }) })
}
export default {
  id: 'claude-look',
  name: 'Claude Look',
  register(ctx) {
    store = ctx.storage
    // migrate: older versions used a one-shot flag
    if (store.get('themeSelected', false) && !store.get('themeApplied', false)) store.set('themeApplied', true)
    $prefs.set({ ...DEFAULTS, ...store.get('prefs', {}) })
    guard('styles', () => ctx.onDispose(apply()))
    guard('accent', () => {
      ctx.register({ id: 'accent-sync', area: STATUSBAR_RIGHT, order: 999, render: () => jsx(AccentSync, {}) })
      ctx.onDispose(() => setAccentOverride(null))
    })
    guard('theme', () => {
      ctx.register({ id: 'theme', area: THEMES_AREA, data: CLAUDE_LOOK_THEME })
      ctx.register({ id: 'theme-sync', area: STATUSBAR_RIGHT, order: 998, render: () => jsx(ThemeSync, {}) })
    })
    guard('usage ring', () => ctx.register({ id: 'usage-ring', area: COMPOSER_ACTIONS, order: 100, render: () => jsx(UsageRing, { ctx }) }))
    guard('session panel', () => {
      paneCtx = ctx
      ctx.register({ id: 'panel-toggle', area: TITLEBAR_RIGHT, order: 50, render: () => jsx(PanelToggle, {}) })
      if ($prefs.get().panel !== false && store.get('panelOpen', false)) { $panelOpen.set(true); mountPane() }
      ctx.onDispose(() => { disposePane = null; paneCtx = null })
    })
    guard('settings', () => ctx.registerSettingsPage({ id: 'appearance', title: 'Claude Look', icon: 'paintcan', render: () => jsx(SettingsPage, {}) }))
  }
}
