import { native } from "../../native-plugins/dispatch"

export default (native
  ? await import("../../native-plugins/better-sidechats/tui.tsx")
  : await import("./regular.tsx")).default
