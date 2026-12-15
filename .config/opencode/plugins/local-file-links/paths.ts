import { homedir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const drivePath = /^[a-z]:[\\/]/i
const uncPath = /^[\\/]{2}/
const wslShare = /^\\\\(?:wsl\.localhost|wsl\$)\\([^\\]+)(?:\\|$)/i
const scheme = /^[a-z][a-z0-9+.-]*:/i
const control = /[\x00-\x1f\x7f]/
const windowsDevice = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/i

export function isWebLink(href: string) {
  if (!URL.canParse(href)) return false
  const protocol = new URL(href).protocol
  return protocol === "http:" || protocol === "https:"
}

export function windowsLocalPath(value: string) {
  if (control.test(value)) return
  const target = value.replaceAll("/", "\\")
  const share = wslShare.exec(target)
  if (!share && !drivePath.test(target)) return
  const invalidName = (part: string) => /[<>:"|?*]/.test(part) || /[ .]$/.test(part) || windowsDevice.test(part)
  if (share && invalidName(share[1]!)) return
  let depth = 0
  for (const part of target.slice(share?.[0].length ?? 3).split("\\")) {
    if (!part || part === ".") continue
    if (part === "..") {
      // An explicit WSL share must stay within the named distribution.
      if (share && depth === 0) return
      depth = Math.max(0, depth - 1)
    } else {
      // Win32 can reinterpret device names, alternate data streams and trailing dots/spaces.
      if (invalidName(part)) return
      depth++
    }
  }
  return path.win32.normalize(target)
}

export function resolveFilePath(
  value: string,
  base?: string,
  { windows = process.platform === "win32", wsl = false, href = true } = {},
) {
  if (!value || control.test(value)) return
  if (/^file:/i.test(value)) {
    if (!/^file:\/\//i.test(value)) return
    try {
      const url = new URL(value)
      if (url.hostname && (!windows || !["wsl.localhost", "wsl$"].includes(url.hostname))) return
      const windowsURL = windows || (wsl && /^\/[a-z]:\//i.test(url.pathname))
      const decoded = fileURLToPath(url, { windows: windowsURL })
      if (control.test(decoded)) return
      if (uncPath.test(decoded) && !url.hostname) return
      return windowsURL ? windowsLocalPath(decoded) : decoded
    } catch {
      return
    }
  }
  if (scheme.test(value) && !drivePath.test(value)) return

  let target = href ? value.split(/[?#]/, 1)[0]! : value
  if (href) {
    try {
      target = decodeURIComponent(target)
    } catch {
      // A raw '%' in a Markdown destination can be part of the filename.
    }
  }
  if (!target || control.test(target)) return
  const paths = windows ? path.win32 : path.posix
  if (target.startsWith("~/") || (windows && target.startsWith("~\\"))) {
    target = paths.join(homedir(), target.slice(2))
  }
  if (uncPath.test(target)) return windows ? windowsLocalPath(target) : undefined
  if (drivePath.test(target)) return windows || wsl ? windowsLocalPath(target) : undefined
  if (scheme.test(target)) return
  if (windows) {
    // Keep the original segments until after validation; resolve() would erase
    // device-like segments and allow a relative path to escape a WSL share.
    if (!base || !windowsLocalPath(base)) return
    if (/^[\\/]/.test(target)) {
      if (!drivePath.test(base)) return
      return windowsLocalPath(base.slice(0, 2) + target)
    }
    return windowsLocalPath(`${base}\\${target}`)
  }
  if (paths.isAbsolute(target)) return target
  if (!base || !paths.isAbsolute(base) || uncPath.test(base)) return
  return paths.resolve(base, target)
}

export function filePosition(value: string) {
  const match = /(?::([1-9]\d*)(?::([1-9]\d*))?:?|#L([1-9]\d*)(?:C([1-9]\d*))?(?:-L?\d+)?)$/i.exec(value)
  if (!match) return { path: value }
  const line = Number(match[1] ?? match[3])
  const column = Number(match[2] ?? match[4] ?? 1)
  if (line > 2147483647 || column > 2147483647) return { path: value }
  return { path: value.slice(0, match.index), position: { line, column } }
}

// Use the logical line so terminal wrapping never splits the filename.
export function barePathAt(
  line: string,
  column: number,
  width: (text: string) => number,
  windows = process.platform === "win32",
) {
  const tokens = /"([^"]+)"|'([^']+)'|`([^`]+)`|(?:\\[ ()[\]]|[^\s"'`()[\]<>])+/g
  for (const match of line.matchAll(tokens)) {
    const quoted = match[1] ?? match[2] ?? match[3]
    const token = quoted ?? match[0].replace(/[.,;!]+$/, "")
    const { path, position } = filePosition(token)
    if (!/^file:\/\//i.test(path) && scheme.test(path) && !drivePath.test(path)) continue
    if (!position && !token.includes("/") && !(windows && token.includes("\\"))) continue
    const start = width(line.slice(0, match.index)) + (quoted ? 1 : 0)
    if (column < start || column >= start + width(token)) continue
    const windowsPath = drivePath.test(token) || (windows && !token.includes("/"))
    return quoted ?? (windowsPath ? token : token.replace(/\\([ ()[\]])/g, "$1"))
  }
}
