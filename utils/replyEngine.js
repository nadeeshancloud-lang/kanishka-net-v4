'use strict';
const CHOICE_MINUTES = 30;
const MAX_QUEUED_REPLIES = 4;
const NUMBER_LIST = /^\d{1,2}(?:\s*[,;+]\s*\d{1,2}|\s+\d{1,2})*$/;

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
  constructor(clock = Date.now) { this.items = new TimedMap(300, CHOICE_MINUTES * 60_000, clock); }
  key(chat,sender,id) { return JSON.stringify([chat,sender,id]); }
  add(chat,sender,id,actions) {
    if (id) this.items.set(this.key(chat,sender,id), {actions, pending:0, tail:Promise.resolve()});
  }
  async run(ctx,value,onError) {
    if (!ctx.quoteId || value.length > 80 || !NUMBER_LIST.test(value)) return;
    const card = this.items.get(this.key(ctx.chat,ctx.sender,ctx.quoteId));
    if (!card) return;
    const numbers = [...new Set(value.match(/\d+/g).map(Number))];
    if (numbers.some(number => number < 1 || number > card.actions.length)) {
      await ctx.reply('Choose numbers from 1 to ' + card.actions.length + '.');
      return {ok:false};
    }
    if (card.pending >= MAX_QUEUED_REPLIES) {
      await ctx.reply('This card has several replies queued. Try again after they finish.');
      return {ok:false};
    }
    card.pending++;
    const run = card.tail.then(async () => {
      let ok = true;
      ctx.react?.('🔍');
      for (const number of numbers) {
        try { await card.actions[number - 1](ctx); }
        catch (error) {
          ok = false;
          await onError(error,number);
        }
      }
      return {ok};
    });
    card.tail = run.catch(() => {});
    try { return await run; }
    finally { card.pending--; }
  }
}
module.exports = { TimedMap,Choices,CHOICE_MINUTES };
