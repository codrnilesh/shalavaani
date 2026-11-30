import { dbQuery } from "./db";

export async function createNotification(input: {
  userId: string;
  type: string;
  title: string;
  body?: string;
  classId?: string | null;
  threadId?: string | null;
}): Promise<void> {
  await dbQuery(
    `INSERT INTO notifications (user_id, type, title, body, class_id, thread_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      input.userId,
      input.type,
      input.title,
      input.body || "",
      input.classId ?? null,
      input.threadId ?? null,
    ]
  );
}
