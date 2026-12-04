import {
  type ChoiceAnswerKey,
  type ChoiceOptions,
  type CreateQuestionBody,
  type TeacherQuestion,
  TRUE_FALSE_OPTIONS,
  teacherQuestionSchema,
} from "@gradelink/shared";
import { db } from "../db/client.ts";
import { questions } from "../db/schema.ts";

type QuestionRow = typeof questions.$inferSelect;
// The two JSONB columns a body becomes: options for students, the answer key for the grader.
type StoredChoice = { options: ChoiceOptions; answerKey: ChoiceAnswerKey };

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

// Ids by position: "a", "b", ... OPTIONS_MAX is 10, so the last is "j" (optionIdSchema).
function optionId(index: number): string {
  return String.fromCharCode("a".charCodeAt(0) + index);
}

function storedChoice(body: CreateQuestionBody): StoredChoice {
  switch (body.type) {
    case "multiple_choice": {
      const withIds = body.options.map((option, index) => ({ ...option, id: optionId(index) }));
      return {
        options: withIds.map((option) => ({ id: option.id, text: option.text })),
        answerKey: {
          correctOptionIds: withIds.filter((option) => option.isCorrect).map((option) => option.id),
        },
      };
    }
    case "true_false":
      return {
        options: [...TRUE_FALSE_OPTIONS],
        answerKey: { correctOptionIds: [body.correctOptionId] },
      };
    default: {
      const _exhaustive: never = body;
      throw new Error("Unknown question type");
    }
  }
}

export async function createQuestion(
  teacherId: string,
  body: CreateQuestionBody,
): Promise<TeacherQuestion> {
  const choice = storedChoice(body);

  // One transaction, so a row that fails the read-back parse is rolled back, not left stored.
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(questions)
      .values({
        teacherId,
        type: body.type,
        prompt: body.prompt,
        points: body.points,
        options: choice.options,
        answerKey: choice.answerKey,
      })
      .returning();

    if (row === undefined) {
      throw new Error("Question insert returned no row");
    }

    return toTeacherQuestion(row);
  });
}
