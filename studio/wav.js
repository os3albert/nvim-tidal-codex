import fs from "node:fs";
import { rate } from "./engine.js";

export class Recorder {
  constructor(path) {
    this.fd = fs.openSync(path, "wx");
    this.size = 0;
    this.path = path;
    this.header();
  }
  header() {
    const b = Buffer.alloc(44);
    b.write("RIFF", 0);
    b.writeUInt32LE(this.size + 36, 4);
    b.write("WAVEfmt ", 8);
    b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20);
    b.writeUInt16LE(2, 22);
    b.writeUInt32LE(rate, 24);
    b.writeUInt32LE(rate * 4, 28);
    b.writeUInt16LE(4, 32);
    b.writeUInt16LE(16, 34);
    b.write("data", 36);
    b.writeUInt32LE(this.size, 40);
    fs.writeSync(this.fd, b, 0, 44, 0);
  }
  append(left, right) {
    const b = Buffer.alloc(left.length * 4);
    for (let i = 0; i < left.length; i++) {
      b.writeInt16LE(Math.round(left[i] * 32767), i * 4);
      b.writeInt16LE(Math.round(right[i] * 32767), i * 4 + 2);
    }
    fs.writeSync(this.fd, b, 0, b.length, 44 + this.size);
    this.size += b.length;
    if (this.size % (rate * 4) < b.length) this.header();
  }
  close() {
    try {
      this.header();
    } finally {
      fs.closeSync(this.fd);
    }
  }
}
