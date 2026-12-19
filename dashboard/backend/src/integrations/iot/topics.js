// Topic map: which contract message a topic carries. Subscribed pattern: flowguard/#.
import { TOPICS, podIdFromTopic } from '../../domain/contract.js';

export const SUBSCRIBE_PATTERN = 'flowguard/#';

/**
 * @typedef {'lineState'|'podTelemetry'|'batch'|'stopReason'|'alert'|'suggestion'|'simCmd'|'unknown'} MessageKind
 * @param {string} topic
 * @returns {{ kind: MessageKind, podId?: string }}
 */
export function classifyTopic(topic) {
  switch (topic) {
    case TOPICS.lineState:
      return { kind: 'lineState' };
    case TOPICS.batch:
      return { kind: 'batch' };
    case TOPICS.stopReason:
      return { kind: 'stopReason' };
    case TOPICS.alert:
      return { kind: 'alert' };
    case TOPICS.suggestion:
      return { kind: 'suggestion' };
    case TOPICS.simCmd:
      return { kind: 'simCmd' };
    default: {
      const podId = podIdFromTopic(topic);
      return podId ? { kind: 'podTelemetry', podId } : { kind: 'unknown' };
    }
  }
}
