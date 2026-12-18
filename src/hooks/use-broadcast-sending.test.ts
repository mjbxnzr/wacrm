import { afterEach, expect, it, vi } from 'vitest';
import type { BroadcastMessage } from './use-broadcast-sending';
import { useBroadcastSending } from './use-broadcast-sending';

const mock = vi.hoisted(() => ({ from: vi.fn(), resolve: vi.fn() }));
vi.mock('react', () => ({
  useRef: () => ({ current: false }),
  useState: () => [false, vi.fn()],
}));
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ accountId: 'account' }),
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: mock.from,
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'user' } } } }),
    },
    rpc: async () => ({ data: 'lease', error: null }),
  }),
}));
vi.mock('@/lib/broadcast-audience', () => ({
  resolveAudienceContacts: mock.resolve,
}));

afterEach(() => vi.unstubAllGlobals());

it('sends two personalized templates from one audience snapshot with separate tracking', async () => {
  const contacts = [
    { id: 'a', phone: '+60111111111', name: 'Ada' },
    { id: 'b', phone: '+60222222222', name: 'Ben' },
  ];
  mock.resolve.mockResolvedValue(contacts);
  const campaigns: { name: string; total_recipients: number }[] = [];
  const recipients: { contact_id: string; template_params: string[] }[][] = [];
  mock.from.mockImplementation((table: string) => {
    if (table === 'contact_custom_values') {
      return {
        select: () => ({
          in: () => ({ order: () => ({ range: () => ({ data: [] }) }) }),
        }),
      };
    }
    if (table === 'broadcasts') {
      const update = {
        eq: () => update,
        select: () => ({ data: [{ id: 'done' }] }),
      };
      return {
        insert: (row: (typeof campaigns)[number]) => {
          campaigns.push(row);
          return {
            select: () => ({
              single: () => ({ data: { id: String(campaigns.length) } }),
            }),
          };
        },
        update: () => update,
      };
    }
    const query = {
      eq: () => query,
      order: () => query,
      range: (from: number) => ({
        data: from
          ? []
          : recipients.at(-1)?.map((row) => ({
              ...row,
              id: row.contact_id,
              contact: contacts.find((c) => c.id === row.contact_id),
            })),
      }),
    };
    return {
      insert: (rows: (typeof recipients)[number]) => {
        recipients.push(rows);
        return {};
      },
      select: () => query,
      update: () => ({ eq: () => ({ error: null }) }),
    };
  });
  const requests: unknown[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return Response.json({
      results: [
        {
          phone: contacts[0].phone,
          status: 'sent',
          whatsapp_message_id: 'id-' + requests.length,
        },
        { phone: contacts[1].phone, status: 'failed' },
      ],
    });
  });
  const messages: BroadcastMessage[] = ['intro', 'plan'].map((name, index) => ({
    template: {
      id: name,
      user_id: 'user',
      name,
      category: 'Marketing',
      body_text: '{{1}}',
      header_type: 'image',
      created_at: '2026-01-01',
      language: 'en_US',
    },
    variables: {
      '1': index
        ? { type: 'static', value: 'Map' }
        : { type: 'field', value: 'name' },
    },
    headerMediaUrl: 'https://example.test/' + name,
  }));
  const { createAndSendBroadcast } = useBroadcastSending();
  const outcome = await createAndSendBroadcast({
    name: 'Launch',
    messages,
    audience: { type: 'all', leadStatuses: ['new'] },
  });
  expect(outcome).toMatchObject({ broadcastId: '2', interruption: null });
  expect(mock.resolve).toHaveBeenCalledTimes(1);
  expect(campaigns).toMatchObject([
    {
      name: 'Launch (1/2)',
      total_recipients: 2,
      audience_filter: { leadStatuses: ['new'] },
    },
    {
      name: 'Launch (2/2)',
      total_recipients: 1,
      audience_filter: { leadStatuses: ['new'] },
    },
  ]);
  expect(requests).toMatchObject([
    {
      template_name: 'intro',
      recipients: [
        {
          phone: contacts[0].phone,
          params: ['Ada'],
          messageParams: { headerMediaUrl: messages[0].headerMediaUrl },
        },
        { phone: contacts[1].phone, params: ['Ben'] },
      ],
    },
    {
      template_name: 'plan',
      recipients: [
        {
          phone: contacts[0].phone,
          params: ['Map'],
          messageParams: { headerMediaUrl: messages[1].headerMediaUrl },
        },
      ],
    },
  ]);
});
