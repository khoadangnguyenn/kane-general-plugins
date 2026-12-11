class Queue {
  constructor() {
    this.jobs = [];
    this.nextId = 1;
  }

  push(payload) {
    const id = this.nextId++;
    this.jobs.push({ id, payload });
    return id;
  }

  shift() {
    return this.jobs.shift() || null;
  }

  get size() {
    return this.jobs.length;
  }
}

module.exports = { Queue };
