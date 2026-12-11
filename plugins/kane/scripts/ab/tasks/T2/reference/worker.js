class Worker {
  constructor({ queue, handler }) {
    this.queue = queue;
    this.handler = handler;
  }

  async tick() {
    const job = this.queue.shift();
    if (!job) return 'idle';
    try {
      await this.handler(job.payload, job);
    } catch (e) {
      return this.queue.fail(job.id) === 'dead' ? 'dead' : 'retry';
    }
    this.queue.complete(job.id);
    return 'done';
  }

  async drain() {
    let n = 0;
    while ((await this.tick()) !== 'idle') n++;
    return n;
  }
}

module.exports = { Worker };
