import fs from "node:fs/promises";
import { OfflineAudioContext } from "node-web-audio-api";
import { rate } from "./engine.js";

// Only paths explicitly mapped outside the score can be loaded.
export async function samples(mapping) {
  const bank = new Map();
  const decoder = new OfflineAudioContext(1, 1, rate);
  for (const [name, path] of Object.entries(mapping)) {
    const bytes = await fs.readFile(path);
    const audio = await decoder.decodeAudioData(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
    const mono = new Float32Array(audio.length);
    for (let i = 0; i < audio.numberOfChannels; i++) {
      const channel = audio.getChannelData(i);
      for (let j = 0; j < audio.length; j++)
        mono[j] += channel[j] / audio.numberOfChannels;
    }
    bank.set(name, mono);
  }
  return bank;
}
