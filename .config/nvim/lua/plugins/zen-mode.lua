return {
  "folke/zen-mode.nvim",
  cmd = "ZenMode",
  keys = {
    { "<leader>z", "<cmd>ZenMode<cr>", desc = "Toggle Zen Mode" },
  },
  opts = {
    window = {
      width = function()
        return math.min(120, math.floor(vim.o.columns * 0.8))
      end,
      options = {
        wrap = true,
        linebreak = true,
        colorcolumn = "",
        number = false,
        relativenumber = false,
      },
    },
    plugins = {
      options = { laststatus = 0 },
    },
  },
}
