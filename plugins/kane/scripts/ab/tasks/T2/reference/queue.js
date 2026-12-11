const fs = require('fs');

class Queue {
  constructor({ now = Date.now, file = null, backoffMs = 1000, maxBackoffMs = 30000 } = {}) {
    this.now = now;
    this.file = file;
    this.backoffMs = backoffMs;
    this.maxBackoffMs = maxBackoffMs;
    this.jobs = [];
    this.nextId = 1;
  }

  static load(file, opts = {}) {
    const q = new Queue({ ...opts, file });
    if (!fs.existsSync(file)) return q;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    q.nextId = data.nextId;
    q.jobs = data.jobs;
    const t = q.now();
    for (const j of q.jobs) {
      if (j.status === 'active') {
        j.status = 'pending';
        j.runAt = t;
      }
    }
    return q;
  }

  _save() {
    if (!this.file) return;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, nextId: this.nextId, jobs: this.jobs }));
    fs.renameSync(tmp, this.file);
  }

  _active(id) {
    const j = this.jobs.find((x) => x.id === id && x.status === 'active');
    if (!j) throw new Error(`no active job ${id}`);
    return j;
  }

  push(payload, { priority = 0, delayMs = 0, maxAttempts = 3 } = {}) {
    if (!Number.isInteger(priority)) throw new RangeError('priority must be an integer');
    if (typeof delayMs !== 'number' || !Number.isFinite(delayMs) || delayMs < 0) throw new RangeError('delayMs must be >= 0');
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new RangeError('maxAttempts must be an integer >= 1');
    const id = this.nextId++;
    this.jobs.push({ id, payload, priority, runAt: this.now() + delayMs, attempts: 0, maxAttempts, status: 'pending' });
    this._save();
    return id;
  }

  shift() {
    const t = this.now();
    let best = null;
    for (const j of this.jobs) {
      if (j.status !== 'pending' || j.runAt > t) continue;
      if (!best || j.priority > best.priority || (j.priority === best.priority && j.id < best.id)) best = j;
    }
    if (!best) return null;
    best.status = 'active';
    best.attempts += 1;
    this._save();
    return { ...best };
  }

  complete(id) {
    this._active(id).status = 'done';
    this._save();
  }

  fail(id) {
    const j = this._active(id);
    let result;
    if (j.attempts >= j.maxAttempts) {
      j.status = 'dead';
      result = 'dead';
    } else {
      j.status = 'pending';
      j.runAt = this.now() + Math.min(this.backoffMs * 2 ** (j.attempts - 1), this.maxBackoffMs);
      result = 'pending';
    }
    this._save();
    return result;
  }

  stats() {
    const t = this.now();
    const s = { pending: 0, delayed: 0, active: 0, done: 0, dead: 0 };
    for (const j of this.jobs) {
      if (j.status === 'pending') s[j.runAt <= t ? 'pending' : 'delayed']++;
      else s[j.status]++;
    }
    return s;
  }

  get size() {
    return this.jobs.filter((j) => j.status === 'pending').length;
  }
}

module.exports = { Queue };
