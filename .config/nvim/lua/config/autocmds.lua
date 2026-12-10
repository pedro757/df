local au = vim.api.nvim_create_autocmd
local aug = vim.api.nvim_create_augroup
local map = vim.keymap.set
local cmd = vim.api.nvim_create_user_command
local buf_opts = { buffer = 0, silent = true }
local clear = { clear = true }
local HelpMappings = aug("HelpMappings", clear)

au("FileType", {
  pattern = "help",
  callback = function()
    vim.cmd([[ nnoremap <buffer> s /\|\zs\S\+\ze\|<CR>]])
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = "help",
  callback = function()
    vim.cmd([[nnoremap <buffer> S ?\|\zs\S\+\ze\|<CR>]])
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = "help",
  callback = function()
    map("n", "O", [[?'\l\{2,\}'<CR>]], buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = "help",
  callback = function()
    map("n", "o", [[/'\l\{2,\}'<CR>]], buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = "help",
  callback = function()
    map("n", "<BS>", "<C-T>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = "help",
  callback = function()
    map("n", "<cr>", "<C-]>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = {
    "ergoterm",
  },
  callback = function()
    map("t", "gq", "<cmd>q<cr>", buf_opts)
    map("t", "<c-x>", "<cmd>q<cr>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = {
    "help",
    "startuptime",
    "checkhealth",
    [[null-ls-info]],
    "lspinfo",
    "UltestSummary",
    "git",
    "man",
  },
  callback = function()
    map("n", "gq", ":bd<cr>", buf_opts)
    map("n", "<c-x>", ":bd<cr>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = {
    "harpoon",
  },
  callback = function()
    map("n", "gq", ":bd!<cr>", buf_opts)
    map("n", "<c-x>", ":bd!<cr>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = {
    "snacks_input",
  },
  callback = function()
    map({ "i", "n" }, "<c-x>", ":bd<cr>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = {
    "startuptime",
    "harpoon",
    [[null-ls-info]],
    "lspinfo",
    "snacks_input",
  },
  callback = function()
    map("n", "<c-c>", ":bd<cr>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = "harpoon",
  callback = function()
    map("n", "<c-j>", "<down>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = "harpoon",
  callback = function()
    map("n", "<c-k>", "<up>", buf_opts)
  end,
  group = HelpMappings,
})

au("FileType", {
  pattern = "harpoon",
  callback = function()
    map({ "i", "n" }, "<c-l>", require("harpoon.ui").select_menu_item, buf_opts)
  end,
  group = HelpMappings,
})

local HighlightYank = aug("HighlightYank", clear)

au({ "TextYankPost", "TextPutPost" }, {
  callback = function()
    vim.hl.hl_op({ higroup = "Search", timeout = 300 })
  end,
  group = HighlightYank,
})

local ManualFormatting = aug("ManualFormatting", clear)

au({ "BufEnter", "FileType" }, {
  callback = function()
    -- Keep the formatting width for manual use without inserting breaks while typing.
    vim.opt_local.formatoptions:remove({ "a", "c", "o", "r", "t" })
  end,
  group = ManualFormatting,
})

local TrimSpaces = aug("TrimSpaces", clear)

au("BufWritePre", {
  callback = function(args)
    -- Verbose commit messages contain diffs; do not scan or rewrite them on save.
    local filetype = vim.bo[args.buf].filetype
    if filetype == "gitcommit" or filetype == "bigfile" then
      return
    end

    local curpos = vim.api.nvim_win_get_cursor(0)
    vim.cmd([[:keepjumps keeppatterns %s/\s\+$//e]])
    vim.cmd([[:keepjumps keeppatterns silent! 0;/^\%(\n*.\)\@!/,$d]])
    local end_row = vim.api.nvim_buf_line_count(0)
    if curpos[1] > end_row then
      curpos[1] = end_row
    end
    vim.api.nvim_win_set_cursor(0, curpos)
  end,
  group = TrimSpaces,
})

local OnlyOneCursorLine = aug("OnlyOneCursorLine", clear)

local function set_editor_cursorline(enabled)
  return function()
    -- Pickers manage their own current row, even while their input has focus.
    local ft = vim.bo.filetype
    if not vim.startswith(ft, "snacks_picker_") and ft ~= "harpoon" then
      vim.wo.cursorline = enabled
    end
  end
end

au({ "WinEnter", "TermLeave" }, {
  callback = set_editor_cursorline(true),
  group = OnlyOneCursorLine,
})

au({ "WinLeave", "TermEnter" }, {
  callback = set_editor_cursorline(false),
  group = OnlyOneCursorLine,
})

-- au("BufEnter", {
--   callback = function()
--     if
--         vim.o.filetype == "oil"
--         or vim.o.filetype == "fugitive"
--         or vim.o.filetype == "help"
--         or vim.o.filetype == "lazy"
--     then
--       local stickybuf = require "stickybuf"
--       stickybuf.pin()
--     end
--   end,
-- })

local Mkdir = aug("Mkdir", clear)

au("BufWritePre", {
  callback = function()
    if vim.o.filetype == "oil" or vim.o.filetype == "fugitive" then
      return
    end
    local dir = vim.fn.expand("<afile>:p:h")
    if vim.fn.isdirectory(dir) == 0 then
      vim.fn.mkdir(dir, "p")
    end
  end,
  group = Mkdir,
})

au({ "BufNewFile", "BufRead" }, {
  pattern = "/dev/shm/gopass*",
  callback = function()
    vim.opt.swapfile = false
    vim.opt.backup = false
    vim.opt.undofile = false
    vim.opt.shada = ""
  end,
})

cmd("WW", "SudoWrite", {})
cmd("DiffSaved", function()
  vim.fn.DiffWithSaved()
end, {})
cmd("Dotfiles", "call FugitiveDetect(expand('~/.dotfiles'))", {})
-- Only bare :G opens the picker; preserve Fugitive's normal command syntax.
vim.cmd([[
  command! -bang -nargs=? -range=-1 -complete=customlist,fugitive#Complete G
    \ if <bang>0 || +"<range>" || !empty("<mods>") || !empty(<q-args>)
    \ | exe fugitive#Command(<line1>, <count>, +"<range>", <bang>0, "<mods>", <q-args>)
    \ | else | execute 'lua require("config.fugitive").select_status()' | endif
]])
cmd("Worktree", function()
  require("config.worktree").open_menu()
end, { desc = "Open git worktree menu" })

-- listen lsp-progress event and refresh lualine
vim.api.nvim_create_augroup("lualine_augroup", { clear = true })
vim.api.nvim_create_autocmd("User", {
  group = "lualine_augroup",
  pattern = "LspProgressStatusUpdated",
  callback = require("lualine").refresh,
})

local BigFile = aug("BigFile", clear)

au("BufEnter", {
  callback = function()
    if vim.o.filetype == "bigfile" then
      vim.cmd([[SupermavenStop]])
    end
  end,
  group = BigFile,
})
au("BufLeave", {
  callback = function()
    if vim.o.filetype == "bigfile" then
      vim.cmd([[SupermavenStart]])
    end
  end,
  group = BigFile,
})

vim.api.nvim_create_autocmd("FileType", {
  pattern = "markdown",
  callback = function()
    vim.opt_local.textwidth = 80
    vim.opt_local.wrapmargin = 80
  end,
})

-- Layout-preserving buffer delete function
local function smart_bd(opts)
  local force = opts.bang and "!" or ""
  local target_buf = vim.api.nvim_get_current_buf()

  -- Check unsaved changes if not using !
  if not opts.bang and vim.bo[target_buf].modified then
    vim.api.nvim_echo(
      { { "E89: No write since last change (add ! to override)", "ErrorMsg" } },
      true,
      {}
    )
    return
  end

  -- Switch buffer in the current window before deleting
  local alt_buf = vim.fn.bufnr("#")
  if
      alt_buf > 0
      and vim.api.nvim_buf_is_valid(alt_buf)
      and vim.bo[alt_buf].buflisted
  then
    vim.cmd("buffer " .. alt_buf)
  else
    local switched = pcall(vim.cmd, "bprevious")
    if not switched then
      local empty_buf = vim.api.nvim_create_buf(true, false)
      vim.api.nvim_win_set_buf(0, empty_buf)
    end
  end

  -- :bprevious can succeed without switching when there is no other buffer.
  if vim.api.nvim_get_current_buf() == target_buf then
    local empty_buf = vim.api.nvim_create_buf(true, false)
    vim.api.nvim_win_set_buf(0, empty_buf)
  end

  -- Temporary buffers (such as Fugitive views) may delete or wipe themselves on leave.
  if
      vim.api.nvim_buf_is_valid(target_buf)
      and (vim.api.nvim_buf_is_loaded(target_buf) or vim.bo[target_buf].buflisted)
  then
    vim.cmd("bdelete" .. force .. " " .. target_buf)
  end
end

-- Command abbreviations to hook into :bd and :bw without breaking muscle memory
vim.cmd([[
  cnoreabbrev <expr> bd (getcmdtype() == ':' && getcmdline() ==# 'bd') ? 'SmartBD' : 'bd'
  cnoreabbrev <expr> bd! (getcmdtype() == ':' && getcmdline() ==# 'bd!') ? 'SmartBD!' : 'bd!'
  cnoreabbrev <expr> bw (getcmdtype() == ':' && getcmdline() ==# 'bw') ? 'SmartBD' : 'bw'
  cnoreabbrev <expr> bw! (getcmdtype() == ':' && getcmdline() ==# 'bw!') ? 'SmartBD!' : 'bw!'
]])

-- Register custom command
vim.api.nvim_create_user_command("SmartBD", smart_bd, { bang = true })
