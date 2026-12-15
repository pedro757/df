import { expect, test } from "bun:test"
import { barePathAt, filePosition, isWebLink, resolveFilePath } from "./paths"

const posix = { windows: false }
const windows = { windows: true }

test("keeps line and column when resolving local references", () => {
  const token = barePathAt("see tui.tsx:37:4.", 14, Bun.stringWidth)
  expect(token).toBe("tui.tsx:37:4")
  expect(filePosition(token!)).toEqual({ path: "tui.tsx", position: { line: 37, column: 4 } })
  expect(filePosition("src/a.ts:42")).toEqual({ path: "src/a.ts", position: { line: 42, column: 1 } })
  const link = filePosition("file:///tmp/my%20file.ts#L12-L18")
  expect(resolveFilePath(link.path, undefined, posix)).toBe("/tmp/my file.ts")
  expect(link.position).toEqual({ line: 12, column: 1 })
  expect(filePosition("src/a.ts#heading").position).toBeUndefined()
  expect(barePathAt("https://example.com:443", 10, Bun.stringWidth)).toBeUndefined()
})

test("handles escaped absolute and session-relative Markdown paths", () => {
  expect(resolveFilePath("/tmp/caf%C3%A9%20notes%23test.md?preview#top", undefined, posix)).toBe(
    "/tmp/café notes#test.md",
  )
  expect(resolveFilePath("./artifacts/%2520%25.png#top", "/session", posix)).toBe("/session/artifacts/%20%.png")
  expect(resolveFilePath("../other notes.md", "/session/project", posix)).toBe("/session/other notes.md")
  expect(resolveFilePath("./relative.md", undefined, posix)).toBeUndefined()
})

test("opens local file URLs and keeps browser URLs on the browser route", () => {
  expect(resolveFilePath("file:///tmp/report%20notes.txt?preview#top", undefined, posix)).toBe("/tmp/report notes.txt")
  expect(resolveFilePath("file://localhost/tmp/notes.txt", undefined, posix)).toBe("/tmp/notes.txt")
  expect(isWebLink("https://example.com/keep%20this?query#fragment")).toBe(true)
  expect(isWebLink("file:///tmp/notes.txt")).toBe(false)
})

test.each([
  "#heading",
  "?preview",
  "file:relative.txt",
  "file://example.com/share/notes.txt",
  "file:////example.com/share/notes.txt",
  "file:///%5Cexample.com/share/notes.txt",
  "//example.com/share/notes.txt",
  "\\\\example.com\\share\\notes.txt",
  "/%5Cexample.com/share/notes.txt",
  "%5C%2Fexample.com/share/notes.txt",
  "%2F%2Fexample.com/share/notes.txt",
  "javascript:alert(1)",
  "https%3A%2F%2Fexample.com",
  "bad%00file.txt",
])("rejects unsafe or empty target %s", (href) => {
  expect(resolveFilePath(href, "/session", posix)).toBeUndefined()
  expect(resolveFilePath(href, "C:\\session", windows)).toBeUndefined()
})

test("handles drive paths, Windows-relative paths, and only the local WSL UNC names", () => {
  expect(resolveFilePath("C:\\repo\\plan.md", undefined, windows)).toBe("C:\\repo\\plan.md")
  expect(resolveFilePath("C:/repo/plan%20notes.md#top", undefined, windows)).toBe("C:\\repo\\plan notes.md")
  expect(resolveFilePath("file:///C:/repo/plan.md", undefined, windows)).toBe("C:\\repo\\plan.md")
  expect(resolveFilePath("../plan.md", "C:\\repo\\sub", windows)).toBe("C:\\repo\\plan.md")
  expect(resolveFilePath("file://wsl.localhost/Ubuntu/tmp/preview%20image.png", undefined, windows)).toBe(
    "\\\\wsl.localhost\\Ubuntu\\tmp\\preview image.png",
  )
  expect(resolveFilePath("\\\\wsl$\\Ubuntu\\tmp\\preview.png", undefined, windows)).toBe(
    "\\\\wsl$\\Ubuntu\\tmp\\preview.png",
  )
  expect(resolveFilePath("file://wsl.localhost/Ubuntu/tmp/preview.png", undefined, posix)).toBeUndefined()
  expect(resolveFilePath("../../bar.txt", "\\\\wsl.localhost\\Ubuntu\\tmp", windows)).toBeUndefined()
  expect(resolveFilePath("C:/report.txt:stream", undefined, windows)).toBeUndefined()
  expect(resolveFilePath("C:/tmp/COM1.txt", undefined, windows)).toBeUndefined()
  expect(resolveFilePath("C:/tmp/launcher.exe%20", undefined, windows)).toBeUndefined()
})

test("bare paths preserve literal percent and hash characters and shell-escaped whitespace", () => {
  const width = Bun.stringWidth
  const line = "📁 saved: /tmp/My\\ Files/long%20file#1.png."
  const column = width("📁 saved: /tmp/My\\ Files/long")
  const token = barePathAt(line, column, width, false)
  expect(token).toBe("/tmp/My Files/long%20file#1.png")
  expect(resolveFilePath(token!, undefined, { ...posix, href: false })).toBe("/tmp/My Files/long%20file#1.png")
  expect(barePathAt(line, 1, width)).toBeUndefined()
  expect(barePathAt('saved: "reports/My File.txt"', 17, width)).toBe("reports/My File.txt")
  expect(barePathAt("folder\\report.txt", 9, width, true)).toBe("folder\\report.txt")
  expect(barePathAt("https://example.com/test", 10, width)).toBeUndefined()
})
