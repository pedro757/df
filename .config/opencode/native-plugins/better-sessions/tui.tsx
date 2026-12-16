// Better sessions: OpenCode's session list split into Active, Settled and Snoozed tabs.
// See README.md for behavior and options.
import { Plugin } from "@opencode/plugin/tui"
import type { KeymapCommand } from "@opencode/plugin/tui/context"
import { createEffect, createRoot, on } from "solid-js"
import { parseOptions } from "./src/config"
import { createInbox } from "./src/inbox"
import { isSidechat } from "./src/model"
import { createNativePicker } from "./src/native-picker"
import { sessionTitle } from "./src/util"
import { settleNext } from "../../plugins/better-sessions/src/settle-next"

export default Plugin.define({
  id: "better-sessions",
  setup(context) {
    const options = parseOptions(context.options)
    const data = context.data
    const currentRoot = () => {
      const route = context.ui.router.current()
      if (route.type !== "session") return
      const root = data.session.root(route.sessionID)
      const session = data.session.get(root)
      return session && !isSidechat(session) ? root : undefined
    }
    // The inbox owns effects and timers, so it lives in its own root. Keymap layers must not: they need
    // the host's context, which they get when created outside any plugin-owned root.
    const { inbox, cleanup } = createRoot((dispose) => {
      const inbox = createInbox(context, options)
      // Looking at a woken session acknowledges it.
      createEffect(on(currentRoot, (id) => id && inbox.visit(id)))
      return { inbox, cleanup: dispose }
    })

    const picker = createNativePicker(context, inbox, options)

    const currentPlacement = () => {
      const id = currentRoot()
      const session = id ? data.session.get(id) : undefined
      return session ? inbox.placement(session, Date.now()) : undefined
    }
    const currentTitle = () => {
      const id = currentRoot()
      const session = id ? data.session.get(id) : undefined
      return session ? sessionTitle(session) : undefined
    }

    const settle = settleNext(context, inbox, currentRoot, options.autoSettleAfterDays, inbox.listingSignals)
    const commands = (): KeymapCommand[] => [
      ...(options.replaceSessionList ? [{
        id: "session.list",
        title: "Switch session",
        group: "Session",
        bind: "<leader>l",
        slash: { name: "sessions", aliases: ["resume", "continue"] },
        run: picker.open,
      } satisfies KeymapCommand] : []),
      {
        id: "better_sessions.open",
        title: "Better sessions",
        group: "Session",
        bind: "ctrl+s",
        palette: true,
        slash: { name: "better-sessions" },
        run: picker.open,
      },
      {
        id: "better_sessions.settle.current",
        title: "Settle session and switch to next active",
        group: "Session",
        bind: "ctrl+e",
        palette: true,
        enabled: () => currentPlacement() !== undefined && currentPlacement()?.tab !== "settled",
        run: settle,
      },
      {
        id: "better_sessions.snooze.current",
        title: "Snooze session…",
        group: "Session",
        bind: false,
        palette: true,
        enabled: () => currentRoot() !== undefined,
        run: () => {
          const id = currentRoot()
          if (!id) return
          return picker.snooze(id)
        },
      },
      {
        id: "better_sessions.restore.current",
        title: "Restore session to Active",
        group: "Session",
        bind: false,
        palette: true,
        enabled: () => {
          const tab = currentPlacement()?.tab
          return tab === "settled" || tab === "snoozed"
        },
        run: () => {
          const id = currentRoot()
          if (!id) return
          void inbox
            .restore(id)
            .then(() =>
              context.ui.toast.show({
                title: currentTitle(),
                message: "Session is back in Active",
                variant: "success",
              }),
            )
        },
      },
      ...Array.from({ length: 9 }, (_, index): KeymapCommand => ({
        id: `better_sessions.quick_switch.${index + 1}`,
        title: `Switch to pinned session ${index + 1}`,
        group: "Session",
        bind: `<leader>${index + 1}`,
        enabled: () => !context.ui.tabs.enabled() && inbox.pins()[index] !== undefined,
        run: async () => {
          const sessionID = inbox.pins()[index]
          if (!sessionID) return
          const session = await context.client.session.get({ sessionID }).catch(() => undefined)
          if (session && !session.parentID && !isSidechat(session) && session.time.archived === undefined)
            context.ui.router.navigate({ type: "session", sessionID })
        },
      })),
    ]

    context.keymap.layer(() => ({
      mode: "global",
      commands: commands(),
    }))

    return () => cleanup()
  },
})
