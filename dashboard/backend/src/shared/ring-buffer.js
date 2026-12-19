// Fixed-capacity buffer that keeps the newest `cap` items. No database: this is the history store.
export class RingBuffer {
  constructor(cap) {
    this.cap = cap;
    this.items = [];
  }

  push(x) {
    this.items.push(x);
    if (this.items.length > this.cap) this.items.splice(0, this.items.length - this.cap);
  }

  /** Newest `n` items in insertion order (all when `n` is falsy). Always a copy. */
  last(n) {
    return n ? this.items.slice(-n) : this.items.slice();
  }

  clear() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }
}
