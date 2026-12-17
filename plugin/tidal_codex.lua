if vim.g.loaded_tidal_codex then
  return
end
vim.g.loaded_tidal_codex = true
vim.filetype.add({ extension = { tidal = "haskell", strudel = "javascript" } })
for name, fn in pairs({ Play = "play", Stop = "stop", Convert = "convert", Mixer = "open", Record = "record" }) do
  vim.api.nvim_create_user_command("Tidal" .. name, function()
    require("tidal_codex")[fn]()
  end, {})
end
vim.api.nvim_create_user_command("TidalArrange", function(opts)
  require("tidal_codex").arrange(opts.fargs)
end, { nargs = "+" })
