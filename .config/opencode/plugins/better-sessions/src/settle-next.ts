import type { Context } from "@opencode/plugin/tui/context"
import { readCliConfig, readHostAllProjects } from "./config"
import type { Inbox } from "./inbox"
import { compareActive, isSidechat, place } from "./model"
import { errorMessage, sessionTitle } from "./util"

export function settleNext(
  context: Context,
  inbox: Inbox,
  currentRoot: () => string | undefined,
  autoSettleAfterDays: number | null,
  signals = inbox.signals,
) {
  let pending = false
  return async () => {
    const { data, client, ui } = context
    const id = currentRoot()
    if (!id) return
    const current = data.session.get(id)
    if (!current || pending) return
    pending = true
    try {
      const all = inbox.state.allProjects ?? readHostAllProjects(context.app.channel, readCliConfig())
      const scope = all ? {} : current.projectID === "global"
        ? { directory: current.location.directory }
        : { project: current.projectID, subpath: current.subpath ?? "" }
      const sessions = new Map([[current.id, current]])
      let cursor: string | undefined
      for (let page = 0; page < 6; page++) {
        const result = await client.session.list(cursor ? { cursor, limit: 100 } : {
          ...scope, archived: false, parentID: null, order: "desc", limit: 100,
        })
        for (const session of result.data) sessions.set(session.id, session)
        cursor = result.cursor?.next ?? undefined
        if (!cursor) break
      }
      if (currentRoot() !== id) return

      // Snapshot the picker order before settling removes the current row.
      const pins = new Map((ui.tabs.enabled() ? [] : inbox.pins()).map((pin, index) => [pin, index] as const))
      const now = Date.now()
      const active = [...sessions.values()]
        .filter((session) => !session.parentID && session.time.archived === undefined && !isSidechat(session))
        .map((session) => ({ session, signals: signals(session.id) }))
        .filter((row) => place({ ...row, entry: inbox.entry(row.session.id), now, autoSettleAfterDays }).tab === "active")
        .sort((a, b) => (pins.get(a.session.id) ?? Infinity) - (pins.get(b.session.id) ?? Infinity) || compareActive(a, b))
      const index = active.findIndex((row) => row.session.id === id)
      const next = active[index + 1] ?? active[0]
      const error = inbox.settle(current.id)
      if (error) return ui.toast.show({ message: error, variant: "warning" })
      ui.toast.show({ title: sessionTitle(current), message: "Session settled", variant: "success" })
      ui.router.navigate(next && next.session.id !== id ? { type: "session", sessionID: next.session.id } : { type: "home" })
    } catch (error) {
      ui.toast.show({ message: errorMessage(error), variant: "warning" })
    } finally {
      pending = false
    }
  }
}
