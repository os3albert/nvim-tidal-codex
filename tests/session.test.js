import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parse, format } from "../studio/score.js";
import { Session, rate } from "../studio/engine.js";

const demo = fs.readFileSync("examples/afterglow.tidal", "utf8");
const score = parse(demo, true);
function block(s, size = 2048) {
  const l = new Float32Array(size),
    r = new Float32Array(size);
  s.render(l, r);
  assert.ok(l.every((x) => Number.isFinite(x) && Math.abs(x) <= 1));
  return [l, r];
}
test("demo roundtrip and supplied Strudel file", () => {
  assert.equal(
    format(score, false),
    fs.readFileSync("examples/afterglow.strudel", "utf8"),
  );
  assert.deepEqual(parse(format(score, false), false), score);
  assert.equal(format(parse(format(score, false), false), true), demo);
});
test("anonymous labels, nesting, numeric normalization, aliases", () => {
  const text =
    '$: sound("bd").gain(.5).fast(2).rev();\n$: note("c3").s("sine").cutoff(440)';
  const t = format(parse(text, false), true);
  assert.match(t, /d1 \$ rev \$ fast 2 \$ s "bd" # gain 0.5/);
  assert.match(t, /d2 \$ note "c3" # s "sine" # lpf 440/);
  assert.equal(
    format(parse(t, true), false),
    format(parse(text, false), false),
  );
});
test("invalid input rejected without executing expressions", () => {
  for (const text of [
    's("bd").gain(10)',
    "process.exit()",
    'd1: s("bd")\nd1: s("cp")',
    's("bd").reverse()',
    's("bd");eval(1)',
  ])
    assert.throws(() => parse(text, false), /Riga/);
});
test("nonzero PCM, solo, mute and stop", () => {
  const s = new Session();
  s.load(parse('d1: s("bd").pan(0)\nd2: s("hh").pan(1)', false));
  const [l, r] = block(s, 128);
  assert.ok(l.some(Math.abs) && r.some(Math.abs));
  s.channels[0].solo = true;
  assert.ok(!block(s, 128)[1].some(Math.abs));
  s.channels[0].mute = true;
  assert.ok(!block(s, 128)[0].some(Math.abs));
  s.stop();
  assert.equal(s.state().playing, false);
  assert.ok(!block(s)[0].some(Math.abs));
});
test("scene and clip changes quantized across block boundary, tempo, order", () => {
  const s = new Session();
  s.load(score);
  block(s, 512);
  s.launch(1, 2);
  s.nextBpm = 240;
  block(s, 2 * rate - 512);
  assert.equal(s.channels[1].scene, 0);
  block(s, 1);
  assert.equal(s.channels[1].scene, 1);
  assert.equal(s.channels[0].scene, 0);
  assert.equal(s.length, rate);
  s.arrange([2, 0]);
  block(s, rate);
  assert.equal(s.channels[0].scene, 2);
  assert.equal(s.channels[0].clip, undefined);
  block(s, rate);
  assert.equal(s.channels[0].scene, 0);
});
test("failed reload keeps current session", () => {
  const s = new Session();
  s.load(score);
  block(s);
  assert.throws(() => s.load(parse('s("unknown")', false)));
  assert.equal(s.nextScore, null);
  assert.ok(block(s)[0].some(Math.abs));
});
test("WAV has PCM header and never overwrites", async (t) => {
  const { Recorder } = await import("../studio/wav.js");
  const path = "test-" + process.pid + ".wav";
  const wav = new Recorder(path);
  t.after(() => fs.unlinkSync(path));
  wav.append([1, -1], [0, 0]);
  wav.close();
  assert.throws(() => new Recorder(path), /EEXIST/);
  const b = fs.readFileSync(path);
  assert.equal(b.readUInt32LE(40), 8);
  assert.equal(b.readInt16LE(48), -32767);
});
test("local sample bank with indexed one-shots", async (t) => {
  const { Recorder } = await import("../studio/wav.js");
  const { samples } = await import("../studio/samples.js");
  const path = "sample-" + process.pid + ".wav";
  const wav = new Recorder(path);
  t.after(() => fs.unlinkSync(path));
  wav.append(Array(512).fill(0.25), Array(512).fill(0.75));
  wav.close();
  const s = new Session(await samples({ "vox:2": path }));
  s.load(parse('s("vox:2").speed(2)', false));
  const [l] = block(s);
  assert.ok(l[10] > 0.23 && l[10] < 0.31);
  assert.equal(l[300], 0);
});
