local M = {}

function M.new_in_worktree()
  local win = vim.api.nvim_get_current_win()
  local worktree = require("config.worktree")
  worktree.select_directory(function(dir, picked)
    -- The picker closes asynchronously; replace the window that launched it.
    if not vim.api.nvim_win_is_valid(win) then
      return
    end
    vim.api.nvim_set_current_win(win)
    if picked then
      worktree.switch_to(dir)
    end
    require("ergoterm").Terminal:new({
      cmd = "fish",
      dir = vim.fn.fnameescape(dir),
      layout = "window",
    }):focus()
  end)
end

return M
