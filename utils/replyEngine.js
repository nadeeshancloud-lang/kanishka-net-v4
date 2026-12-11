'use strict';
class TimedMap {
  constructor(limit = 300, ttl = 5 * 60_000, clock = Date.now) {
    this.limit = limit; this.ttl = ttl; this.clock = clock; this.entries = new Map();
  }
  set(key, value) {
    this.entries.delete(key);
    if (this.entries.size >= this.limit) this.entries.delete(this.entries.keys().next().value);
    this.entries.set(key, { value, expires:this.clock() + this.ttl });
  }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.expires <= this.clock()) { this.entries.delete(key); return; }
    return entry.value;
  }
  take(key) { const value = this.get(key); this.entries.delete(key); return value; }
}
class Choices {
  constructor() { this.items = new TimedMap(); }
  key(chat,sender,id) { return JSON.stringify([chat,sender,id]); }
  add(chat,sender,id,actions) { if (id) this.items.set(this.key(chat,sender,id),actions); }
  async run(ctx,value) {
    if (!ctx.quoteId || !/^\d{1,2}$/.test(value)) return false;
    const key = this.key(ctx.chat,ctx.sender,ctx.quoteId);
    const actions = this.items.get(key);
    if (!actions) return false;
    const action = actions[Number(value)-1];
    if (!action) { await ctx.reply('Choose a number from 1 to ' + actions.length + '.'); return true; }
    if (actions.busy) { await ctx.reply('That selection is already running.'); return true; }
    actions.busy=true;
    try {
      if(ctx.react)await ctx.react('🔍');
      await action(ctx);
      this.items.take(key);
    } finally { actions.busy=false; }
    return true;
  }
}
module.exports = { TimedMap,Choices };
