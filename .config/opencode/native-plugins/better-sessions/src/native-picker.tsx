import type { LocationRef, SessionInfo } from "@opencode/client"
import type { Context } from "@opencode/plugin/tui/context"
import path from "node:path"
import { readCliConfig, readHostAllProjects, type Options } from "./config"
import type { Inbox } from "./inbox"
import { isSidechat, snoozeBlocker } from "./model"
import { NativeSessionDialog, NativeSessionHelp, type PickerPosition } from "./native-session-dialog"
import { formatWake, resolveCustomSnooze, resolveSnoozePresets } from "./snooze"
import { errorMessage, sessionTitle } from "./util"

const PAGE_SIZE = 100
const MAX_PAGES = 6

export function createNativePicker(context: Context, inbox: Inbox, options: Options) {
  const { client, data, ui } = context
  const warning = (message: string) => ui.toast.show({ message, variant: "warning" })

  function settle(sessionID: string) {
    const error = inbox.settle(sessionID)
    if (error) return warning(error)
    ui.toast.show({ message: "Session settled", variant: "success" })
  }

  async function snooze(sessionID: string) {
    const blocker = inbox.canSnooze(sessionID)
    if (blocker) return warning(blocker)
    const until = await selectWake("Snooze session")
    if (until === undefined) return
    const error = inbox.snooze(sessionID, until)
    if (error) return warning(error)
    ui.toast.show({ message: `Snoozed until ${formatWake(until, Date.now())}`, variant: "success" })
  }

  async function selectWake(title: string) {
    const presets = resolveSnoozePresets(new Date(), options.snoozePresets)
    const choice = await ui.dialog.select<number | "custom">({
      title,
      options: [
        ...presets.map((preset) => ({ title: preset.label, footer: preset.whenLabel, value: preset.until })),
        { title: "Custom time", value: "custom" },
      ],
    })
    if (choice !== "custom") return choice
    while (true) {
      const text = await ui.dialog.prompt({ title: "Snooze until", placeholder: "45m, 2h, or tomorrow 09:00" })
      if (text === undefined) return
      const result = resolveCustomSnooze(text, new Date())
      if (!("error" in result)) return result.until
      warning(result.error)
    }
  }

  async function snoozeAll(ids: readonly string[]) {
    await inbox.refreshActive()
    const eligible = ids.filter((id) => !snoozeBlocker(inbox.listingSignals(id)))
    if (!eligible.length) return warning(ids.length ? "Answer pending permissions before snoozing" : "No sessions to snooze")
    const until = await selectWake(`Snooze ${eligible.length} ${eligible.length === 1 ? "session" : "sessions"}`)
    if (until === undefined) return
    await inbox.refreshActive()
    const { done, error } = inbox.snoozeMany(eligible, until, inbox.listingSignals)
    if (error) return warning(error)
    if (!done) return warning("None of these sessions can be snoozed right now")
    const skipped = ids.length - done
    ui.toast.show({
      message: `Snoozed ${done} until ${formatWake(until, Date.now())}${skipped ? `; ${skipped} stayed in the tab` : ""}`,
      variant: "success",
    })
  }

  async function settleAll(ids: readonly string[]) {
    if (!ids.length) return warning("No sessions to settle")
    await inbox.refreshActive()
    const { done, skipped } = inbox.settleMany(ids, inbox.listingSignals)
    if (!done) return warning("These sessions are still running. Settle them once they finish.")
    ui.toast.show({
      message: `Settled ${done} ${done === 1 ? "session" : "sessions"}${skipped ? `; ${skipped} still running stayed in the tab` : ""}`,
      variant: "success",
    })
  }

  async function list(scope: { directory?: string; project?: string; subpath?: string }, search = "") {
    const sessions: SessionInfo[] = []
    let cursor: string | undefined
    for (let page = 0; page < (search ? 1 : MAX_PAGES); page++) {
      const response = await client.session.list(
        cursor
          ? { cursor, limit: PAGE_SIZE }
          : {
              ...scope,
              ...(search ? { search } : {}),
              archived: false,
              parentID: null,
              order: "desc",
              limit: PAGE_SIZE,
            },
      )
      sessions.push(...response.data.filter((session) => !isSidechat(session)))
      cursor = response.cursor?.next ?? undefined
      if (!cursor || response.data.length < PAGE_SIZE) break
    }
    return sessions
  }

  async function projectScope(location: LocationRef) {
    const info = await client.location.get({ location: { directory: location.directory } }).catch(() => undefined)
    if (!info || info.project.id === "global") return { directory: location.directory }
    return {
      project: info.project.id,
      subpath: path.relative(info.project.directory, info.directory).split(path.sep).join("/"),
    }
  }

  async function rename(session: SessionInfo) {
    const title = await ui.dialog.prompt({ title: "Rename session", value: sessionTitle(session) })
    if (title?.trim()) await client.session.update({ sessionID: session.id, title: title.trim() })
  }

  async function remove(sessionID: string) {
    await client.session.remove({ sessionID })
    inbox.forget(sessionID)
    const route = ui.router.current()
    if (route.type === "session" && data.session.root(route.sessionID) === sessionID) ui.router.navigate({ type: "home" })
  }

  async function open(position?: PickerPosition) {
    try {
      const config = readCliConfig()
      const allProjects = inbox.state.allProjects ?? readHostAllProjects(context.app.channel, config)
      const route = ui.router.current()
      const location =
        (route.type === "session" ? data.session.get(route.sessionID)?.location : undefined) ??
        context.location ??
        data.location.default()
      const directory = allProjects ? undefined : location.directory
      const scope = allProjects ? {} : await projectScope(location)
      const sessions = await list(scope)
      const afterDialog = (next: PickerPosition, run: () => Promise<unknown>) => {
        ui.dialog.clear()
        void Promise.resolve()
          .then(run)
          .then(() => open(next))
          .catch((error) => warning(errorMessage(error)))
      }
      const showPicker = (current: PickerPosition) => {
        ui.dialog.show(() => (
          <NativeSessionDialog
            sessions={sessions}
            searchSessions={(query) => list(scope, query)}
            inbox={inbox}
            keys={options.keybinds}
            config={config}
            placeholder={directory ? `Search sessions in ${path.basename(directory) || directory}` : "Search sessions"}
            position={current}
            onOpen={(sessionID) => {
              ui.dialog.clear()
              ui.router.navigate({ type: "session", sessionID })
            }}
            onSettle={settle}
            onSettleAll={(ids) => { void settleAll(ids).catch((error) => warning(errorMessage(error))) }}
            onSnooze={(sessionID, next) => afterDialog(next, () => snooze(sessionID))}
            onSnoozeAll={(ids, next) => afterDialog(next, () => snoozeAll(ids))}
            onRestore={(sessionID) => { void inbox.restore(sessionID) }}
            onRename={(session, next) => afterDialog(next, () => rename(session))}
            onDelete={remove}
            onScope={(next) => afterDialog(next, () => inbox.setAllProjects(!allProjects))}
            onHelp={(next) => {
              ui.dialog.clear()
              ui.dialog.show(
                () => <NativeSessionHelp config={config} keys={options.keybinds} />,
                // Wait for Native to finish dismissing this surface before opening the picker again.
                () => { setTimeout(() => showPicker(next), 0) },
              )
              ui.dialog.set({ size: "medium" })
            }}
          />
        ))
        ui.dialog.set({ size: "large" })
      }
      showPicker(position ?? {
        tab: "active",
        selectedID: route.type === "session" ? data.session.root(route.sessionID) : undefined,
        search: "",
      })
    } catch (error) {
      warning(`Could not open Better Sessions: ${errorMessage(error)}`)
    }
  }

  return { open: () => open(), snooze }
}
