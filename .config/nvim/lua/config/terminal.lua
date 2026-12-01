local M = {}
local pending_deletions = setmetatable({}, { __mode = "k" })

function M.is_registered(item)
  local term = item and item.item
  return term ~= nil and require("ergoterm").get(term.id) == term
end

function M.reset_delete_confirmation(picker, item)
  local pending = pending_deletions[picker]
  if pending and (not item or pending.term ~= item.item) then
    pending_deletions[picker] = nil
  end
end

function M.delete_selected(picker, item)
  if not M.is_registered(item) then
    return
  end
  local term = item.item
  local pending = pending_deletions[picker]
  local now = vim.uv.hrtime()
  if not pending or pending.term ~= term or now >= pending.expires then
    pending_deletions[picker] = { term = term, expires = now + 2e9 }
    local warning = term:is_started() and " (stops its running process)" or ""
    vim.notify(
      "Press Ctrl+X again within 2s to delete terminal " .. term.name .. warning,
      vim.log.levels.WARN
    )
    return
  end

  pending_deletions[picker] = nil
  local buf = term:get_state("bufnr")
  if buf and vim.api.nvim_buf_is_valid(buf) then
    Snacks.bufdelete({ buf = buf, force = true, wipe = true })
  end
  term:cleanup({ force = true })
  picker:refresh()
end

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
