import { execFile, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { realpath, stat } from "node:fs/promises"
import { release } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { windowsLocalPath } from "./paths"

const exec = promisify(execFile)
const windows = process.platform === "win32"
export const wsl = process.platform === "linux" && /microsoft|wsl/i.test(release())
const powerShellPath = "System32\\WindowsPowerShell\\v1.0\\powershell.exe"
const launcher = /\.(?:app|appimage|bat|cmd|command|desktop|exe|inetloc|lnk|msi|scpt|url|webloc)(?:[\\/]|$)/i
const windowsLauncher =
  /\.(?:appinstaller|application|appref-ms|com|cpl|hta|js|jse|msc|msp|pif|ps1|reg|scr|sct|shb|vb|vbe|vbs|ws|wsc|wsf|wsh)(?:[\\/]|$)/i

function isLauncher(target: string, onWindows: boolean) {
  return launcher.test(target) || (onWindows && windowsLauncher.test(target))
}

function launch(command: string, args: string[], cwd?: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "ignore", detached: !windows, windowsHide: true })
    child.once("error", reject)
    child.once("close", (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${path.basename(command)} exited ${code ?? "without a status"}.`))
    })
    if (!windows) child.unref()
  })
}

function powershell(command: string, target: string, cwd?: string) {
  // Embed the path as data, never as PowerShell syntax.
  const data = Buffer.from(target, "utf8").toString("base64")
  const script = `$ErrorActionPreference = 'Stop'; $file = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${data}')); Start-Process -FilePath $file`
  return launch(
    command,
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
    cwd,
  )
}

async function wslPath(flag: "-aw" | "-au", target: string) {
  const { stdout } = await exec("wslpath", [flag, target], { encoding: "utf8", timeout: 3000 })
  return stdout.replace(/\r?\n$/, "")
}

export async function openLocalFile(target: string, position?: { line: number; column: number }) {
  const local = wsl && /^[a-z]:[\\/]/i.test(target) ? await wslPath("-au", target) : target
  const canonical = await realpath(local)
  if (windows && !windowsLocalPath(canonical)) throw new Error("This link points outside the local filesystem.")
  if (isLauncher(target, windows) || isLauncher(canonical, windows)) {
    throw new Error("This link points to a launcher or executable.")
  }
  const info = await stat(canonical)
  if (!info.isDirectory() && !info.isFile()) {
    throw new Error("This link does not point to a regular file or directory.")
  }
  const executable = info.isFile() && (info.mode & 0o111) !== 0

  if (windows) {
    const command = path.join(process.env.SystemRoot || "C:\\Windows", powerShellPath)
    return powershell(command, canonical)
  }
  if (
    wsl &&
    !process.env.SSH_CONNECTION &&
    !process.env.SSH_CLIENT &&
    !process.env.SSH_TTY &&
    !process.env.container &&
    !existsSync("/.dockerenv") &&
    !existsSync("/run/.containerenv")
  ) {
    const launchInfo = await Promise.all([
      wslPath("-au", `C:\\Windows\\${powerShellPath}`),
      wslPath("-aw", canonical),
    ]).catch(() => undefined)
    if (launchInfo) {
      const [command, target] = launchInfo
      // DrvFs can give every file execute bits, even images and documents.
      // The Windows association, rather than those bits, controls this launch.
      if (
        (!executable || /^[a-z]:[\\/]/i.test(target)) &&
        existsSync(command) &&
        windowsLocalPath(target) &&
        !isLauncher(target, true)
      ) {
        // PowerShell cannot inherit a working directory in an inaccessible WSL share.
        try {
          await powershell(command, target, path.dirname(command))
          return
        } catch {
          // Interop may be unavailable even if the Windows executable is mounted.
        }
      }
    }
  }
  if (executable) throw new Error("This link points to an executable file.")
  if (position && info.isFile() && process.platform === "linux" && !wsl) {
    return launch("nvim-workspace-open", ["--goto", `${position.line}:${position.column}`, canonical])
  }
  return launch(process.platform === "darwin" ? "/usr/bin/open" : "xdg-open", [canonical])
}
