CREATE INDEX IF NOT EXISTS platform_programs_active_sort_idx
  ON platform_programs (is_active, sort_order, title)
  WHERE is_active;

CREATE INDEX IF NOT EXISTS platform_reviews_approved_created_idx
  ON platform_reviews (created_at DESC)
  WHERE status = 'approved';

CREATE INDEX IF NOT EXISTS teacher_profiles_approved_idx
  ON teacher_profiles (is_approved, user_id)
  WHERE is_approved;
