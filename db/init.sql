CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS otp_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_otp_codes_phone_created_at
  ON otp_codes (phone, created_at DESC);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NULL CHECK (role IN ('teacher', 'parent')),
  phone text UNIQUE NOT NULL,
  salutation text NULL,
  name text NULL,
  school_name text NULL,
  preferred_language text NOT NULL DEFAULT 'mr' CHECK (preferred_language IN ('mr', 'hi', 'en')),
  consent_accepted_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS salutation text NULL;

CREATE TABLE IF NOT EXISTS children (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  roll_number text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_children_parent_id
  ON children (parent_id, created_at ASC);

CREATE TABLE IF NOT EXISTS classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  standard text NULL,
  division text NULL,
  invite_code text UNIQUE NOT NULL,
  expected_parent_count int NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE classes
  ADD COLUMN IF NOT EXISTS standard text NULL;

ALTER TABLE classes
  ADD COLUMN IF NOT EXISTS division text NULL;

CREATE TABLE IF NOT EXISTS enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  parent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id uuid NULL REFERENCES children(id) ON DELETE RESTRICT,
  child_name text NOT NULL,
  roll_number text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  approved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (class_id, parent_id, child_name, roll_number)
);

ALTER TABLE enrollments
  ADD COLUMN IF NOT EXISTS child_id uuid NULL REFERENCES children(id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('notice', 'private')),
  enrollment_id uuid NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_threads_unique_notice_per_class
  ON threads (class_id)
  WHERE type = 'notice';

CREATE UNIQUE INDEX IF NOT EXISTS idx_threads_unique_private_per_enrollment
  ON threads (enrollment_id)
  WHERE type = 'private';

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id),
  original_text text NOT NULL,
  original_language text NOT NULL CHECK (original_language IN ('mr', 'hi', 'en')),
  original_audio_path text NULL,
  translated_text jsonb NOT NULL,
  tts_audio_paths jsonb NOT NULL DEFAULT '{}'::jsonb,
  key_points jsonb NOT NULL DEFAULT '{"mr":[],"hi":[],"en":[]}'::jsonb,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  spoken_number_confirmation jsonb NULL,
  is_untranslated_fallback boolean NOT NULL DEFAULT false,
  reply_to_message_id uuid NULL REFERENCES messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id uuid NULL REFERENCES messages(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_messages_thread_created_at
  ON messages (thread_id, created_at ASC);

CREATE TABLE IF NOT EXISTS message_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  parent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'heard', 'replied')),
  heard_at timestamptz NULL,
  replied_at timestamptz NULL,
  last_reminded_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, parent_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  class_id uuid NULL,
  thread_id uuid NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created_at
  ON notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_classes_teacher_id
  ON classes (teacher_id);

CREATE INDEX IF NOT EXISTS idx_enrollments_parent_status
  ON enrollments (parent_id, status);

CREATE INDEX IF NOT EXISTS idx_enrollments_child_id
  ON enrollments (child_id);

CREATE INDEX IF NOT EXISTS idx_message_receipts_parent_id
  ON message_receipts (parent_id);

CREATE INDEX IF NOT EXISTS idx_messages_reply_to
  ON messages (reply_to_message_id);

CREATE INDEX IF NOT EXISTS idx_messages_original_audio
  ON messages (original_audio_path);
