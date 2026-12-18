import { describe, expect, it, vi } from 'vitest';
import type { Contact } from '@/types';
import { broadcastPartName, sendBroadcastSequence } from './broadcast-sequence';

const messages = ['intro', 'brochure'].map((id) => ({
  template: { id },
  variables: { '1': id },
  headerMediaUrl: id + '.jpg',
}));
const contacts = ['a', 'b'].map(
  (id) => ({ id, lead_status: 'new' }) as Contact
);
const first = {
  broadcastId: 'one',
  interruption: null,
  accepted: new Set(['b']),
};

describe('ordered template delivery', () => {
  it('waits for the first result and only follows up accepted contacts with the second configuration', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({ ...first, broadcastId: 'two' });
    const pending = sendBroadcastSequence(messages, contacts, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenNthCalledWith(1, messages[0], contacts, 0);
    expect(await pending).toMatchObject({
      broadcastId: 'two',
      secondSkipped: false,
    });
    expect(send).toHaveBeenNthCalledWith(2, messages[1], [contacts[1]], 1);
    expect(broadcastPartName('Launch', 0, 2)).toBe('Launch (1/2)');
    expect(broadcastPartName('Launch', 1, 2)).toBe('Launch (2/2)');
  });

  it('preserves a single-template send', async () => {
    const send = vi.fn().mockResolvedValue(first);
    await sendBroadcastSequence(messages.slice(0, 1), contacts, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(broadcastPartName('Launch', 0, 1)).toBe('Launch');
  });

  it('skips the second send after a lease interruption or no accepted recipients', async () => {
    for (const result of [
      { ...first, interruption: 'lease_lost' },
      { ...first, accepted: new Set() },
    ]) {
      const send = vi.fn().mockResolvedValue(result);
      expect(
        await sendBroadcastSequence(messages, contacts, send)
      ).toMatchObject({ secondSkipped: true });
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it('reports a second-send error without replaying the first', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new Error('offline'));
    expect(await sendBroadcastSequence(messages, contacts, send)).toMatchObject(
      { secondError: 'offline' }
    );
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('rejects duplicate or excess templates before sending', async () => {
    const send = vi.fn();
    for (const invalid of [
      [],
      [messages[0], messages[0]],
      [...messages, messages[0]],
    ]) {
      await expect(
        sendBroadcastSequence(invalid, contacts, send)
      ).rejects.toThrow();
    }
    expect(send).not.toHaveBeenCalled();
  });
});
