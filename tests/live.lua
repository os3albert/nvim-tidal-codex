local api = vim.api
local function run()
  vim.cmd("TidalConvert")
  assert(vim.bo.filetype == "javascript" and vim.bo.modified)
  assert(api.nvim_buf_get_name(0) == "")
  assert(api.nvim_buf_get_lines(0, 2, 3, false)[1]:match("d1:"))
  vim.cmd("bwipeout!")
  vim.cmd("TidalPlay")
  vim.cmd("wincmd j")
  local function line(n)
    return api.nvim_buf_get_lines(0, n - 1, n, false)[1] or ""
  end
  local function await(n, match)
    assert(
      vim.wait(4000, function()
        return line(n):match(match)
      end, 20),
      line(n) .. " missing " .. match
    )
  end
  await(1, "LIVE")
  await(4, "bd")
  assert(api.nvim_win_get_cursor(0)[1] == 4)
  vim.cmd("normal m")
  await(4, " M ")
  vim.cmd("normal g2")
  await(4, "◷")
  vim.cmd("TidalArrange 1 2 3")
  await(2, "1·2·3")
  vim.cmd("TidalStop")
  await(1, "STOP")
  assert(vim.v.errmsg == "", vim.v.errmsg)
end
local ok, msg = pcall(run)
if not ok then
  print(msg)
  vim.cmd("cquit")
end
print("Neovim integration OK")
vim.cmd("qa!")
