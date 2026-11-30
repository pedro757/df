# 💤 LazyVim

A starter template for [LazyVim](https://github.com/LazyVim/LazyVim).
Refer to the [documentation](https://lazyvim.github.io/installation) to get started.

## Open TSX in the current Hyprland workspace

With `~/.local/bin` on the desktop session's `PATH`, register the file handler:

```sh
xdg-mime default nvim-workspace-open.desktop text/javascript application/x-tiled-tsx
```

These are the MIME types desktop openers can report for `.tsx`; this also
affects JavaScript files detected as `text/javascript`. The handler reuses a
running Neovim on the active Hyprland workspace and uses the same switch as
`<leader>gw` for linked Git worktrees. If no Neovim is running on that workspace,
it reports an error.
