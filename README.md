# nvim-tidal-codex

Scrivi in un buffer Neovim, invia i pattern al motore locale e passa da una scena all’altra a tempo. Il mixer disegna le onde dai campioni audio dei singoli canali. Il colore del numero reagisce ai picchi.

![Mixer di Afterglow con la seconda scena attiva](examples/session.png)

## Prima sessione

Servono Neovim 0.10+, Node.js 22+ con npm, un terminale UTF-8 con colori a 24 bit e un dispositivo audio. Per vedere tutti i controlli usa almeno 110 colonne. Nel progetto estratto esegui

```sh
npm ci
nvim --clean --cmd 'set rtp+=.' --cmd 'set termguicolors' examples/afterglow.tidal
```

1. Digita `:TidalPlay`. Lascia il cursore nel codice per modificare una nota o un ritmo. Ripeti il comando per applicare il buffer alla prossima battuta, anche senza salvarlo.
2. Passa al mixer con `Ctrl-W j`. Premi `2` per lanciare Flare. Seleziona un canale con `j/k` e premi `g1` per riprendere solo la sua clip da Orbit. Uno slot vuoto silenzia il canale.
3. Prova `:TidalArrange 1 1 2 3`. Ogni numero dura una battuta in 4/4. Il giro si ripete fino al lancio manuale o allo stop.
4. Registra con `r`, premi di nuovo `r` per chiudere il WAV e `x` per fermare il set.

Per installare il plugin locale con lazy.nvim, cambia il percorso in questa configurazione. Esegui `npm ci` nella cartella del plugin dopo ogni aggiornamento delle dipendenze.

```lua
return {
  dir = vim.fn.expand("~/src/nvim-tidal-codex"),
  lazy = false,
  config = function()
    vim.opt.termguicolors = true
    -- Facoltativo, abilita anche i comandi TidalCycles originali
    -- require("tidal").setup({})
  end,
}
```

## Controlli

| Comando | Risultato |
|---|---|
| `:TidalPlay` | Carica tutto il buffer .tidal o .strudel e apre il mixer. Invio dal mixer ricarica la sorgente. |
| `:TidalMixer` | Riapre il pannello chiuso con q. Il suono continua quando lo nascondi. |
| `:TidalStop` | Ferma audio e registrazione. Azzera tempo trascorso e sequenza. |
| `:TidalRecord` | Alterna registrazione e salvataggio in tidal-AAAAMMGG-HHMMSS.wav nella directory corrente. PCM 16 bit, stereo, 44,1 kHz. |
| `:TidalArrange 1 2 2 3` | Mette in coda una sequenza ciclica di scene. |
| `:TidalConvert` | Apre una traduzione in uno split modificabile. Salva con :w. Se esiste già una destinazione usa :saveas con un nome libero. |

| Tasti nel mixer | Funzione |
|---|---|
| 1–8 / g1–g8 | Scena intera / clip del canale selezionato, alla battuta successiva |
| m / s | Mute / solo, anche su più tracce |
| + / - e [ / ] | Volume e posizione stereo del canale |
| z / a e d / f | Frequenza del passa-basso e quantità di delay sincronizzato |
| , / . e < / > | BPM alla prossima battuta e livello master |
| r / x / q | Registra / ferma / nasconde |

Le regolazioni del mixer restano nella sessione Neovim. Per riprodurre le impostazioni in futuro, scrivi i parametri nel pattern. I canali sono numerati da 1 a 16 e le scene da 1 a 8.

## Linguaggio comune

```haskell
setcps 0.5
-- scene Orbit
d1 $ s "bd*4" # gain 0.9
d2 $ fast 2 $ note "c3 eb3 g3 ~" # s "triangle" # lpf 1200
```

```js
setcpm(30)
// scene Orbit
d1: s("bd*4").gain(0.9)
d2: note("c3 eb3 g3 ~").s("triangle").lpf(1200).fast(2)
```

- Una traccia per riga, virgolette doppie. In Strudel sono accettate anche righe senza etichetta e `$:`. Le righe di commento che iniziano con `scene` separano le scene nel plugin. Gli altri commenti e la formattazione si perdono nella traduzione. All’esterno del plugin esegui una scena alla volta.
- Mini-notazione con il parser ufficiale `@strudel/mini`. Prova suddivisioni, pause, accordi, alternanze e ripetizioni come negli esempi. Un ciclo vale quattro pulsazioni. Tempo globale da 30 a 300 BPM, predefinito 120. Usa un solo tempo per file.
- Trasformazioni `fast`, `slow`, `rev`. Parametri numerici costanti `gain`, `pan`, `lpf` o `cutoff`, `delay`, `speed`. Il sintetizzatore interpreta le note numeriche come MIDI e c4 come Do centrale.
- Percussioni sintetizzate bd, sd, cp, hh, oh. Oscillatori sine, triangle, square, sawtooth. Il timbro, le ottave e gli effetti possono differire dai motori esterni. La conversione mantiene il testo della mini-notazione. La disponibilità degli strumenti viene controllata in riproduzione.
- Il motore interno non esegue Haskell o JavaScript arbitrari. Costrutti come funzioni personalizzate, stack multilinea e modulazioni arbitrarie richiedono i rispettivi ambienti nativi. Per TidalCycles completo rimane disponibile il [plugin originale](UPSTREAM.md) con GHCi e SuperDirt. I comandi originali, ad esempio `:TidalLaunch`, usano un percorso audio separato dal mixer.
- Funzioni da sessione live, senza timeline grafica, time stretching, hosting VST, MIDI esterno o importazione di progetti Ableton Live.

## Campioni personali

Prima del primo avvio configura percorsi assoluti nel tuo init.lua. I campioni vengono caricati una volta, convertiti in mono e riprodotti per intero. I nomi configurati hanno priorità sui suoni interni.

```lua
vim.g.tidal_samples = {
  bd = vim.fn.expand("~/Samples/Kick.wav"),
  ["vox:2"] = vim.fn.expand("~/Samples/Voice.wav"),
}
```

Usa `s("bd vox:2")` o `s "bd vox:2"`. Per un campione melodico il riferimento è c4. Per il rendering da shell imposta la variabile TIDAL_SAMPLES con una mappa JSON equivalente.

## Esportazione e test

Puoi produrre un WAV anche senza scheda audio. Indica una scena per ogni battuta. Il file di destinazione deve essere nuovo.

```sh
node studio/render.js examples/afterglow.strudel mix.wav 1 1 1 1 2 2 3 3 2 2 1 3
npm test
TIDAL_SILENT=1 nvim --clean -n --headless --cmd 'set rtp+=. lines=35 columns=114' examples/afterglow.tidal +'luafile tests/live.lua'
```

TIDAL_SILENT=1 usa un dispositivo virtuale. Per ascoltare, lascia la variabile disattivata ed esegui Neovim sulla macchina collegata alle casse. In una sessione SSH l’audio viene generato sull’host remoto.

## Origine e licenze

Basato su [grddavies/tidal.nvim](https://github.com/grddavies/tidal.nvim) al commit fa4673e. Il codice originale mantiene la [licenza MIT](LICENSE). Le aggiunte e il progetto combinato sono distribuiti sotto [AGPL-3.0-or-later](COPYING), in linea con le librerie Strudel. Le dipendenze mantengono le proprie licenze.
