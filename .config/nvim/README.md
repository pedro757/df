# 💤 LazyVim

A starter template for [LazyVim](https://github.com/LazyVim/LazyVim).
Refer to the [documentation](https://lazyvim.github.io/installation) to get started.

## Reuse Neovim for desktop file opens

With `~/.local/bin` on the desktop session's `PATH`, install user overrides for
the Neovim and Omarchy editor desktop entries:

```sh
nvim-workspace-open --install
```

The overrides keep your existing `xdg-open` defaults. If a file's default is
Neovim (directly or via Omarchy's editor), the handler reuses Neovim on the
active Hyprland workspace and switches linked Git worktrees like `<leader>gw`.
If no Neovim is running on that workspace, it opens a new Neovim there.

If TSX currently opens in a browser, explicitly associate its detected MIME
types with Neovim reuse:

```sh
xdg-mime default nvim-workspace-open.desktop text/javascript application/x-tiled-tsx
```
