import { Plugin } from "@opencode/plugin/tui"
import { ScrollBoxRenderable, type MouseEvent, type Renderable } from "@opentui/core"
import { getOwner, onCleanup } from "solid-js"

type MouseUp = (this: Renderable, event: MouseEvent) => void
type TimelineAnchor = {
  node: Renderable
  target: { type: "part" } | { type: "group"; groupID: string }
}
type SessionView = {
  sessionID: string
  anchors: { list(): readonly TimelineAnchor[] }
  config: { session?: { verbosity?: string } }
  groupExpanded(id: string, kind: "activity"): boolean
  setGroupExpanded(id: string, expanded: boolean, anchor?: Renderable): void
}

// The composer slot inherits OpenCode's transcript context. Use the same group IDs and
// disclosure state as the host so an unmounted summary can still be toggled.
function sessionView(sessionID: string): SessionView | undefined {
  for (let owner = getOwner(); owner; owner = owner.owner) {
    const provided = owner.context as Record<symbol, unknown> | null
    if (!provided) continue
    for (const key of Object.getOwnPropertySymbols(provided)) {
      const value = provided[key]
      if (!value || typeof value !== "object") continue
      const view = value as Partial<SessionView>
      if (
        view.sessionID === sessionID &&
        typeof view.anchors?.list === "function" &&
        typeof view.groupExpanded === "function" &&
        typeof view.setGroupExpanded === "function" &&
        view.config
      ) {
        return view as SessionView
      }
    }
  }
}

function mouseUp(node: Renderable): MouseUp | undefined {
  return (node as unknown as { _mouseListeners?: { up?: MouseUp } })._mouseListeners?.up
}

function activities(view: SessionView) {
  // OpenCode's group key is [message ID, part ID, kind, nesting level].
  return view.anchors.list().flatMap(({ target, node }) => {
    if (target.type !== "group" || !target.groupID.endsWith(',"activity",0]')) return []
    const scroll = node.parent?.parent
    const header = node.getChildren()[0]
    if (!(scroll instanceof ScrollBoxRenderable) || !header?.visible || !mouseUp(header)) return []
    return [{ id: target.groupID, scroll, header }]
  })
}

function inViewport(node: Renderable, scroll: ScrollBoxRenderable) {
  const { y, height } = scroll.viewport
  return node.height > 0 && node.y < y + height && node.y + node.height > y
}

export default Plugin.define({
  id: "activity-toggle",
  setup(context) {
    const { renderer } = context
    const root = renderer.root
    const last = new Map<string, string>()
    const views = new Map<string, SessionView>()
    const currentView = () => {
      const route = context.ui.router.current()
      return route.type === "session" ? views.get(route.sessionID) : undefined
    }

    context.ui.slot({
      append: "session.composer.top",
      render({ sessionID }) {
        const view = sessionView(sessionID)
        if (view) {
          views.set(sessionID, view)
          onCleanup(() => {
            if (views.get(sessionID) === view) views.delete(sessionID)
          })
        }
        return null
      },
    })

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "activity.toggle.last",
          title: "Toggle last activity summary",
          group: "Session",
          palette: true,
          bind: "<leader>z",
          enabled: () => context.ui.router.current().type === "session",
          run(_input, keyEvent) {
            if (keyEvent && context.keymap.mode.current() !== "base") return false
            if (renderer.getSelection()?.getSelectedText()) return
            const view = currentView()
            if (!view) {
              context.ui.toast.show({ message: "The session transcript isn’t available." })
              return
            }
            if ((view.config.session?.verbosity ?? "low") !== "low") {
              context.ui.toast.show({ message: "Activity summaries appear at Low transcript verbosity." })
              return
            }
            const mounted = activities(view)
            const saved = last.get(view.sessionID)
            const activity = saved
              ? mounted.find(({ id }) => id === saved)
              : mounted.findLast(({ header, scroll }) => inViewport(header, scroll)) ?? mounted.at(-1)
            const id = saved ?? activity?.id
            if (!id) {
              context.ui.toast.show({ message: "No activity summary is loaded in this part of the transcript." })
              return
            }

            const expanded = !view.groupExpanded(id, "activity")
            if (activity && !inViewport(activity.header, activity.scroll)) {
              activity.scroll.scrollChildIntoView(activity.header, { align: "start" })
            }
            view.setGroupExpanded(id, expanded, activity?.header)
            last.set(view.sessionID, id)
            if (!activity) {
              context.ui.toast.show({ message: expanded ? "Activity summary expanded" : "Activity summary collapsed" })
            }
          },
        },
      ],
    }))

    // Native clicks already do the toggling. Observe the bubbled mouse-up to remember the row.
    const previous = mouseUp(root)
    const onMouseUp: MouseUp = function (event) {
      previous?.call(this, event)
      if (event.button !== 0 || renderer.getSelection()?.getSelectedText()) return
      const view = currentView()
      if (!view) return
      const path = new Set<Renderable>()
      for (let node = event.target; node; node = node.parent) path.add(node)
      const activity = activities(view).find(({ header }) => path.has(header))
      if (activity) last.set(view.sessionID, activity.id)
    }
    root.onMouseUp = onMouseUp
    return () => {
      if (mouseUp(root) === onMouseUp) root.onMouseUp = previous
    }
  },
})
