
-- Photos of ingredients: warn this many days before a package's best-before date (Voorraad).
-- Per brewery; the brewery admin sets it under Settings → Brewery. 0 = only when expired.
ALTER TABLE public.breweries ADD COLUMN IF NOT EXISTS expiry_warning_days INT NOT NULL DEFAULT 30;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'breweries_expiry_warning_days_check') THEN
    ALTER TABLE public.breweries ADD CONSTRAINT breweries_expiry_warning_days_check CHECK (expiry_warning_days BETWEEN 0 AND 365);
  END IF;
END $$;
