// Parse a deliberately small common language. Never eval buffer contents.
const bounds = {
  gain: [0, 4],
  pan: [0, 1],
  lpf: [20, 20000],
  delay: [0, 1],
  speed: [0.125, 8],
  fast: [0.125, 8],
  slow: [0.125, 8],
};
const number = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
const prefix = new RegExp("^(rev|(?:fast|slow)\\s+" + number + ")\\s*\\$\\s*");
const param = new RegExp("^#\\s*(\\w+)\\s+(" + number + '|"[^"]+")');
const method = new RegExp("^\\.(\\w+)\\(\\s*(" + number + '|"[^"]+")?\\s*\\)');
const time = (k) => ["fast", "slow", "rev"].includes(k);
function check(k, v) {
  if (k === "rev" && v === undefined) return;
  if (k === "s" && /^"[a-zA-Z0-9_]+"$/.test(v)) return;
  if (Object.hasOwn(bounds, k) && +v >= bounds[k][0] && +v <= bounds[k][1])
    return;
  throw Error("Parametro non supportato o fuori scala: " + k + " " + (v ?? ""));
}
function track(line, tidal, id) {
  const ops = [],
    pre = [];
  if (tidal) {
    for (let m; (m = line.match(prefix));) {
      pre.unshift(m[1].split(/\s+/));
      line = line.slice(m[0].length);
    }
  }
  const base = line.match(
    tidal
      ? /^(sound|s|note)\s+"([^"\\]+)"/
      : /^(sound|s|note)\(\s*"([^"\\]+)"\s*\)/,
  );
  if (!base)
    throw Error("Atteso s, sound o note con pattern tra virgolette doppie");
  line = line.slice(base[0].length).trim();
  while (line) {
    const m = line.match(tidal ? param : method);
    if (!m || (tidal && time(m[1])))
      throw Error("Sintassi non supportata: " + line);
    const key = m[1] === "sound" ? "s" : m[1] === "cutoff" ? "lpf" : m[1];
    if (key === "s" && base[1] !== "note") throw Error("Usa s dopo note");
    ops.push([key, m[2]?.replace(/^\./, "0.")]);
    line = line.slice(m[0].length).trim();
  }
  ops.push(...pre);
  for (const op of ops) {
    if (op[1]?.startsWith(".")) op[1] = "0" + op[1];
    check(...op);
  }
  return { id, kind: base[1] === "note" ? "note" : "s", pattern: base[2], ops };
}
export function parse(text, tidal) {
  const scenes = [];
  let scene, bpm;
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    try {
      const row = raw.trim();
      if (!row) continue;
      const comment = row.match(tidal ? /^--\s*(.*)/ : /^\/\/\s*(.*)/);
      if (comment) {
        const name = comment[1].match(/^scene\s+(.+)/i);
        if (name) {
          if (scenes.length === 8) throw Error("Massimo 8 scene");
          scenes.push((scene = { name: name[1], tracks: {} }));
        }
        continue;
      }
      const line = tidal ? row : row.replace(/;$/, "").trim();
      const tempo = line.match(
        tidal ? /^setcps\s+([\d.]+)$/ : /^setcpm\(\s*([\d.]+)\s*\)$/,
      );
      if (tempo) {
        bpm = +tempo[1] * (tidal ? 240 : 4);
        if (!(bpm >= 30 && bpm <= 300)) throw Error("Tempo 30–300 BPM");
        continue;
      }
      if (!scene) scenes.push((scene = { name: "A", tracks: {} }));
      const label = line.match(
        tidal ? /^d(\d+)\s*\$\s*/ : /^(?:d(\d+)|\$):\s*/,
      );
      if (tidal && !label) throw Error("Atteso d1 $ …");
      const id = label?.[1]
        ? Number(label[1])
        : Array.from({ length: 16 }, (_, i) => i + 1).find(
            (i) => !scene.tracks[i],
          );
      if (!id || id > 16 || scene.tracks[id])
        throw Error("Canale duplicato o fuori 1–16");
      scene.tracks[id] = track(line.slice(label?.[0].length ?? 0), tidal, id);
    } catch (e) {
      throw Error("Riga " + (index + 1) + ": " + e.message);
    }
  }
  if (!scenes.length || scenes.some((s) => !Object.keys(s.tracks).length))
    throw Error("Scena vuota");
  return { bpm, scenes };
}
export function format({ bpm, scenes }, tidal) {
  const lines = [];
  if (bpm)
    lines.push(tidal ? "setcps " + bpm / 240 : "setcpm(" + bpm / 4 + ")");
  for (const scene of scenes) {
    lines.push((tidal ? "--" : "//") + " scene " + scene.name);
    for (const { id, kind, pattern, ops } of Object.values(scene.tracks)) {
      let body = tidal
        ? kind + ' "' + pattern + '"'
        : kind + '("' + pattern + '")';
      for (const [k, v] of ops) {
        if (!tidal) body += "." + k + "(" + (v ?? "") + ")";
        else if (time(k)) body = k + (v ? " " + v : "") + " $ " + body;
        else body += " # " + k + " " + v;
      }
      lines.push("d" + id + (tidal ? " $ " : ": ") + body);
    }
    lines.push("");
  }
  return lines.join("\n");
}
