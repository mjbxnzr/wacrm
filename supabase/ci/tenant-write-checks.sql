BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'owner-a@ci.test'),
  ('b0000000-0000-4000-8000-000000000002', 'owner-b@ci.test');

DO $$
DECLARE
  v_a UUID;
  v_b UUID;
BEGIN
  SELECT account_id INTO v_a FROM profiles WHERE user_id = 'a0000000-0000-4000-8000-000000000001';
  SELECT account_id INTO v_b FROM profiles WHERE user_id = 'b0000000-0000-4000-8000-000000000002';
  IF v_a IS NULL OR v_b IS NULL THEN
    RAISE EXCEPTION 'signup trigger did not create the two accounts';
  END IF;
  PERFORM set_config('ci.account_a', v_a::text, true);
  PERFORM set_config('ci.account_b', v_b::text, true);

  INSERT INTO contacts (id, user_id, account_id, phone)
  VALUES ('c0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, '15550000001'),
         ('c0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000002', v_b, '15550000002');
  INSERT INTO conversations (id, user_id, account_id, contact_id)
  VALUES ('d0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, 'c0000000-0000-4000-8000-00000000000a');
  INSERT INTO messages (id, conversation_id, sender_type, content_text)
  VALUES ('e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'customer', 'original');
  -- Neither automation, failed sends, senderless API calls nor a foreign
  -- user ID can take ownership before a real team member replies.
  INSERT INTO messages (conversation_id, sender_type, sender_id, status, ai_generated)
  VALUES
    ('d0000000-0000-4000-8000-00000000000a','bot',NULL,'sent',false),
    ('d0000000-0000-4000-8000-00000000000a','agent',NULL,'sent',false),
    ('d0000000-0000-4000-8000-00000000000a','agent','a0000000-0000-4000-8000-000000000001','failed',false),
    ('d0000000-0000-4000-8000-00000000000a','agent','a0000000-0000-4000-8000-000000000001','sent',true),
    ('d0000000-0000-4000-8000-00000000000a','agent','b0000000-0000-4000-8000-000000000002','sent',false);
  IF EXISTS (SELECT FROM conversations WHERE id = 'd0000000-0000-4000-8000-00000000000a'
    AND (assigned_agent_id IS NOT NULL OR first_agent_message_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'ineligible message claimed the conversation';
  END IF;
  INSERT INTO whatsapp_config (user_id, account_id, phone_number_id, access_token)
  VALUES ('a0000000-0000-4000-8000-000000000001', v_a, '100000000000001', 'enc');
  INSERT INTO pipelines (id, user_id, account_id, name)
  VALUES ('f0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, 'A pipeline'),
         ('f0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000002', v_b, 'B pipeline');
  INSERT INTO pipeline_stages (id, pipeline_id, name)
  VALUES ('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-00000000000a', 'A stage'),
         ('f1000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-00000000000b', 'B stage');

  ALTER TABLE deals DISABLE TRIGGER deals_enforce_pipeline_account;
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES ('b0000000-0000-4000-8000-000000000002', v_b, 'f0000000-0000-4000-8000-00000000000a',
          'f1000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-00000000000b', 'planted', 999999, 'open');
  ALTER TABLE deals ENABLE TRIGGER deals_enforce_pipeline_account;
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_count INTEGER;
  v_pipeline JSONB;
  v_outcome TEXT;
BEGIN
  INSERT INTO messages (conversation_id, sender_type, sender_id, content_text)
  VALUES ('d0000000-0000-4000-8000-00000000000a', 'agent', 'a0000000-0000-4000-8000-000000000001', 'own reply');

  IF NOT EXISTS (SELECT FROM list_contacts_with_assignment(p_agent_id => auth.uid(), p_lead_status => 'attempted')
    WHERE (contact).id = 'c0000000-0000-4000-8000-00000000000a'
      AND assigned_agent_id = auth.uid() AND total_count = 1)
    OR EXISTS (SELECT FROM list_contacts_with_assignment(p_unassigned => true)) THEN
    RAISE EXCEPTION 'first human reply or agent filtering failed';
  END IF;

  -- Clearing the assignment must survive subsequent replies.
  UPDATE conversations SET assigned_agent_id = NULL WHERE id = 'd0000000-0000-4000-8000-00000000000a';

  IF lead_summary('Asia/Kuala_Lumpur') IS DISTINCT FROM
    '{"new":0,"uncontactable":0,"not_interested":0,"attempted":1,"booked":0,"signed":0,"today":1,"yesterday":0,"added":1}'::jsonb THEN
    RAISE EXCEPTION 'first reply did not advance the lead or summary included another account';
  END IF;

  UPDATE contacts SET lead_status = 'booked' WHERE id = 'c0000000-0000-4000-8000-00000000000a';
  INSERT INTO messages (conversation_id, sender_type, sender_id, content_text, created_at)
  SELECT 'd0000000-0000-4000-8000-00000000000a', 'agent', auth.uid(), 'follow-up', sent_at
  FROM (VALUES (now()), (date_trunc('day', now(), 'Asia/Kuala_Lumpur') - interval '1 second')) sends(sent_at);

  IF lead_summary('Asia/Kuala_Lumpur') IS DISTINCT FROM
    '{"new":0,"uncontactable":0,"not_interested":0,"attempted":0,"booked":1,"signed":0,"today":1,"yesterday":1,"added":1}'::jsonb THEN
    RAISE EXCEPTION 'follow-ups must preserve bookings and count once per local day';
  END IF;

  IF NOT EXISTS (SELECT FROM list_contacts_with_assignment(p_unassigned => true)
    WHERE (contact).id = 'c0000000-0000-4000-8000-00000000000a' AND total_count = 1) THEN
    RAISE EXCEPTION 'follow-up reversed manual unassignment';
  END IF;

  FOREACH v_outcome IN ARRAY ARRAY['uncontactable', 'not_interested'] LOOP
    UPDATE contacts SET lead_status = v_outcome WHERE id = 'c0000000-0000-4000-8000-00000000000a';
    INSERT INTO messages (conversation_id, sender_type, sender_id, content_text)
    VALUES ('d0000000-0000-4000-8000-00000000000a', 'agent', auth.uid(), 'another follow-up');
    IF (lead_summary('Asia/Kuala_Lumpur') ->> v_outcome) IS DISTINCT FROM '1' THEN
      RAISE EXCEPTION 'follow-up lost lead status %', v_outcome;
    END IF;
  END LOOP;

  BEGIN
    INSERT INTO messages (conversation_id, sender_type, content_text)
    VALUES ('d0000000-0000-4000-8000-00000000000a', 'customer', 'forged');
    RAISE EXCEPTION 'an agent inserted a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO messages (conversation_id, sender_type, sender_id, content_text)
    VALUES ('d0000000-0000-4000-8000-00000000000a', 'agent', 'b0000000-0000-4000-8000-000000000002', 'impersonated');
    RAISE EXCEPTION 'an agent inserted a message as another user';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE messages SET content_text = 'rewritten' WHERE id = 'e0000000-0000-4000-8000-00000000000a';
    RAISE EXCEPTION 'an agent rewrote a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    DELETE FROM messages WHERE id = 'e0000000-0000-4000-8000-00000000000a';
    RAISE EXCEPTION 'an agent deleted a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE whatsapp_config SET mirror_inbound_media = true WHERE account_id = current_setting('ci.account_a')::uuid;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'an admin could not change the media retention setting';
  END IF;

  BEGIN
    UPDATE whatsapp_config SET phone_number_id = '100000000000002' WHERE account_id = current_setting('ci.account_a')::uuid;
    RAISE EXCEPTION 'an admin changed phone_number_id without Meta verification';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO whatsapp_config (user_id, account_id, phone_number_id, access_token)
    VALUES ('a0000000-0000-4000-8000-000000000001', current_setting('ci.account_a')::uuid, '100000000000003', 'x');
    RAISE EXCEPTION 'an admin inserted a whatsapp_config row directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  v_pipeline := public.dashboard_overview(30, 'UTC') -> 'pipeline';
  IF (SELECT (s ->> 'dealCount')::int FROM jsonb_array_elements(v_pipeline -> 'stages') s
      WHERE s ->> 'id' = 'f1000000-0000-4000-8000-00000000000a') <> 0 THEN
    RAISE EXCEPTION 'another account''s deal was counted on this account''s dashboard';
  END IF;
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM list_contacts_with_assignment(p_unassigned => true)
    WHERE (contact).id = 'c0000000-0000-4000-8000-00000000000b' AND total_count = 1) THEN
    RAISE EXCEPTION 'unassigned filter must include contacts without conversations and respect tenancy';
  END IF;

  BEGIN
    INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
    VALUES ('b0000000-0000-4000-8000-000000000002', current_setting('ci.account_b')::uuid,
            'f0000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-00000000000a',
            'c0000000-0000-4000-8000-00000000000b', 'cross-tenant', 1, 'open');
    RAISE EXCEPTION 'a deal was created on another account''s pipeline';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES ('b0000000-0000-4000-8000-000000000002', current_setting('ci.account_b')::uuid,
          'f0000000-0000-4000-8000-00000000000b', 'f1000000-0000-4000-8000-00000000000b',
          'c0000000-0000-4000-8000-00000000000b', 'own deal', 1, 'open');

  BEGIN
    UPDATE deals SET stage_id = 'f1000000-0000-4000-8000-00000000000a', pipeline_id = 'f0000000-0000-4000-8000-00000000000a'
    WHERE title = 'own deal';
    RAISE EXCEPTION 'a deal was moved onto another account''s stage';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  RAISE NOTICE 'tenant write checks passed';
END;
$$;

ROLLBACK;
