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
  config = function(_, opts)
    local zen = require("zen-mode")
    local view = require("zen-mode.view")
    zen.setup(opts)

    vim.api.nvim_create_autocmd("CmdlineLeave", {
      group = vim.api.nvim_create_augroup("ZenModeQuit", { clear = true }),
      pattern = ":",
      callback = function()
        if vim.v.event.abort or vim.api.nvim_get_current_win() ~= view.win then
          return
        end

        local ok, command = pcall(vim.api.nvim_parse_cmd, vim.fn.getcmdline(), {})
        if not ok or (command.cmd ~= "quit" and command.cmd ~= "wq") then
          return
        end

        -- Leave the float before Neovim picks the window to quit.
        local buf = vim.api.nvim_get_current_buf()
        if vim.api.nvim_win_get_buf(view.parent) ~= buf then
          vim.api.nvim_win_set_buf(view.parent, buf)
        end
        zen.close()
      end,
    })
  end,
}
