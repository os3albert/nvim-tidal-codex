import readline from "node:readline";
import { parse, format } from "./score.js";

// Reserve stdout for newline-delimited JSON, including during module loading.
console.log = console.error;
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
if (process.argv[2] === "convert") {
  let text = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) text += chunk;
  const tidal = process.argv[3] === "tidal";
  try {
    process.stdout.write(format(parse(text, tidal), !tidal));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
} else {
  const { Session, rate } = await import("./engine.js");
  const { Recorder } = await import("./wav.js");
  const { AudioContext } = await import("node-web-audio-api");
  const { samples } = await import("./samples.js");
  const session = new Session(
    await samples(JSON.parse(process.env.TIDAL_SAMPLES || "{}")),
  );
  let ctx,
    stream,
    rec,
    last = 0;
  function finish() {
    if (!rec) return;
    const saved = rec;
    rec = null;
    saved.close();
    send({ saved: saved.path });
  }
  function status() {
    send({ ...session.state(), recording: !!rec });
    last = Date.now();
  }
  function start() {
    if (ctx) return;
    const opts = { sampleRate: rate, latencyHint: "interactive" };
    if (process.env.TIDAL_SILENT === "1") opts.sinkId = { type: "none" };
    ctx = new AudioContext(opts);
    stream = ctx.createScriptProcessor(1024, 1, 2);
    stream.onaudioprocess = ({ outputBuffer }) => {
      if (!session.playing) {
        outputBuffer.getChannelData(0).fill(0);
        outputBuffer.getChannelData(1).fill(0);
        return;
      }
      const l = outputBuffer.getChannelData(0),
        r = outputBuffer.getChannelData(1);
      try {
        session.render(l, r);
        rec?.append(l, r);
        if (rec?.size > 4e9) finish();
        if (Date.now() - last >= 48) status();
      } catch (e) {
        session.stop();
        send({ error: e.message });
        try {
          finish();
        } finally {
          status();
        }
      }
    };
    stream.connect(ctx.destination);
  }
  function command({
    action,
    text,
    tidal,
    scene,
    id,
    order,
    key,
    delta,
    path,
  }) {
    switch (action) {
      case "play":
        session.load(parse(text, tidal));
        try {
          start();
        } catch (e) {
          session.stop();
          throw e;
        }
        return;
      case "stop":
        session.stop();
        finish();
        break;
      case "launch":
        session.launch(scene, id);
        break;
      case "order":
        session.arrange(order);
        break;
      case "record":
        if (rec) finish();
        else if (session.playing) rec = new Recorder(path);
        else throw Error("Avvia prima la sessione");
        break;
      case "mix": {
        const ch = session.channels.find((c) => c.id === id);
        const limit = (v, min, max) => Math.min(max, Math.max(min, v));
        if (key === "bpm")
          session.nextBpm = limit(
            (session.nextBpm ?? session.bpm) + delta,
            30,
            300,
          );
        else if (key === "master")
          session.master = limit(session.master + delta, 0, 1.5);
        else if (ch) {
          if (key === "mute" || key === "solo") ch[key] = !ch[key];
          if (key === "volume") ch.volume = limit(ch.volume + delta, 0, 2);
          if (key === "pan") ch.pan = limit(ch.pan + delta, -1, 1);
          if (key === "send") ch.send = limit(ch.send + delta, 0, 1);
          if (key === "cutoff") ch.cutoff = limit(ch.cutoff * delta, 40, 20000);
        }
        break;
      }
    }
    status();
  }
  const lines = readline.createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    try {
      command(JSON.parse(line));
    } catch (e) {
      send({ error: e.message });
    }
  });
  lines.on("close", async () => {
    finish();
    await ctx?.close();
  });
}
