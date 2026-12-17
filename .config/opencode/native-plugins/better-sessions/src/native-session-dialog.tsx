import type { SessionInfo } from "@opencode/client"
import { usePlugin } from "@opencode/plugin/tui"
import { TextAttributes, type InputRenderable, type KeyEvent, type ScrollBoxRenderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { batch, createEffect, createMemo, createResource, createSignal, onCleanup } from "solid-js"
import type { CliConfig, Keybinds } from "./config"
import type { Inbox } from "./inbox"
import { compareActive, compareSnoozed, dayCategory, wakeCategory, TABS, TAB_LABEL, type Tab } from "./model"
import { settledRows } from "../../../plugins/better-sessions/src/settled"
import { keyHelp, nativeKeys } from "./native-keys"
import { assignJumpLabels, halfPage } from "./navigate"
import { snoozeTimeLeft } from "./snooze"
import { createDebouncedSignal, errorMessage, sessionTitle, truncate } from "./util"

export type PickerPosition = { tab: Tab; search: string; selectedID?: string }

// Native and the terminal disagree on cell widths for mixed Gujarati/Devanagari
// words with spacing marks. Elide only those words, never the stored/search title.
function displayTitle(session: SessionInfo) {
  return sessionTitle(session).replace(/[\p{L}\p{M}]+/gu, (word) =>
    /\p{Script=Gujarati}/u.test(word) && /\p{Script=Devanagari}/u.test(word) && /\p{Mc}/u.test(word)
      ? "…"
      : word,
  )
}

export function NativeSessionDialog(props: {
  sessions: readonly SessionInfo[]
  searchSessions: (query: string) => Promise<SessionInfo[]>
  inbox: Inbox
  keys: Keybinds
  config: CliConfig
  placeholder: string
  position: PickerPosition
  onOpen: (sessionID: string) => void
  onSettle: (sessionID: string) => void
  onSettleAll: (sessionIDs: readonly string[]) => void
  onSnooze: (sessionID: string, position: PickerPosition) => void
  onSnoozeAll: (sessionIDs: readonly string[], position: PickerPosition) => void
  onRestore: (sessionID: string) => void
  onRename: (session: SessionInfo, position: PickerPosition) => void
  onDelete: (sessionID: string) => Promise<void>
  onScope: (position: PickerPosition) => void
  onHelp: (position: PickerPosition) => void
}) {
  const context = usePlugin()
  const theme = context.theme.surface("dialog")
  const keys = nativeKeys(props.config, props.keys)
  const pinsEnabled = () => !context.ui.tabs.enabled()
  const currentSessionID = createMemo(() => {
    const route = context.ui.router.current()
    return route.type === "session" ? context.data.session.root(route.sessionID) : undefined
  })
  const dimensions = useTerminalDimensions()
  const height = () => Math.max(2, Math.min(18, Math.floor(dimensions().height / 2) - 6))
  const [tab, setTab] = createSignal<Tab>(props.position.tab)
  const [search, setSearch] = createSignal(props.position.search)
  const [query, setQuery] = createDebouncedSignal(props.position.search, 150)
  const [selected, setSelected] = createSignal(0)
  const [selectedID, setSelectedID] = createSignal(props.position.selectedID)
  const [first, setFirst] = createSignal(0)
  // Native discards pending views while loading the first session list. Only
  // the mounted search box receives a layout event from the Rust renderer.
  let searchInput: InputRenderable | undefined
  let list: ScrollBoxRenderable | undefined
  const [jump, setJump] = createSignal<ReadonlyMap<string, string>>()
  const [deleting, setDeleting] = createSignal<string>()
  const [removed, setRemoved] = createSignal<ReadonlySet<string>>(new Set())
  const inFlightDeletes = new Set<string>()
  const position = () => ({ tab: tab(), search: search(), selectedID: rows()[cursor()]?.session.id })

  onCleanup(props.inbox.watch())
  const [matches] = createResource(
    () => query().trim() || undefined,
    async (text) => ({ text, sessions: await props.searchSessions(text).catch(() => []) }),
  )
  const groups = createMemo(() => {
    const text = search().trim()
    const needle = text.toLowerCase()
    const now = props.inbox.clock()
    const found = matches.latest
    const sessions = new Map(props.sessions
      .filter((session) => !needle || sessionTitle(session).toLowerCase().includes(needle))
      .map((session) => [session.id, session]))
    if (text && found?.text === text) for (const session of found.sessions) sessions.set(session.id, session)
    const rows = [...sessions.values()]
      .filter((session) => !removed().has(session.id))
      .map((session) => {
        const signals = props.inbox.listingSignals(session.id)
        return { session, signals, ...props.inbox.placement(session, now, signals) }
      })
    return {
      active: rows.filter((row) => row.tab === "active").sort(compareActive),
      settled: settledRows(rows.filter((row) => row.tab === "settled"), pinsEnabled() ? props.inbox.pins() : []),
      snoozed: rows.filter((row) => row.tab === "snoozed").sort(compareSnoozed),
    }
  })
  const rows = createMemo(() => {
    const items = groups()[tab()]
    if (tab() === "settled" || !pinsEnabled()) return items
    const ranks = new Map(props.inbox.pins().map((id, index) => [id, index]))
    return [...items].sort((left, right) =>
      (ranks.get(left.session.id) ?? Infinity) - (ranks.get(right.session.id) ?? Infinity),
    )
  })
  const cursor = () => {
    const at = selectedID() ? rows().findIndex((row) => row.session.id === selectedID()) : -1
    return at >= 0 ? at : Math.max(0, Math.min(selected(), rows().length - 1))
  }
  const tabLabel = (row: ReturnType<typeof rows>[number]) => {
    const now = props.inbox.clock()
    if (pinsEnabled() && props.inbox.isPinned(row.session.id)) return "Pinned"
    if (row.tab === "settled") return dayCategory(row.session.time.updated, now)
    if (row.tab === "snoozed" && row.until !== undefined) return wakeCategory(row.until, now)
  }
  const layout = createMemo(() => {
    let previous: string | undefined
    let line = 0
    const entries = rows().map((row) => {
      const category = tabLabel(row)
      const heading = category !== previous ? category : undefined
      previous = category
      if (heading) line++
      return { row, heading, line: line++ }
    })
    return { entries, lines: line }
  })
  const scrollTop = () => Math.min(list?.scrollTop ?? first(), Math.max(0, layout().lines - height()))

  function scrollTo(top: number) {
    const clamped = Math.max(0, Math.min(top, layout().lines - height()))
    setFirst(clamped)
    list?.scrollTo(clamped)
  }

  createEffect(() => {
    if (!selectedID()) return
    const line = layout().entries[cursor()]?.line
    if (line === undefined) return
    const top = first()
    if (line < top) scrollTo(line)
    if (line >= top + height()) scrollTo(line - height() + 1)
  })

  function resetSelection() {
    setSelected(0)
    setSelectedID(undefined)
    scrollTo(0)
    setDeleting(undefined)
    setJump(undefined)
  }

  function selectTab(next: Tab) {
    batch(() => {
      setTab(next)
      resetSelection()
    })
  }

  function cycle(direction: number) {
    selectTab(TABS[(TABS.indexOf(tab()) + direction + TABS.length) % TABS.length]!)
  }

  function moveTo(index: number) {
    const next = Math.max(0, Math.min(index, rows().length - 1))
    batch(() => {
      setSelected(next)
      setSelectedID(rows()[next]?.session.id)
      setDeleting(undefined)
      const top = scrollTop()
      const line = layout().entries[next]?.line ?? 0
      if (next === 0) scrollTo(0)
      else if (line < top) scrollTo(line)
      else if (line >= top + height()) scrollTo(line - height() + 1)
    })
  }

  function move(delta: number) {
    moveTo(cursor() + delta)
  }

  function moveHalf(direction: -1 | 1) {
    const result = halfPage({
      direction,
      lines: layout().entries.map(({ line }) => line),
      selected: cursor(),
      top: scrollTop(),
      height: height(),
      contentHeight: layout().lines,
    })
    moveTo(result.index)
    scrollTo(result.top)
  }

  function toggleJump() {
    if (jump()) return setJump(undefined)
    const { entries } = layout()
    const top = scrollTop()
    const targets = entries.filter(({ line }) => line >= top && line < top + height())
      .map(({ row, line }) => ({ key: row.session.id, line }))
    if (targets.length) setJump(new Map(assignJumpLabels(targets, entries[cursor()]?.line ?? top)
      .map(({ key, label }) => [key, label])))
  }

  function deleteSession(id: string) {
    if (inFlightDeletes.has(id)) return
    if (deleting() !== id) return setDeleting(id)
    setDeleting(undefined)
    inFlightDeletes.add(id)
    void props.onDelete(id)
      .then(() => setRemoved((ids) => new Set([...ids, id])))
      .catch((error) => context.ui.toast.show({ message: `Failed to delete session: ${errorMessage(error)}`, variant: "error" }))
      .finally(() => inFlightDeletes.delete(id))
  }

  function onKeyDown(event: KeyEvent) {
    const key = keyName(event)
    const matches = (bindings: string) => key !== "none" && bindings.split(",").some((binding) => binding.trim() === key)
    const escape = key === "escape" || key === "esc"
    const helpKey = matches(keys.help)
    if (matches(keys.jump)) {
      toggleJump()
      event.preventDefault()
      return
    }
    const labels = jump()
    if (labels) {
      setJump(undefined)
      const printable = !event.ctrl && !event.meta && !event.super && event.name.length === 1
      if (escape || printable || key === "backspace" || key === "delete") {
        const character = event.shift ? event.name.toUpperCase() : event.name
        const target = [...labels].find(([, label]) => label === character)
        if (printable && target) props.onOpen(target[0])
        event.preventDefault()
        return
      }
    }
    const row = rows()[cursor()]
    const id = row?.session.id
    if (!matches(keys.delete)) setDeleting(undefined)
    if (escape) context.ui.dialog.clear()
    else if (matches(keys.nextTab)) cycle(1)
    else if (matches(keys.previousTab)) cycle(-1)
    else if (matches(keys.up)) move(-1)
    else if (matches(keys.down)) move(1)
    else if (matches(keys.pageUp)) move(-height())
    else if (matches(keys.pageDown)) move(height())
    else if (matches(keys.first)) moveTo(0)
    else if (matches(keys.last)) moveTo(rows().length - 1)
    else if (matches(keys.halfPageUp)) moveHalf(-1)
    else if (matches(keys.halfPageDown)) moveHalf(1)
    else if (matches(keys.submit)) {
      if (row) props.onOpen(row.session.id)
    } else if (matches(keys.allProjects)) props.onScope(position())
    else if (helpKey && (!search() || event.ctrl)) props.onHelp(position())
    else if (tab() !== "settled" && matches(keys.settleAll)) props.onSettleAll(rows().map(({ session }) => session.id))
    else if (matches(keys.snoozeAll)) props.onSnoozeAll(rows().map(({ session }) => session.id), position())
    else if (id && tab() !== "settled" && matches(keys.settle)) props.onSettle(id)
    else if (id && matches(keys.snooze)) props.onSnooze(id, position())
    else if (id && tab() !== "active" && matches(keys.restore)) props.onRestore(id)
    else if (id && pinsEnabled() && matches(keys.pin)) {
      setSelectedID(id)
      void props.inbox.togglePin(id)
    } else if (row && matches(keys.rename)) props.onRename(row.session, position())
    else if (id && matches(keys.delete)) deleteSession(id)
    else return
    event.preventDefault()
  }

  return (
    <box flexDirection="column" gap={1}>
      <box flexDirection="row" paddingLeft={4} paddingRight={3} gap={2}>
        <box position="relative" flexGrow={1} height={1} minWidth={0} onSizeChange={() => searchInput?.focus()}>
          <input
            ref={(input: InputRenderable) => { searchInput = input }}
            position="absolute"
            width="100%"
            height={1}
            value={props.position.search}
            onInput={(value: string) => batch(() => {
              setSearch(value)
              setQuery(value)
              resetSelection()
            })}
            onKeyDown={onKeyDown}
          />
          {/* Native fixes the editor's colors. Paint its text in the dialog's colors while it still handles input. */}
          <box position="absolute" width="100%" height={1} zIndex={1} backgroundColor={theme.background.base}>
            {() => (
              <text
                wrapMode="none"
                truncate
                fg={search() ? theme.text.base : theme.text.muted}
              >
                {search() || props.placeholder}
              </text>
            )}
          </box>
        </box>
        <text fg={theme.text.muted} onMouseUp={() => context.ui.dialog.clear()}>esc</text>
      </box>
      <box flexDirection="row" justifyContent="space-between" paddingLeft={3} paddingRight={3}>
        <box flexDirection="row" gap={1}>
          {() => TABS.map((item) => (
            <box
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={item === tab() ? theme.background.raised.high : undefined}
              onMouseUp={() => selectTab(item)}
            >
              <text
                fg={item === tab() ? theme.text.base : theme.text.muted}
                attributes={item === tab() ? TextAttributes.BOLD : undefined}
              >
                {`${TAB_LABEL[item]} ${groups()[item].length}`}
              </text>
            </box>
          ))}
        </box>
        <text fg={theme.text.muted}>{`${keys.nextTab}/${keys.previousTab}`}</text>
      </box>
      <box paddingLeft={1} paddingRight={1}>
        {() => rows().length === 0 ? (
          <box paddingLeft={3} paddingBottom={1}>
            <text fg={theme.text.muted}>
              {search().trim() ? "No matching sessions" : `No ${TAB_LABEL[tab()].toLowerCase()} sessions`}
            </text>
          </box>
        ) : (
        <scrollbox
          maxHeight={height()}
          scrollbarOptions={{ visible: false }}
          ref={(renderable: ScrollBoxRenderable) => { list = renderable }}
        >
        {() => layout().entries.map(({ row, heading }, index) => {
          const active = index === cursor()
          const id = row.session.id
          const pendingDelete = deleting() === id
          const label = jump()?.get(id)
          const pinned = pinsEnabled() ? props.inbox.pins().indexOf(id) : -1
          const location = row.session.location.directory
          const project = context.data.project.get(row.session.projectID)
          const worktree = project?.canonical && location !== project.canonical && !location.startsWith(`${project.canonical}/`)
            ? truncate(location.split("/").at(-1) ?? location, 25)
            : undefined
          const detail = [row.until === undefined ? undefined : snoozeTimeLeft(row.until, props.inbox.clock()), worktree]
            .filter(Boolean).join(" · ")
          const marker = label ?? (row.signals.attention === "permission" ? "!" :
            row.signals.attention === "question" ? "?" : row.woke ? "⏰" :
            pinned >= 0 && pinned < 9 ? String(pinned + 1) : pinned >= 0 ? "★" : row.signals.working ? "…" : " ")
          return (
            <box>
            {heading ? (
              <text marginLeft={3} fg={theme.text.muted} attributes={TextAttributes.BOLD}>{heading}</text>
            ) : null}
            <box
              flexDirection="row"
              paddingLeft={1}
              paddingRight={2}
              gap={2}
              backgroundColor={pendingDelete
                ? theme.background.action.destructive.focused
                : active ? theme.background.raised.high : undefined}
              onMouseUp={() => pendingDelete ? deleteSession(id) : props.onOpen(id)}
            >
              <box flexDirection="row" flexShrink={0} gap={1}>
                <text width={1} fg={theme.hue.accent[200]}>{id === currentSessionID() ? "▪" : " "}</text>
                {row.signals.working && !row.signals.attention && !label && props.config.animations !== false
                  ? <spinner />
                  : <text width={1} fg={label ? theme.hue.accent[200] : theme.text.muted}
                      attributes={label ? TextAttributes.BOLD : undefined}>
                      {marker}
                    </text>}
              </box>
              <text flexGrow={1} flexShrink={1} minWidth={0} wrapMode="none" truncate fg={theme.text.base}>
                {pendingDelete ? `Press ${keys.delete} again to confirm` : displayTitle(row.session)}
              </text>
              <text flexShrink={0} fg={theme.text.muted}>{detail}</text>
            </box>
            </box>
          )
        })}
        </scrollbox>
        )}
      </box>
      <box
        flexDirection="row"
        justifyContent="flex-end"
        paddingTop={1}
        paddingBottom={1}
        paddingRight={3}
        backgroundColor={theme.background.raised.high}
      >
        <text fg={theme.text.muted} onMouseUp={() => props.onHelp(position())}>
          {() => jump() ? "type a label to jump · esc cancel" : "keybindings ?"}
        </text>
      </box>
    </box>
  )
}

export function NativeSessionHelp(props: { keys: Keybinds; config: CliConfig }) {
  const context = usePlugin()
  const theme = context.theme.surface("dialog")
  const dimensions = useTerminalDimensions()
  const keys = nativeKeys(props.config, props.keys)
  const groups = keyHelp(keys, !context.ui.tabs.enabled())
  const lines = groups.flatMap((group) => [
    { title: group.title, key: "", action: "" },
    ...group.rows.map((row) => ({ ...row, title: "" })),
    { title: "", key: "", action: "" },
  ])
  const height = Math.max(3, dimensions().height - 8)
  const [offset, setOffset] = createSignal(0)
  function onKeyDown(event: KeyEvent) {
    const key = keyName(event)
    const matches = (binding: string) => binding.split(",").some((part) => part.trim() === key)
    const half = Math.max(1, Math.floor(height / 2))
    const end = Math.max(0, lines.length - height + 2)
    const move = (amount: number) => setOffset((at) => Math.max(0, Math.min(end, at + amount)))
    if (key === "escape" || matches(keys.help)) context.ui.dialog.clear()
    else if (matches(keys.up)) move(-1)
    else if (matches(keys.down)) move(1)
    else if (matches(keys.halfPageUp)) move(-half)
    else if (matches(keys.halfPageDown)) move(half)
    else if (matches(keys.pageUp)) move(-height)
    else if (matches(keys.pageDown)) move(height)
    else if (matches(keys.first)) setOffset(0)
    else if (matches(keys.last)) setOffset(end)
    event.preventDefault()
  }
  return (
    <box paddingLeft={3} paddingRight={3} paddingBottom={1} gap={1}>
      <box flexDirection="row" justifyContent="space-between">
        <box position="relative" height={1} width={16}>
          <input focused position="absolute" width={1} height={1} onKeyDown={onKeyDown} />
          <box position="absolute" zIndex={1} backgroundColor={theme.background.base}>
            <text fg={theme.text.base} attributes={TextAttributes.BOLD}>Keybindings</text>
          </box>
        </box>
        <text fg={theme.text.muted} onMouseUp={() => context.ui.dialog.clear()}>esc</text>
      </box>
      <box>
        {() => lines.slice(offset(), offset() + height).map((line) => (
          <box flexDirection="row">
            <text
              width={line.action ? 19 : undefined}
              fg={line.title ? theme.text.base : theme.text.muted}
              attributes={line.title ? TextAttributes.BOLD : undefined}
            >
              {line.title || line.key || " "}
            </text>
            {line.action ? <text fg={theme.text.muted}>{line.action}</text> : null}
          </box>
        ))}
        {() => offset() + height >= lines.length ? (
          <text fg={theme.text.muted}>
            Set your own keys in cli.json: the plugin's keybinds option, or OpenCode's keybinds for the rest.
          </text>
        ) : <text fg={theme.text.muted}>↓ more keybindings</text>}
      </box>
    </box>
  )
}

function keyName(event: KeyEvent) {
  if (event.name === "linefeed") return "ctrl+j"
  return [
    event.ctrl && "ctrl",
    event.shift && "shift",
    event.meta && "alt",
    event.super && "super",
    event.name,
  ].filter(Boolean).join("+")
}
