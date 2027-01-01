-- Profile numbered link hub (@baby_n_me_23 추천템 모음) & click tracking
-- Strict RLS:
--   - public.profile_picks: public SELECT on active rows only (no public INSERT/UPDATE/DELETE)
--   - public.profile_pick_clicks: public INSERT-only (no public SELECT/UPDATE/DELETE)

CREATE TABLE IF NOT EXISTS public.profile_picks (
  id BIGSERIAL PRIMARY KEY,
  pick_no INTEGER NOT NULL UNIQUE CHECK (pick_no > 0),
  title TEXT NOT NULL CHECK (char_length(btrim(title)) > 0),
  note TEXT,
  price INTEGER CHECK (price IS NULL OR price >= 0),
  price_text TEXT,
  image_url TEXT CHECK (image_url IS NULL OR image_url ~* '^https?://'),
  partner_url TEXT NOT NULL CHECK (partner_url ~* '^https?://'),
  keywords TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_picks_active_pick_no
  ON public.profile_picks (pick_no DESC)
  WHERE is_active = TRUE;

CREATE OR REPLACE FUNCTION public.set_profile_picks_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profile_picks_updated_at ON public.profile_picks;
CREATE TRIGGER trg_profile_picks_updated_at
  BEFORE UPDATE ON public.profile_picks
  FOR EACH ROW
  EXECUTE FUNCTION public.set_profile_picks_updated_at();

CREATE TABLE IF NOT EXISTS public.profile_pick_clicks (
  id BIGSERIAL PRIMARY KEY,
  pick_no INTEGER NOT NULL CHECK (pick_no > 0),
  experiment_group TEXT NOT NULL DEFAULT 'threads_profile' CHECK (char_length(experiment_group) BETWEEN 1 AND 64),
  target_url TEXT NOT NULL CHECK (char_length(target_url) BETWEEN 1 AND 2048 AND target_url ~* '^https?://'),
  referrer TEXT CHECK (referrer IS NULL OR char_length(referrer) <= 2048),
  clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_pick_clicks_pick_no_clicked_at
  ON public.profile_pick_clicks (pick_no, clicked_at DESC);

CREATE INDEX IF NOT EXISTS idx_profile_pick_clicks_experiment_clicked_at
  ON public.profile_pick_clicks (experiment_group, clicked_at DESC);

-- Enable Row Level Security
ALTER TABLE public.profile_picks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_pick_clicks ENABLE ROW LEVEL SECURITY;

-- Minimal explicit grants (service_role retains full admin access in Supabase)
REVOKE ALL ON TABLE public.profile_picks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.profile_pick_clicks FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.profile_picks TO anon, authenticated;
GRANT INSERT ON TABLE public.profile_pick_clicks TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.profile_pick_clicks_id_seq TO anon, authenticated;

-- profile_picks: public SELECT on active rows only
DROP POLICY IF EXISTS "Public can read active profile picks" ON public.profile_picks;
CREATE POLICY "Public can read active profile picks"
  ON public.profile_picks
  FOR SELECT
  TO anon, authenticated
  USING (is_active = TRUE);

-- profile_pick_clicks: public INSERT-only (no SELECT/UPDATE/DELETE)
DROP POLICY IF EXISTS "Public can insert profile pick clicks" ON public.profile_pick_clicks;
CREATE POLICY "Public can insert profile pick clicks"
  ON public.profile_pick_clicks
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    pick_no > 0
    AND char_length(experiment_group) BETWEEN 1 AND 64
    AND char_length(target_url) BETWEEN 1 AND 2048
    AND target_url ~* '^https?://'
    AND (referrer IS NULL OR char_length(referrer) <= 2048)
  );
