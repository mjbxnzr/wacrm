ALTER TABLE public.contacts
  DROP CONSTRAINT IF EXISTS contacts_lead_status_check,
  ADD CONSTRAINT contacts_lead_status_check CHECK (
    lead_status IN ('new', 'attempted', 'booked', 'signed', 'uncontactable', 'not_interested')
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
      'new', count(*) FILTER (WHERE lead_status = 'new'),
      'uncontactable', count(*) FILTER (WHERE lead_status = 'uncontactable'),
      'not_interested', count(*) FILTER (WHERE lead_status = 'not_interested'),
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
