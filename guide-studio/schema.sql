CREATE TABLE app.guide_setup (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.guide_admins (
  user_id text PRIMARY KEY,
  display_name text NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.guides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft',
  document jsonb NOT NULL,
  document_history jsonb NOT NULL,
  published_document jsonb,
  published_history jsonb NOT NULL,
  published_slug text UNIQUE,
  published_title text,
  published_description text,
  published_by text,
  version integer NOT NULL DEFAULT 1,
  published_version integer,
  created_by text NOT NULL,
  updated_by text NOT NULL,
  idempotency_key uuid,
  creation_title text,
  creation_fingerprint text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  UNIQUE (created_by, idempotency_key)
);

CREATE INDEX guides_status_updated_idx ON app.guides (status, updated_at);
CREATE INDEX guides_published_at_idx ON app.guides (published_at);

CREATE TABLE app.guide_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guide_id uuid NOT NULL REFERENCES app.guides (id),
  object_path text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  expected_size bigint NOT NULL,
  expected_type text NOT NULL,
  size bigint,
  content_type text,
  filename text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ready_at timestamptz
);

CREATE INDEX guide_assets_guide_created_idx ON app.guide_assets (guide_id, created_at);
