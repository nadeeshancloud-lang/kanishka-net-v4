'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('../config');
const { UserError } = require('./ui');

class JobQueue {
  constructor(limit, waiting = 3) { this.limit = limit; this.waiting = waiting; this.active = 0; this.keys = new Set(); this.line = []; }
  async use(key, fn) {
    if (this.keys.has(key)) throw new UserError('Your previous media request is still running.');
    if (this.active >= this.limit && this.line.length >= this.waiting) throw new UserError('The media queue is full. Try again shortly.');
    this.keys.add(key);
    if (this.active >= this.limit) await new Promise(resolve => this.line.push(resolve));
    else this.active++;
    try { return await fn(); }
    finally { this.keys.delete(key); const next = this.line.shift(); if (next) next(); else this.active--; }
  }
}
const queue = new JobQueue(config.jobs);
function diskUsage(dir) {
  return fs.readdirSync(dir,{withFileTypes:true}).reduce((sum,entry) => {
    if (!entry.isFile()) return sum;
    try { return sum + fs.statSync(path.join(dir,entry.name)).size; } catch { return sum; }
  },0);
}
function run(exe, args, {cwd, timeout = 120_000, output = 4*1024*1024, diskLimit = config.maxBytes*3} = {}) {
  return new Promise((resolve,reject) => {
    const posix = process.platform !== 'win32';
    const child = spawn(exe,args,{cwd, shell:false, detached:posix, windowsHide:true, stdio:['ignore','pipe','pipe']});
    let problem, chunks = [], length = 0;
    const stop = message => {
      if (problem) return;
      problem = new UserError(message);
      try { if (posix) process.kill(-child.pid,'SIGKILL'); else child.kill('SIGKILL'); } catch {}
    };
    const timer = setTimeout(()=>stop('The media job reached its time limit.'), timeout);
    const watch = cwd && setInterval(() => {
      try { if (diskUsage(cwd) > diskLimit) stop('The media job exceeds the temporary storage limit.'); } catch {}
    },600);
    function clear() { clearTimeout(timer); if (watch) clearInterval(watch); }
    child.stdout.on('data', data => {
      length += data.length;
      if (length > output) stop('The provider returned too much metadata.');
      else chunks.push(data);
    });
    child.stderr.resume();
    child.once('error', err => { clear(); reject(new UserError(err.code === 'ENOENT' ? 'A media tool is missing. Run npm run doctor on the host.' : 'The media tool could not start.')); });
    child.once('close', code => {
      clear();
      if (problem || code !== 0) return reject(problem || new UserError('The source or format is unavailable, restricted, or exceeds the configured limits.'));
      resolve(Buffer.concat(chunks).toString('utf8').trim());
    });
  });
}
function job(ctx,fn) {
  return queue.use(ctx.self + '/' + ctx.sender, async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(),'kanishka-'));
    try { return await fn(dir); } finally { await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:2}); }
  });
}
module.exports = { JobQueue,queue,run,job };
