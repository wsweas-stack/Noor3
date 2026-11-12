CREATE TABLE quran_bookmarks (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  surah_number SMALLINT NOT NULL,
  ayah_number SMALLINT NOT NULL,
  label VARCHAR(200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT quran_bookmarks_pkey PRIMARY KEY (id),
  CONSTRAINT quran_bookmarks_surah_number_check CHECK (surah_number BETWEEN 1 AND 114),
  CONSTRAINT quran_bookmarks_ayah_number_check CHECK (ayah_number > 0),
  CONSTRAINT quran_bookmarks_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT quran_bookmarks_user_surah_ayah_key UNIQUE (user_id, surah_number, ayah_number)
);

CREATE INDEX quran_bookmarks_user_created_idx
  ON quran_bookmarks (user_id, created_at DESC);

CREATE TABLE teacher_notes (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL,
  teacher_id UUID NOT NULL,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT teacher_notes_pkey PRIMARY KEY (id),
  CONSTRAINT teacher_notes_student_id_fkey FOREIGN KEY (student_id)
    REFERENCES student_profiles(user_id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT teacher_notes_teacher_id_fkey FOREIGN KEY (teacher_id)
    REFERENCES teacher_profiles(user_id) ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX teacher_notes_student_created_idx
  ON teacher_notes (student_id, created_at DESC);
CREATE INDEX teacher_notes_teacher_created_idx
  ON teacher_notes (teacher_id, created_at DESC);
