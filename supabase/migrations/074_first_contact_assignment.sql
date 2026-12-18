-- The conversation owns the assignment. Keep a separate marker so clearing
-- an assignment (including resuming AI) survives future sends and replays.
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS first_agent_message_id uuid;

CREATE OR REPLACE FUNCTION public.assign_first_contact()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  -- The conditional update serializes competing first sends on the same row.
  UPDATE conversations c
  SET first_agent_message_id = NEW.id,
      assigned_agent_id = coalesce(c.assigned_agent_id, NEW.sender_id)
  WHERE c.id = NEW.conversation_id AND c.first_agent_message_id IS NULL
    AND EXISTS (
      SELECT FROM profiles p WHERE p.account_id = c.account_id
        AND p.user_id = NEW.sender_id AND p.account_role IN ('owner','admin','agent')
    );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_assign_first_contact ON public.messages;
CREATE TRIGGER messages_assign_first_contact
AFTER INSERT OR UPDATE OF status ON public.messages
FOR EACH ROW WHEN (
  NEW.sender_type = 'agent' AND NEW.sender_id IS NOT NULL AND NOT NEW.ai_generated
  AND NEW.status IN ('sent','delivered','read')
)
EXECUTE FUNCTION public.assign_first_contact();

-- Keep historical assignments quiet. Pick the original sender before checking
-- membership, so a departed agent's conversations never go to a later sender.
DO $$
BEGIN
  ALTER TABLE public.conversations DISABLE TRIGGER on_conversation_assigned;
  WITH first_send AS (
    SELECT DISTINCT ON (conversation_id) conversation_id, id, sender_id
    FROM public.messages
    WHERE sender_type = 'agent' AND sender_id IS NOT NULL AND NOT ai_generated
      AND status IN ('sent','delivered','read')
    ORDER BY conversation_id, created_at, id
  )
  UPDATE public.conversations c
  SET first_agent_message_id = m.id,
      assigned_agent_id = coalesce(c.assigned_agent_id, (
        SELECT p.user_id FROM public.profiles p
        WHERE p.user_id = m.sender_id AND p.account_id = c.account_id
          AND p.account_role IN ('owner','admin','agent')
      ))
  FROM first_send m
  WHERE c.id = m.conversation_id AND c.first_agent_message_id IS NULL;
  ALTER TABLE public.conversations ENABLE TRIGGER on_conversation_assigned;
END;
$$;

-- Keep the previous tag RPC available to clients during rollout.
CREATE OR REPLACE FUNCTION public.list_contacts_with_assignment(
  p_tag_ids uuid[] DEFAULT '{}',
  p_search text DEFAULT NULL,
  p_limit int DEFAULT 25,
  p_offset int DEFAULT 0,
  p_phone_pattern text DEFAULT NULL,
  p_lead_status text DEFAULT NULL,
  p_agent_id uuid DEFAULT NULL,
  p_unassigned boolean DEFAULT false
)
RETURNS TABLE(contact public.contacts, assigned_agent_id uuid, total_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT c, conv.assigned_agent_id, count(*) OVER ()
  FROM contacts c
  LEFT JOIN conversations conv ON conv.contact_id = c.id AND conv.account_id = c.account_id
  WHERE (p_agent_id IS NULL OR conv.assigned_agent_id = p_agent_id)
    AND (NOT p_unassigned OR conv.assigned_agent_id IS NULL)
    AND (p_lead_status IS NULL OR c.lead_status = p_lead_status)
    AND (p_phone_pattern IS NULL OR c.phone_normalized LIKE p_phone_pattern)
    AND (p_search IS NULL OR c.name ILIKE '%' || p_search || '%'
      OR c.phone ILIKE '%' || p_search || '%' OR c.email ILIKE '%' || p_search || '%')
    AND (cardinality(p_tag_ids) = 0 OR EXISTS (
      SELECT FROM contact_tags ct WHERE ct.contact_id = c.id AND ct.tag_id = ANY(p_tag_ids)
    ))
  ORDER BY c.created_at DESC, c.id
  LIMIT p_limit OFFSET p_offset;
$$;
REVOKE ALL ON FUNCTION public.list_contacts_with_assignment(uuid[],text,int,int,text,text,uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_contacts_with_assignment(uuid[],text,int,int,text,text,uuid,boolean) TO authenticated;
