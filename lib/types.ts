export type Lang = "mr" | "hi" | "en";
export type Role = "teacher" | "parent";
export type SalutationCode = "mr" | "mrs" | "ms" | "dr";

export interface UserProfile {
  id: string;
  role: Role | null;
  phone: string;
  salutation: SalutationCode | string | null;
  name: string | null;
  school_name: string | null;
  preferred_language: Lang;
  consent_accepted_at: string;
  created_at: string;
}

export interface ClassRecord {
  id: string;
  teacher_id: string;
  name: string;
  standard: string | null;
  division: string | null;
  invite_code: string;
  expected_parent_count: number | null;
  created_at: string;
  approved_count?: number;
  pending_count?: number;
  notice_thread_id?: string | null;
}

export interface ChildProfile {
  id: string;
  parent_id: string;
  name: string;
  roll_number: string;
  created_at: string;
  active_enrollment_count?: number;
}

export interface EnrollmentRecord {
  id: string;
  class_id: string;
  parent_id: string;
  child_id?: string | null;
  child_name: string;
  roll_number: string;
  status: "pending" | "approved" | "rejected";
  approved_at: string | null;
  created_at: string;
  parent_salutation?: string | null;
  parent_name?: string | null;
  parent_phone?: string;
  class_name?: string;
  class_standard?: string | null;
  class_division?: string | null;
  school_name?: string | null;
  teacher_salutation?: string | null;
  teacher_name?: string | null;
  notice_thread_id?: string | null;
  private_thread_id?: string | null;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  class_id: string | null;
  thread_id: string | null;
  is_read: boolean;
  created_at: string;
}

export type LocalizedTextMap = {
  mr: string;
  hi: string;
  en: string;
};

export type LocalizedKeyPoints = {
  mr: string[];
  hi: string[];
  en: string[];
};

export interface AttachmentMeta {
  path: string;
  mime_type: string;
  file_name: string;
  ai_summary: LocalizedTextMap;
  unreadable: boolean;
}

export interface MessageRecord {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_role?: Role | null;
  sender_salutation?: string | null;
  sender_name?: string | null;
  original_text: string;
  original_language: Lang;
  original_audio_path: string | null;
  translated_text: LocalizedTextMap;
  tts_audio_paths: Partial<Record<Lang, string>>;
  key_points: LocalizedKeyPoints;
  attachments: AttachmentMeta[];
  spoken_number_confirmation: LocalizedTextMap | null;
  is_untranslated_fallback: boolean;
  reply_to_message_id?: string | null;
  reply_to_translated_text?: LocalizedTextMap | null;
  reply_to_original_text?: string | null;
  created_at: string;
  my_receipt_status?: "sent" | "delivered" | "heard" | "replied" | null;
  receipt_summary?: {
    total: number;
    heard_count: number;
    unheard_parents: Array<{
      parent_id: string;
      parent_salutation?: string | null;
      parent_name: string | null;
      child_name: string;
      status: string;
      last_reminded_at: string | null;
    }>;
  };
}

export interface PrepareResponse {
  audio_quality: "clear" | "noisy_unclear" | "silent";
  confidence: number;
  detected_language: Lang;
  raw_transcript: string;
  clean_text: string;
  contains_numbers_dates_or_amounts: boolean;
  spoken_number_confirmation: LocalizedTextMap | null;
  key_points: LocalizedKeyPoints;
  translations: LocalizedTextMap;
  attachment_summaries: Array<{
    path: string;
    unreadable: boolean;
    summary: LocalizedTextMap;
  }>;
  is_untranslated_fallback: boolean;
  preview_audio_url: string | null;
  preview_audio_path: string | null;
  preview_tts_error?: string | null;
}
