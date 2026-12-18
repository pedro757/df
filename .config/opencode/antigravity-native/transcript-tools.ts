import type { SessionMessageAssistantTool } from "@opencode/client"
import type { Plugin } from "@opencode/plugin/tui"
import { editFiles } from "./edit-diffs"

const editNames = new Set(["edit", "edit_file", "write", "write_file", "patch", "apply_patch"])

// OpenCode serializes hosted tool results as JSON, even when the result is
// already a string. Decode only that layer so literal escapes survive.
function shellText(source: string, native: unknown) {
  if (native && typeof native === "object" && "$opencodeJsonResult" in native &&
      native.$opencodeJsonResult === true && source.startsWith('"')) {
    try {
      source = JSON.parse(source)
    } catch {
      // A truncated result may no longer be valid JSON.
      return source
    }
  }
  return source.replace(/\r\n?/g, "\n")
}

export function registerTranscriptTools(ctx: Plugin.Context, providerID: string) {
  const messages = ctx.data.session.message
  const get = messages.get
  const cache = new WeakMap<SessionMessageAssistantTool["state"], {
    source: string
    part: SessionMessageAssistantTool
  }>()

  // Adapt the TUI's message lookup without changing saved results.
  const withTools: typeof get = (sessionID, messageID) => {
    const message = get.call(messages, sessionID, messageID)
    if (message?.type !== "assistant" || message.model.providerID !== providerID) return message
    let content: typeof message.content | undefined
    message.content.forEach((part, index) => {
      if (part.type !== "tool" || !part.executed || part.state.status !== "completed") return
      const shell = part.name === "shell" || part.name === "bash"
      if (!shell && !editNames.has(part.name)) return
      if (!shell && Array.isArray(part.state.metadata?.files) && part.state.metadata.files.length) return
      const result = part.state.content?.[0]
      if (result?.type !== "text") return

      const cached = cache.get(part.state)
      let decorated: SessionMessageAssistantTool
      if (cached?.source === result.text) {
        decorated = cached.part
      } else if (shell) {
        const text = shellText(result.text, "native" in part ? part.native : undefined)
        decorated = text === result.text ? part : {
          ...part,
          state: { ...part.state, content: [{ ...result, text }, ...part.state.content.slice(1)] },
        }
        cache.set(part.state, { source: result.text, part: decorated })
      } else {
        const files = editFiles(result.text)
        const create = files.length === 1 && files[0].type === "add" && part.name === "write"
        decorated = files.length && !create ? {
          ...part,
          name: files.length === 1 ? "edit" : "patch",
          state: { ...part.state, metadata: { ...part.state.metadata, files } },
        } : part
        cache.set(part.state, { source: result.text, part: decorated })
      }
      if (decorated === part) return
      content ??= [...message.content]
      content[index] = decorated
    })
    return content ? { ...message, content } : message
  }

  messages.get = withTools
  return () => { if (messages.get === withTools) messages.get = get }
}
