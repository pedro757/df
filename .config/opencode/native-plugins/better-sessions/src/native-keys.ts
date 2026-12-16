import type { CliConfig, Keybinds } from "./config"

export function nativeKeys(config: CliConfig, keys: Keybinds) {
  function host(id: string, fallback: string): string {
    const binding = config.keybinds?.[id]
    if (binding === undefined) return fallback
    if (typeof binding === "string") return binding
    if (!binding) return "none"
    return "key" in binding ? binding.key : binding.join(",")
  }
  return {
    ...keys,
    submit: host("dialog.select.submit", "return"),
    up: host("dialog.select.prev", "up,ctrl+p"),
    down: host("dialog.select.next", "down,ctrl+n"),
    pageUp: host("dialog.select.page_up", "pageup"),
    pageDown: host("dialog.select.page_down", "pagedown"),
    first: host("dialog.select.home", "home"),
    last: host("dialog.select.end", "end"),
    pin: host("session.pin.toggle", "ctrl+f"),
    rename: host("session.rename", "ctrl+r"),
  }
}

const friendly: Readonly<Record<string, string>> = {
  return: "enter",
  up: "↑",
  down: "↓",
  pageup: "pgup",
  pagedown: "pgdn",
}

export function keyHelp(keys: ReturnType<typeof nativeKeys>, pins: boolean) {
  const show = (bindings: string) => bindings.split(",").map((key) => key.trim())
    .filter((key) => !["shift+?", "shift+/", "ctrl+_"].includes(key))
    .map((key) => friendly[key] ?? key)
    .join(", ")
  const row = (key: string, action: string) => ({ key: show(key), action })
  return [
    { title: "Selected session", rows: [
      row(keys.submit, "Open"),
      row(keys.settle, "Settle"),
      row(keys.snooze, "Snooze…"),
      row(keys.restore, "Restore to Active"),
      ...(pins ? [row(keys.pin, "Pin / unpin")] : []),
      row(keys.rename, "Rename"),
      row(keys.delete, "Delete (press twice)"),
    ] },
    { title: "Every session shown in the tab", rows: [
      row(keys.settleAll, "Settle all (running ones stay)"),
      row(keys.snoozeAll, "Snooze all…"),
    ] },
    { title: "List", rows: [
      row(keys.nextTab, "Next tab"),
      row(keys.previousTab, "Previous tab"),
      row(keys.allProjects, "All projects / current directory"),
      row(keys.jump, "Jump to a row (type its label)"),
      row("type", "Search"),
      row(keys.help, "Keybindings (this view)"),
      row("esc", "Close the list"),
    ] },
    { title: "Move", rows: [
      row(keys.up, "Up"),
      row(keys.down, "Down"),
      row(keys.halfPageDown, "Half page down"),
      row(keys.halfPageUp, "Half page up"),
      row(keys.pageUp, "Page up"),
      row(keys.pageDown, "Page down"),
      row(keys.first, "First row"),
      row(keys.last, "Last row"),
    ] },
  ]
}
