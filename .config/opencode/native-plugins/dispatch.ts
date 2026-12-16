// Native runs TUI plugins in a separate Bun host beside opencode-native.
export const native = process.execPath.endsWith("/native/opencode") || process.argv[1]?.endsWith("/host.ts")
