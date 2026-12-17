local api = vim.api
local M = {}
local entry = vim.fn.fnamemodify(debug.getinfo(1, "S").source:sub(2), ":p:h:h") .. "/studio/main.js"
local ns = api.nvim_create_namespace("tidal_codex")
local job, source, buf, win, state
local palette = { "#42e4cc", "#ff84af", "#ffc668", "#79aaff", "#c294ff", "#b3e976", "#fa9372", "#74dafa" }
local function colors()
  local function hl(name, fg, bg, bold)
    api.nvim_set_hl(0, "Deck" .. name, { fg = fg, bg = bg, bold = bold })
  end
  hl("Base", "#dbe5fc", "#101421")
  hl("Off", "#354461")
  hl("Dim", "#8492b0")
  hl("Bright", "#f4f7ff", nil, true)
  hl("On", "#0b1821", "#4be3c2", true)
  hl("Hot", "#ff658e", nil, true)
  hl("Wait", "#ffcf6d", nil, true)
  hl("Row", nil, "#1c263c")
  for i, c in ipairs(palette) do
    hl(i, c, nil, true)
    hl("Pulse" .. i, "#101421", c, true)
  end
end
local function warn(msg)
  vim.notify("Tidal · " .. msg, vim.log.levels.ERROR)
end
local function visible()
  return win and api.nvim_win_is_valid(win) and api.nvim_win_get_buf(win) == buf
end
local function message(data)
  if not job then
    return warn("Usa :TidalPlay in un file .tidal o .strudel")
  end
  vim.fn.chansend(job, vim.json.encode(data) .. "\n")
end
local function send(data)
  if not job then
    local partial, err = "", ""
    job = vim.fn.jobstart({ "node", entry }, {
      env = vim.g.tidal_samples and { TIDAL_SAMPLES = vim.json.encode(vim.g.tidal_samples) } or nil,
      on_stdout = function(_, lines)
        lines[1] = partial .. lines[1]
        partial = table.remove(lines)
        for _, line in ipairs(lines) do
          local ok, s = pcall(vim.json.decode, line)
          if ok then
            if s.error then
              warn(s.error)
            elseif s.saved then
              vim.notify("WAV · " .. s.saved)
            else
              state = s
              M.draw()
            end
          end
        end
      end,
      on_stderr = function(_, lines)
        err = (err .. table.concat(lines, "\n")):sub(-1500)
      end,
      on_exit = function(_, code)
        job = nil
        if vim.v.exiting == vim.NIL then
          warn("Motore terminato (" .. code .. "). Verifica npm ci e dispositivo audio.\n" .. err)
        end
      end,
    })
    if job <= 0 then
      job = nil
      return warn("Serve Node.js 22+")
    end
  end
  message(data)
end
api.nvim_create_autocmd("VimLeavePre", {
  callback = function()
    if job then
      vim.fn.chanclose(job, "stdin")
      vim.fn.jobwait({ job }, 700)
    end
  end,
})
local function read()
  local b = api.nvim_get_current_buf()
  if b == buf then
    b = source
  end
  if not b or not api.nvim_buf_is_loaded(b) then
    warn("Apri un pattern")
    return
  end
  local ext = vim.fn.fnamemodify(api.nvim_buf_get_name(b), ":e")
  if ext ~= "tidal" and ext ~= "strudel" then
    warn("Usa .tidal o .strudel")
    return
  end
  return table.concat(api.nvim_buf_get_lines(b, 0, -1, false), "\n"), ext, b
end
function M.convert()
  local text, ext, b = read()
  if not text then
    return
  end
  local result = vim.system({ "node", entry, "convert", ext }, { stdin = text, text = true }):wait()
  if result.code ~= 0 then
    return warn(result.stderr)
  end
  local path = vim.fn.fnamemodify(api.nvim_buf_get_name(b), ":r") .. (ext == "tidal" and ".strudel" or ".tidal")
  vim.cmd("vnew")
  if vim.fn.filereadable(path) == 0 and vim.fn.bufnr(path) == -1 then
    api.nvim_buf_set_name(0, path)
  else
    vim.notify("Destinazione esistente. Salva con :saveas nome." .. (ext == "tidal" and "strudel" or "tidal"))
  end
  vim.bo.filetype = ext == "tidal" and "javascript" or "haskell"
  api.nvim_buf_set_lines(0, 0, -1, false, vim.split(vim.trim(result.stdout), "\n", { plain = true }))
end
function M.play()
  local text, ext, b = read()
  if not text then
    return
  end
  source = b
  send({ action = "play", text = text, tidal = ext == "tidal" })
  if job then
    M.open()
  end
end
function M.stop()
  if job then
    message({ action = "stop" })
  end
end
function M.record()
  message({ action = "record", path = vim.fn.getcwd() .. os.date("/tidal-%Y%m%d-%H%M%S.wav") })
end
function M.arrange(args)
  local order = {}
  for _, n in ipairs(args) do
    if not n:match("^[1-8]$") then
      return warn("Usa numeri scena 1–8")
    end
    table.insert(order, tonumber(n) - 1)
  end
  message({ action = "order", order = order })
end

-- Two x samples per braille cell. The vertical scale follows signed PCM.
local function scope(wave, width, peak)
  local glyphs = {}
  local dots = { { 1, 2, 4, 64 }, { 8, 16, 32, 128 } }
  for x = 0, width - 1 do
    local mask = 0
    for side = 1, 2 do
      local v = wave[1 + math.floor((2 * x + side - 1) * #wave / (2 * width))] or 0
      local y = math.max(1, math.min(4, math.floor(2.5 - v / math.max(2, peak * 42))))
      mask = mask + dots[side][y]
    end
    glyphs[x + 1] = vim.fn.nr2char(10240 + mask)
  end
  return table.concat(glyphs)
end
local function channel()
  if not visible() or not state then
    return
  end
  local c = state.channels[api.nvim_win_get_cursor(win)[1] - 3]
  if c then
    return c.id
  end
end
function M.draw()
  if not visible() or not state then
    return
  end
  local s = state
  local w = api.nvim_win_get_width(win)
  local lines, marks = {}, {}
  local function row()
    table.insert(lines, "")
  end
  local function add(str, group)
    local n = #lines
    local start = #lines[n]
    lines[n] = lines[n] .. str
    if group then
      table.insert(marks, { n - 1, start, #lines[n], "Deck" .. group })
    end
  end
  row()
  add("  TIDAL  /  ", "Bright")
  add(s.playing and " ▶ LIVE " or " ■ STOP ", s.playing and "On" or "Dim")
  add(("  %g BPM    %03d.%d  "):format(s.bpm, s.bar, 1 + math.floor(s.phase * 4)), "Bright")
  for i = 0, 15 do
    add(i % 4 == 0 and "▮" or "▪", i <= s.phase * 16 and "1" or "Dim")
  end
  add(("   OUT %3d%%"):format(math.floor(s.master * 100 + 0.5)), "Dim")
  if s.recording then
    add("  ● REC", "Hot")
  end
  if s.queued then
    add("  ◷", "Wait")
  end
  row()
  add("  SCENES   ", "Dim")
  for i, name in ipairs(s.scenes) do
    local active = true
    for _, c in ipairs(s.channels) do
      if c.scene ~= i - 1 then
        active = false
      end
    end
    add(" " .. i .. " " .. vim.fn.strcharpart(name, 0, 10) .. " ", active and "On" or "Bright")
  end
  if #s.order > 0 then
    add("  ↻ " .. table.concat(s.order, "·"), "Wait")
  end
  row()
  local slots = #s.scenes * 2
  local wide = w >= 91
  local width = math.max(5, math.min(64, w - slots - (wide and 67 or 45)))
  add("  CH  ", "Dim")
  add(slots == 2 and "CL" or "BANK" .. string.rep(" ", slots - 4), "Dim")
  add(" SOURCE     ", "Dim")
  add("SIGNAL" .. string.rep(" ", math.max(0, width - 6)), "Dim")
  add("  LEVEL     M S   VOL", "Dim")
  if wide then
    add("   PAN    LPF   SEND", "Dim")
  end
  for _, c in ipairs(s.channels) do
    row()
    local color = tostring((c.id - 1) % 8 + 1)
    local lit = c.peak > 0.008 and color or "Dim"
    add(("  %02d  "):format(c.id), c.peak > 0.23 and "Pulse" .. color or color)
    for i, filled in ipairs(c.slots) do
      local active = i - 1 == c.scene
      local pending = i - 1 == c.queued
      add(
        pending and "◷ " or filled and (active and "▶ " or "▪ ") or "· ",
        pending and "Wait" or active and color or "Dim"
      )
    end
    local name = vim.fn.strcharpart(c.label, 0, 9)
    add(" " .. name .. string.rep(" ", math.max(1, 11 - vim.fn.strdisplaywidth(name))), c.mute and "Dim" or "Bright")
    add(scope(c.wave, width, c.peak), lit)
    add("  ")
    for i = 1, 8 do
      add("▮", math.sqrt(c.peak) * 10 >= i and (i == 8 and "Hot" or color) or "Off")
    end
    add(c.mute and "  M " or "  · ", c.mute and "Hot" or "Dim")
    add(c.solo and "S " or "· ", c.solo and "Wait" or "Dim")
    add(("%4.0f%%"):format(c.volume * 100), "Bright")
    if wide then
      add(("  %+4.0f  %5.0f  %4.0f%%"):format(c.pan * 100, c.cutoff, c.send * 100), "Dim")
    end
  end
  row()
  add("  1–8 scene   g1–g8 clip   m mute   s solo   ± vol   [ ] pan   r rec   x stop   q hide", "Dim")
  row()
  add("  , . bpm     < > master   z a LPF   d f delay   Enter reload   :TidalArrange 1 1 2 3", "Dim")
  local first = api.nvim_buf_line_count(buf) == 1
  vim.bo[buf].modifiable = true
  api.nvim_buf_set_lines(buf, 0, -1, false, lines)
  vim.bo[buf].modifiable = false
  api.nvim_buf_clear_namespace(buf, ns, 0, -1)
  for _, m in ipairs(marks) do
    api.nvim_buf_set_extmark(buf, ns, m[1], m[2], { end_col = m[3], hl_group = m[4] })
  end
  if first and #s.channels > 0 then
    api.nvim_win_set_cursor(win, { 4, 0 })
  end
  local h = math.min(#lines, math.max(5, math.floor(vim.o.lines * 0.52)))
  if api.nvim_win_get_height(win) ~= h then
    api.nvim_win_set_height(win, h)
  end
end
function M.open()
  if visible() then
    return
  end
  colors()
  local prev = api.nvim_get_current_win()
  vim.cmd("botright 9new")
  win = api.nvim_get_current_win()
  buf = api.nvim_get_current_buf()
  vim.bo.buftype = "nofile"
  vim.bo.bufhidden = "wipe"
  vim.bo.swapfile = false
  vim.bo.undolevels = -1
  vim.wo.number = false
  vim.wo.relativenumber = false
  vim.wo.signcolumn = "no"
  vim.wo.wrap = false
  vim.wo.cursorline = true
  vim.wo.winhighlight = "Normal:DeckBase,NormalNC:DeckBase,CursorLine:DeckRow"
  vim.wo.statusline = "  TIDAL   /   SESSION"
  api.nvim_buf_set_lines(buf, 0, -1, false, { "  TIDAL   /   :TidalPlay" })
  vim.bo.modifiable = false
  local function map(key, fn)
    vim.keymap.set("n", key, fn, { buffer = buf, nowait = true })
  end
  map("q", function()
    api.nvim_win_close(win, true)
  end)
  map("x", M.stop)
  map("r", M.record)
  map("<CR>", M.play)
  for i = 1, 8 do
    map(tostring(i), function()
      message({ action = "launch", scene = i - 1 })
    end)
    map("g" .. i, function()
      local id = channel()
      if id then
        message({ action = "launch", scene = i - 1, id = id })
      end
    end)
  end
  for key, op in pairs({
    m = { "mute" },
    s = { "solo" },
    ["+"] = { "volume", 0.05 },
    ["-"] = { "volume", -0.05 },
    ["["] = { "pan", -0.1 },
    ["]"] = { "pan", 0.1 },
    [","] = { "bpm", -1 },
    ["."] = { "bpm", 1 },
    ["<lt>"] = { "master", -0.05 },
    [">"] = { "master", 0.05 },
    z = { "cutoff", 0.7 },
    a = { "cutoff", 1 / 0.7 },
    d = { "send", -0.1 },
    f = { "send", 0.1 },
  }) do
    map(key, function()
      message({ action = "mix", id = channel(), key = op[1], delta = op[2] })
    end)
  end
  M.draw()
  api.nvim_set_current_win(prev)
end
return M
