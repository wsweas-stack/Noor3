CREATE TABLE IF NOT EXISTS platform_reviews (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  submitted_role VARCHAR(20) NOT NULL,
  rating SMALLINT NOT NULL,
  review_text TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  CONSTRAINT platform_reviews_pkey PRIMARY KEY (id),
  CONSTRAINT platform_reviews_user_id_key UNIQUE (user_id),
  CONSTRAINT platform_reviews_submitted_role_check
    CHECK (submitted_role IN ('student', 'child', 'parent', 'teacher')),
  CONSTRAINT platform_reviews_rating_check CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT platform_reviews_review_text_check
    CHECK (char_length(review_text) BETWEEN 10 AND 1200),
  CONSTRAINT platform_reviews_status_check
    CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT platform_reviews_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT platform_reviews_reviewed_by_fkey
    FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL ON UPDATE NO ACTION
);

CREATE INDEX IF NOT EXISTS platform_reviews_status_created_idx
  ON platform_reviews (status, created_at DESC);
