class Worker {
  constructor({ queue, handler }) {
    this.queue = queue;
    this.handler = handler;
  }

  async tick() {
    const job = this.queue.shift();
    if (!job) return 'idle';
    await this.handler(job.payload, job);
    return 'done';
  }

  async drain() {
    let n = 0;
    while ((await this.tick()) !== 'idle') n++;
    return n;
  }
}

module.exports = { Worker };
