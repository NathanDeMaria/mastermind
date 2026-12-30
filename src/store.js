import { appendFileSync, closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { join } from 'node:path';

/** Saves the game as JSON. Each write lands completely or not at all. */
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = join(dir, 'game.json');
    this.logFile = join(dir, 'webhook.log');
    mkdirSync(dir, { recursive: true });
  }

  /** Returns { saved, damaged }. */
  load() {
    let text;
    try {
      text = readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return { saved: null, damaged: false };
      throw err;
    }
    try {
      const saved = JSON.parse(text);
      if (!saved?.game?.id || !Array.isArray(saved.alerts) || !Array.isArray(saved.log)) throw new Error('incomplete');
      return { saved, damaged: false };
    } catch {
      renameSync(this.file, `${this.file}.damaged-${Date.now()}`);
      return { saved: null, damaged: true };
    }
  }

  save(data) {
    const temp = `${this.file}.tmp`;
    const fd = openSync(temp, 'w');
    try {
      writeSync(fd, JSON.stringify(data, null, 1));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, this.file);
  }

  log(entry) {
    appendFileSync(this.logFile, `${JSON.stringify(entry)}\n`);
  }
}
