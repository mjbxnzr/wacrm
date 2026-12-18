ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS lead_status text NOT NULL DEFAULT 'new'
  CHECK (lead_status IN ('new', 'attempted', 'booked', 'signed'));

CREATE INDEX IF NOT EXISTS messages_outreach_time ON public.messages(created_at, conversation_id)
  WHERE sender_type IN ('agent','bot') AND status IN ('sent','delivered','read');
CREATE INDEX IF NOT EXISTS recipients_outreach_time ON public.broadcast_recipients(sent_at, contact_id)
  WHERE sent_at IS NOT NULL;

-- Keep account boundaries even when a conversation or recipient has a stale link.
CREATE OR REPLACE VIEW public.lead_outreach WITH (security_invoker = true) AS
  SELECT c.account_id, c.contact_id, m.created_at AS sent_at
  FROM public.messages m JOIN public.conversations c ON c.id = m.conversation_id
  WHERE m.sender_type IN ('agent','bot') AND m.status IN ('sent','delivered','read')
  UNION ALL
  SELECT b.account_id, r.contact_id, r.sent_at
  FROM public.broadcast_recipients r JOIN public.broadcasts b ON b.id = r.broadcast_id
  WHERE r.sent_at IS NOT NULL AND r.status IN ('sent','delivered','read','replied');

GRANT SELECT ON public.lead_outreach TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_lead_attempted() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    UPDATE contacts l SET lead_status = 'attempted'
    FROM conversations c
    WHERE c.id = NEW.conversation_id AND l.id = c.contact_id
      AND l.account_id = c.account_id AND l.lead_status = 'new';
  ELSE
    UPDATE contacts l SET lead_status = 'attempted'
    FROM broadcasts b
    WHERE b.id = NEW.broadcast_id AND l.id = NEW.contact_id
      AND l.account_id = b.account_id AND l.lead_status = 'new';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER message_lead_status AFTER INSERT OR UPDATE OF status ON public.messages
FOR EACH ROW WHEN (NEW.sender_type IN ('agent','bot') AND NEW.status IN ('sent','delivered','read'))
EXECUTE FUNCTION public.mark_lead_attempted();

CREATE OR REPLACE TRIGGER broadcast_lead_status AFTER INSERT OR UPDATE OF status, sent_at ON public.broadcast_recipients
FOR EACH ROW WHEN (NEW.sent_at IS NOT NULL AND NEW.status IN ('sent','delivered','read','replied'))
EXECUTE FUNCTION public.mark_lead_attempted();

UPDATE public.contacts l SET lead_status = 'attempted'
WHERE l.lead_status = 'new' AND EXISTS (
  SELECT FROM public.lead_outreach o WHERE o.contact_id = l.id AND o.account_id = l.account_id
);

CREATE OR REPLACE FUNCTION public.lead_summary(p_timezone text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH local_day AS (
    SELECT (now() AT TIME ZONE p_timezone)::date AS d
  ), bounds AS (
    SELECT (d-1)::timestamp AT TIME ZONE p_timezone AS yesterday,
           d::timestamp AT TIME ZONE p_timezone AS today,
           (d+1)::timestamp AT TIME ZONE p_timezone AS tomorrow
    FROM local_day
  )
  SELECT (
    SELECT jsonb_build_object(
      'attempted', count(*) FILTER (WHERE lead_status = 'attempted'),
      'booked', count(*) FILTER (WHERE lead_status = 'booked'),
      'signed', count(*) FILTER (WHERE lead_status = 'signed'),
      'added', count(*) FILTER (WHERE created_at >= today AND created_at < tomorrow)
    ) FROM contacts CROSS JOIN bounds
  ) || (
    SELECT jsonb_build_object(
      'today', count(DISTINCT l.id) FILTER (WHERE sent_at >= today),
      'yesterday', count(DISTINCT l.id) FILTER (WHERE sent_at < today)
    ) FROM lead_outreach o JOIN contacts l ON l.id = o.contact_id AND l.account_id = o.account_id
    CROSS JOIN bounds WHERE sent_at >= yesterday AND sent_at < tomorrow
  );
$$;
REVOKE ALL ON FUNCTION public.lead_summary(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lead_summary(text) TO authenticated;
