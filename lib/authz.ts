import { dbQuery } from "./db";
import type { SessionPayload } from "./auth";

export interface ThreadAccessResult {
  allowed: boolean;
  threadId: string;
  classId: string;
  threadType: "notice" | "private";
  teacherId: string;
  enrollmentId: string | null;
  enrollmentParentId: string | null;
  isTeacherOwner: boolean;
  isApprovedParent: boolean;
  canPost: boolean;
}

export async function checkThreadAccess(
  session: SessionPayload,
  threadId: string
): Promise<ThreadAccessResult | null> {
  const res = await dbQuery<{
    thread_id: string;
    class_id: string;
    type: "notice" | "private";
    enrollment_id: string | null;
    teacher_id: string;
    enrollment_parent_id: string | null;
    enrollment_status: string | null;
  }>(
    `SELECT
       t.id AS thread_id,
       t.class_id,
       t.type,
       t.enrollment_id,
       c.teacher_id,
       e.parent_id AS enrollment_parent_id,
       e.status AS enrollment_status
     FROM threads t
     JOIN classes c ON c.id = t.class_id
     LEFT JOIN enrollments e ON e.id = t.enrollment_id
     WHERE t.id = $1`,
    [threadId]
  );

  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  const isTeacherOwner = row.teacher_id === session.userId;

  let isApprovedParent = false;
  if (row.type === "private") {
    isApprovedParent =
      row.enrollment_parent_id === session.userId && row.enrollment_status === "approved";
  } else if (row.type === "notice" && !isTeacherOwner) {
    const enrollCheck = await dbQuery<{ id: string }>(
      `SELECT id FROM enrollments
       WHERE class_id = $1 AND parent_id = $2 AND status = 'approved'
       LIMIT 1`,
      [row.class_id, session.userId]
    );
    isApprovedParent = enrollCheck.rows.length > 0;
  }

  const allowed = isTeacherOwner || isApprovedParent;
  const canPost =
    row.type === "notice" ? isTeacherOwner : isTeacherOwner || isApprovedParent;

  return {
    allowed,
    threadId: row.thread_id,
    classId: row.class_id,
    threadType: row.type,
    teacherId: row.teacher_id,
    enrollmentId: row.enrollment_id,
    enrollmentParentId: row.enrollment_parent_id,
    isTeacherOwner,
    isApprovedParent,
    canPost,
  };
}

export async function checkMessageAccess(
  session: SessionPayload,
  messageId: string
): Promise<(ThreadAccessResult & { messageSenderId: string }) | null> {
  const res = await dbQuery<{ thread_id: string; sender_id: string }>(
    `SELECT thread_id, sender_id FROM messages WHERE id = $1`,
    [messageId]
  );
  if (res.rows.length === 0) return null;
  const threadAccess = await checkThreadAccess(session, res.rows[0].thread_id);
  if (!threadAccess) return null;
  return {
    ...threadAccess,
    messageSenderId: res.rows[0].sender_id,
  };
}

export async function canAccessStoredFile(
  session: SessionPayload,
  relativePath: string
): Promise<boolean> {
  // UI cache files are public/shared safe copy, previews belong to uploader or thread members
  if (relativePath.startsWith("audio-files/ui-cache/")) {
    return true;
  }
  if (relativePath.startsWith(`audio-files/previews/${session.userId}/`)) {
    return true;
  }
  if (relativePath.startsWith(`audio-files/originals/${session.userId}/`)) {
    return true;
  }
  if (relativePath.startsWith(`attachments/${session.userId}/`)) {
    return true;
  }

  // Otherwise check if any message in an accessible thread references this path
  const res = await dbQuery<{ thread_id: string }>(
    `SELECT m.thread_id
     FROM messages m
     WHERE m.original_audio_path = $1
        OR m.tts_audio_paths->>'mr' = $1
        OR m.tts_audio_paths->>'hi' = $1
        OR m.tts_audio_paths->>'en' = $1
        OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(m.attachments) AS att
          WHERE att->>'path' = $1
        )
     LIMIT 5`,
    [relativePath]
  );

  for (const row of res.rows) {
    const access = await checkThreadAccess(session, row.thread_id);
    if (access?.allowed) return true;
  }
  return false;
}
