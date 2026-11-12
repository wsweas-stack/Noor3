-- 005: Bring legacy SQL migrations to full parity with the live schema.
CREATE TABLE IF NOT EXISTS quran_bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  surah_number SMALLINT NOT NULL,
  ayah_number SMALLINT NOT NULL,
  label VARCHAR(200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS teacher_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles (user_id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES teacher_profiles (user_id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS teacher_notes_student_created_idx
  ON teacher_notes (student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS teacher_notes_teacher_created_idx
  ON teacher_notes (teacher_id, created_at DESC);

CREATE INDEX IF NOT EXISTS quran_bookmarks_user_created_idx
  ON quran_bookmarks (user_id, created_at DESC);
