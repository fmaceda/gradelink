import { type TeacherQuestion, teacherQuestionSchema } from "@gradelink/shared";
import type { questions } from "../db/schema.ts";

type QuestionRow = typeof questions.$inferSelect;

// Every question leaving the API goes through here. $type doesn't check what's stored, so a corrupt
// row throws instead of reaching a response (BP-016).
export function toTeacherQuestion(row: QuestionRow): TeacherQuestion {
  return teacherQuestionSchema.parse({
    id: row.id,
    type: row.type,
    prompt: row.prompt,
    options: row.options,
    answerKey: row.answerKey,
    points: row.points,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
