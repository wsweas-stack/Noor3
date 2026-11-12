CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(200) NOT NULL,
  email VARCHAR(320) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('student', 'child', 'parent', 'teacher', 'admin')),
  phone VARCHAR(40),
  avatar TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX users_email_lower_unique ON users (LOWER(email));

CREATE TABLE student_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE child_profiles (
  user_id UUID PRIMARY KEY REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  date_of_birth DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE teacher_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bio TEXT,
  specialization VARCHAR(200),
  experience_years INTEGER CHECK (experience_years IS NULL OR experience_years >= 0),
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE parent_child_links (
  parent_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id UUID NOT NULL REFERENCES child_profiles(user_id) ON DELETE CASCADE,
  relationship VARCHAR(50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (parent_id, child_id),
  CHECK (parent_id <> child_id)
);

CREATE INDEX parent_child_links_child_idx ON parent_child_links (child_id);

CREATE TABLE student_teachers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  CHECK (ended_at IS NULL OR ended_at >= assigned_at)
);

CREATE UNIQUE INDEX student_teachers_active_pair_unique
  ON student_teachers (student_id, teacher_id)
  WHERE ended_at IS NULL;
CREATE INDEX student_teachers_teacher_active_idx
  ON student_teachers (teacher_id, student_id)
  WHERE ended_at IS NULL;

CREATE TABLE student_qr_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX student_qr_codes_one_active_per_student
  ON student_qr_codes (student_id)
  WHERE is_active;

CREATE TABLE teacher_availability_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at),
  UNIQUE (teacher_id, starts_at, ends_at),
  UNIQUE (id, teacher_id)
);

CREATE INDEX teacher_availability_open_idx
  ON teacher_availability_slots (teacher_id, starts_at)
  WHERE is_open;

CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE RESTRICT,
  availability_slot_id UUID UNIQUE,
  scheduled_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  meeting_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, student_id),
  FOREIGN KEY (availability_slot_id, teacher_id)
    REFERENCES teacher_availability_slots(id, teacher_id)
    ON DELETE RESTRICT
);

CREATE INDEX sessions_student_schedule_idx ON sessions (student_id, scheduled_at DESC);
CREATE INDEX sessions_teacher_schedule_idx ON sessions (teacher_id, scheduled_at DESC);

CREATE TABLE attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL CHECK (status IN ('present', 'absent')),
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  currency VARCHAR(3) NOT NULL,
  payment_method VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
  transaction_reference VARCHAR(255),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, student_id)
);

CREATE UNIQUE INDEX payments_transaction_reference_unique
  ON payments (transaction_reference)
  WHERE transaction_reference IS NOT NULL;
CREATE INDEX payments_student_created_idx ON payments (student_id, created_at DESC);

CREATE TABLE session_credit_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE RESTRICT,
  amount_delta INTEGER NOT NULL,
  reason VARCHAR(20) NOT NULL
    CHECK (reason IN ('payment', 'attendance', 'refund', 'adjustment')),
  session_id UUID,
  payment_id UUID,
  note TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, student_id),
  FOREIGN KEY (session_id, student_id)
    REFERENCES sessions(id, student_id)
    ON DELETE RESTRICT,
  FOREIGN KEY (payment_id, student_id)
    REFERENCES payments(id, student_id)
    ON DELETE RESTRICT,
  CHECK (
    (reason = 'attendance' AND session_id IS NOT NULL AND payment_id IS NULL AND amount_delta = -1)
    OR (reason = 'payment' AND payment_id IS NOT NULL AND session_id IS NULL AND amount_delta > 0)
    OR (reason = 'refund' AND payment_id IS NOT NULL AND session_id IS NULL AND amount_delta > 0)
    OR (reason = 'adjustment' AND session_id IS NULL AND payment_id IS NULL AND amount_delta <> 0)
  )
);

CREATE UNIQUE INDEX session_credit_attendance_once
  ON session_credit_transactions (session_id)
  WHERE reason = 'attendance';
CREATE UNIQUE INDEX session_credit_payment_once
  ON session_credit_transactions (payment_id)
  WHERE reason = 'payment';
CREATE INDEX session_credit_student_created_idx
  ON session_credit_transactions (student_id, created_at DESC);

CREATE VIEW session_balances AS
SELECT
  students.user_id AS student_id,
  COALESCE(SUM(credits.amount_delta) FILTER (WHERE credits.amount_delta > 0), 0)::INTEGER
    AS total_sessions,
  COALESCE(-SUM(credits.amount_delta) FILTER (WHERE credits.amount_delta < 0), 0)::INTEGER
    AS used_sessions,
  COALESCE(SUM(credits.amount_delta), 0)::INTEGER AS remaining_sessions
FROM student_profiles AS students
LEFT JOIN session_credit_transactions AS credits ON credits.student_id = students.user_id
GROUP BY students.user_id;

CREATE TABLE progress_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  teacher_id UUID REFERENCES teacher_profiles(user_id) ON DELETE SET NULL,
  progress_type VARCHAR(20) NOT NULL DEFAULT 'memorization'
    CHECK (progress_type IN ('memorization', 'revision')),
  surah_number SMALLINT NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  start_ayah SMALLINT NOT NULL CHECK (start_ayah > 0),
  end_ayah SMALLINT NOT NULL CHECK (end_ayah >= start_ayah),
  juz_number SMALLINT CHECK (juz_number IS NULL OR juz_number BETWEEN 1 AND 30),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX progress_records_student_created_idx
  ON progress_records (student_id, created_at DESC);

CREATE TABLE daily_wirds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  wird_description TEXT NOT NULL,
  start_reference VARCHAR(200) NOT NULL,
  end_reference VARCHAR(200) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, student_id)
);

CREATE UNIQUE INDEX daily_wirds_one_active_per_student
  ON daily_wirds (student_id)
  WHERE is_active;

CREATE TABLE daily_wird_completions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  wird_id UUID NOT NULL,
  completion_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_completed BOOLEAN NOT NULL DEFAULT TRUE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, completion_date),
  FOREIGN KEY (wird_id, student_id)
    REFERENCES daily_wirds(id, student_id)
    ON DELETE RESTRICT
);

CREATE TABLE baqarah_daily_completions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  completion_date DATE NOT NULL DEFAULT CURRENT_DATE,
  last_ayah SMALLINT CHECK (last_ayah IS NULL OR last_ayah BETWEEN 1 AND 286),
  last_page SMALLINT CHECK (last_page IS NULL OR last_page BETWEEN 1 AND 604),
  notes TEXT,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, completion_date),
  CHECK (NOT is_completed OR completed_at IS NOT NULL)
);

CREATE TABLE adhkar_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(200) NOT NULL,
  content TEXT NOT NULL,
  category VARCHAR(30) NOT NULL
    CHECK (category IN ('morning', 'evening', 'after_prayer')),
  repetition_count INTEGER NOT NULL CHECK (repetition_count > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE adhkar_daily_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  adhkar_item_id UUID NOT NULL REFERENCES adhkar_items(id) ON DELETE RESTRICT,
  progress_date DATE NOT NULL DEFAULT CURRENT_DATE,
  repetition_count INTEGER NOT NULL DEFAULT 0 CHECK (repetition_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, adhkar_item_id, progress_date)
);

CREATE TABLE certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES student_profiles(user_id) ON DELETE RESTRICT,
  title VARCHAR(200) NOT NULL,
  certificate_number VARCHAR(100) NOT NULL UNIQUE,
  issued_by UUID REFERENCES users(id) ON DELETE SET NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  file_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX conversations_user_updated_idx ON conversations (user_id, updated_at DESC);

CREATE TABLE chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_type VARCHAR(20) NOT NULL CHECK (sender_type IN ('user', 'assistant', 'system')),
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX chat_messages_conversation_created_idx
  ON chat_messages (conversation_id, created_at);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(120) NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX audit_logs_user_created_idx ON audit_logs (user_id, created_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);


CREATE TABLE auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);
CREATE INDEX auth_sessions_expiry_idx ON auth_sessions (expires_at);

CREATE TABLE password_reset_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


CREATE OR REPLACE VIEW session_balances AS
SELECT
  students.user_id AS student_id,
  COALESCE(SUM(credits.amount_delta) FILTER (WHERE credits.amount_delta > 0), 0)::INTEGER
    AS total_sessions,
  COALESCE(-SUM(credits.amount_delta) FILTER (WHERE credits.reason = 'attendance'), 0)::INTEGER
    AS used_sessions,
  COALESCE(SUM(credits.amount_delta), 0)::INTEGER AS remaining_sessions
FROM student_profiles AS students
LEFT JOIN session_credit_transactions AS credits ON credits.student_id = students.user_id
GROUP BY students.user_id;


INSERT INTO schema_migrations (filename) VALUES ('001_initial_schema.sql'), ('002_auth_sessions.sql'), ('003_balance_view.sql') ON CONFLICT (filename) DO NOTHING;