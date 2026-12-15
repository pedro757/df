import { Plugin } from "@opencode/plugin/tui"
import { MarkdownRenderable, TextBufferRenderable, type MouseEvent, type Renderable } from "@opentui/core"
import { onCleanup, onMount } from "solid-js"
import { openLocalFile, wsl } from "./open"
import { barePathAt, filePosition, isWebLink, resolveFilePath } from "./paths"

type MouseHandler = (this: Renderable, event: MouseEvent) => void

function mouseListeners(node: Renderable) {
  return (node as unknown as { _mouseListeners?: { down?: MouseHandler; up?: MouseHandler } })._mouseListeners
}

function bareHref(event: MouseEvent) {
  const node = event.target
  if (!(node instanceof TextBufferRenderable)) return
  let markdown: Renderable | null = node.parent
  while (markdown && !(markdown instanceof MarkdownRenderable)) markdown = markdown.parent
  if (!markdown) return

  const row = event.y - node.y + node.scrollY
  const column = event.x - node.x + node.scrollX
  const { lineSources, lineStartCols, lineWidthCols } = node.lineInfo
  const source = lineSources[row]
  if (source === undefined || column < 0 || column >= (lineWidthCols[row] ?? 0)) return
  const line = node.plainText.split("\n")[source]
  if (!line) return
  const firstRow = lineSources.indexOf(source)
  return barePathAt(
    line,
    lineStartCols[row]! - lineStartCols[firstRow]! + column,
    Bun.stringWidth,
    wsl || process.platform === "win32",
  )
}

export default Plugin.define({
  id: "local-file-links",
  setup(context) {
    const { renderer } = context
    const base = () => {
      const route = context.ui.router.current()
      // The session's reference is available before the location API returns
      // and cannot belong to a previous session when switching tabs.
      if (route.type === "session") return context.data.session.get(route.sessionID)?.location.directory
      return context.location?.directory ?? process.cwd()
    }
    const open = (value: string, silentMissing = false) => {
      const { path, position } = filePosition(value)
      const target = resolveFilePath(path, base(), { wsl, href: !silentMissing })
      if (!target) return
      void openLocalFile(target, position).catch((error: NodeJS.ErrnoException) => {
        const missing = error.code === "ENOENT" || error.code === "ENOTDIR"
        // Only an actual file makes a bare string clickable.
        if (missing && silentMissing) return
        context.ui.toast.show({
          title: "Could not open file",
          message: missing && error.path ? `File or opener not found: ${error.path}` : error.message,
          variant: "error",
        })
      })
    }

    return context.ui.slot({
      before: "app",
      render() {
        let anchor: Renderable | undefined
        onMount(() => {
          // OpenCode has no link-click plugin hook. Find its outer App box from
          // the mounted slot, and replace only that box's mouse-up handler.
          let app = anchor?.parent
          while (app?.parent && app.parent !== renderer.root) app = app.parent
          if (!app || app.parent !== renderer.root) return
          const listeners = mouseListeners(app)
          const previous = listeners?.up
          if (!previous || !listeners.down) return

          const handle: MouseHandler = function (event) {
            const selection = renderer.getSelection()
            if (event.button === 0 && event.isDragging && selection?.isStart && selection.behavior === "cell") {
              const href = renderer.getLinkAt(event.x, event.y)
              if (Object.values(event.modifiers).some(Boolean)) {
                // Leave modified clicks, including Meta, to the terminal.
                if (href) return
              } else if (href) {
                if (!isWebLink(href)) {
                  open(href)
                  return
                }
              } else if (context.ui.router.current().type === "session") {
                const value = bareHref(event)
                if (value) open(value, true)
              }
            }
            previous.call(this, event)
          }

          app.onMouseUp = handle
          onCleanup(() => {
            if (mouseListeners(app)?.up === handle) app.onMouseUp = previous
          })
        })
        return (
          <box
            ref={(node) => {
              anchor = node
            }}
            visible={false}
          />
        )
      },
    })
  },
})
