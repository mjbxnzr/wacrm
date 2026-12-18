ALTER TABLE public.quick_replies
  ADD COLUMN IF NOT EXISTS image_path text,
  DROP CONSTRAINT IF EXISTS quick_replies_kind_check,
  DROP CONSTRAINT IF EXISTS quick_replies_content_matches_kind;

ALTER TABLE public.quick_replies
  ADD CONSTRAINT quick_replies_kind_check CHECK (kind IN ('text', 'interactive', 'image')),
  ADD CONSTRAINT quick_replies_content_matches_kind CHECK (
    (kind = 'text' AND image_path IS NULL AND content_text IS NOT NULL AND btrim(content_text) <> '')
    OR (kind = 'interactive' AND image_path IS NULL AND interactive_payload IS NOT NULL)
    OR (kind = 'image' AND interactive_payload IS NULL AND image_path IS NOT NULL
        AND image_path ~ ('^account-' || account_id::text || '/quick-replies/[0-9a-f-]+[.](jpg|png)$')
        AND char_length(coalesce(content_text, '')) <= 1024)
  ) NOT VALID;

CREATE UNIQUE INDEX IF NOT EXISTS quick_replies_image_path
  ON public.quick_replies(image_path) WHERE image_path IS NOT NULL;
