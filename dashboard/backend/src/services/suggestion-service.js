// Suggestion service: keeps the current rules suggestions up to date (one per issue key) and the feed of
// published suggestions (newest 60). Rules only, no external model.
import { TOPICS } from '../domain/contract.js';
import { computeSuggestions } from '../domain/advisor-rules.js';
import { RingBuffer } from '../shared/ring-buffer.js';

export class SuggestionService {
  /**
   * @param {object} deps
   * @param {import('../shared/event-bus.js').EventBus} deps.bus
   * @param {import('./line-service.js').LineService} deps.line
   * @param {import('./alert-service.js').AlertService} deps.alerts
   */
  constructor({ bus, line, alerts, plan = () => null }) {
    this.plan = plan; // () => ScheduleService#now()
    this.bus = bus;
    this.lineService = line;
    this.alerts = alerts;
    this.feed = new RingBuffer(60);
    this.current = new Map(); // key -> published suggestion, updated in place
    this.seq = 0; // never reset: ids stay unique across line resets
  }

  clearFeed() {
    this.feed.clear();
  }

  clearCurrent() {
    this.current.clear();
  }

  /** Publish a suggestion (rules, or received over MQTT). */
  add(s) {
    this.feed.push(s);
    this.bus.publish(TOPICS.suggestion, s);
  }

  active() {
    return [...this.current.values()];
  }

  compute() {
    const ls = this.lineService;
    return computeSuggestions({
      line: ls.line,
      recentBatches: ls.batches.last(200),
      podValues: (id) => ls.pods.values(id),
      openAlerts: this.alerts.view({ all: false }),
      plan: this.plan(),
    });
  }

  /** Recompute; publish new issues, update known ones in place, drop resolved ones. */
  refresh() {
    // AS_IS models the line without FlowGuard: no proactive advice is pushed.
    const next = this.lineService.line?.mode === 'AS_IS' ? [] : this.compute();
    const keys = new Set(next.map((s) => s.key));
    for (const s of next) {
      const prev = this.current.get(s.key);
      if (!prev) {
        const full = { ...s, id: this.nextId(), src: 'rules', ts: this.lineService.clockTs() };
        this.current.set(s.key, full);
        this.add(full);
      } else {
        Object.assign(prev, { title: s.title, detail: s.detail, action: s.action, confidence: s.confidence, impact: s.impact, relatedAlerts: s.relatedAlerts });
      }
    }
    for (const k of [...this.current.keys()]) if (!keys.has(k)) this.current.delete(k);
  }

  nextId() {
    this.seq += 1;
    return `sg-${this.seq}`;
  }
}
