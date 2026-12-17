import fs from "node:fs";
import { parse } from "./score.js";
import { Session, rate } from "./engine.js";
import { Recorder } from "./wav.js";

const [input, path, ...order] = process.argv.slice(2);
if (!/\.(tidal|strudel)$/.test(input) || !path || !order.length)
  throw Error("node studio/render.js set.tidal mix.wav 1 1 2 3");
const score = parse(fs.readFileSync(input, "utf8"), input.endsWith(".tidal"));
if (order.some((i) => !score.scenes[Number(i) - 1]))
  throw Error("Scena mancante");
const { samples } = await import("./samples.js");
const session = new Session(
  await samples(JSON.parse(process.env.TIDAL_SAMPLES || "{}")),
);
session.load(score);
const wav = new Recorder(path);
try {
  for (const n of order) {
    // Select before the first block, including when starting from a later scene.
    session.pending = Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [i + 1, Number(n) - 1]),
    );
    const size = Math.round((240 * rate) / (score.bpm ?? 120));
    const left = new Float32Array(size),
      right = new Float32Array(size);
    session.render(left, right);
    wav.append(left, right);
  }
} finally {
  wav.close();
}
