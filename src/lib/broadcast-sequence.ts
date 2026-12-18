import type { Contact } from '@/types';

export function broadcastPartName(name: string, index: number, total: number) {
  return total === 1 ? name.trim() : `${name.trim()} (${index + 1}/${total})`;
}

interface PartResult {
  broadcastId: string;
  interruption: 'lease_lost' | 'lease_error' | null;
  accepted: Set<string>;
}

export interface SequenceResult {
  broadcastId: string;
  interruption: PartResult['interruption'];
  secondSkipped: boolean;
  secondError?: string;
}

// Each template has its own broadcast and message IDs for webhook tracking.
// Resolve the audience only once: the first send may change a lead's status.
export async function sendBroadcastSequence<
  T extends { template: { id: string } },
>(
  messages: readonly T[],
  contacts: Contact[],
  send: (
    message: T,
    recipients: Contact[],
    index: number
  ) => Promise<PartResult>
): Promise<SequenceResult> {
  if (
    !messages.length ||
    messages.length > 2 ||
    messages[0].template.id === messages[1]?.template.id
  ) {
    throw new Error('Choose one or two distinct templates.');
  }
  const first = await send(messages[0], contacts, 0);
  const result = {
    broadcastId: first.broadcastId,
    interruption: first.interruption,
    secondSkipped: false,
  };
  if (!messages[1]) return result;
  const eligible = contacts.filter((c) => first.accepted.has(c.id));
  if (first.interruption || !eligible.length)
    return { ...result, secondSkipped: true };
  try {
    const second = await send(messages[1], eligible, 1);
    return {
      ...result,
      interruption: second.interruption,
      broadcastId: second.broadcastId,
    };
  } catch (err) {
    // Never restart part one when part two fails to initialize.
    return {
      ...result,
      secondError: err instanceof Error ? err.message : String(err),
    };
  }
}
