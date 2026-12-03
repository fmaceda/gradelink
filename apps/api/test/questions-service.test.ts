import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { questions } from "../src/db/schema.ts";
import { toTeacherQuestion } from "../src/services/questions.ts";

type QuestionRow = typeof questions.$inferSelect;

const QUESTION_ID = "0b6f1e4c-2f4a-4c1e-9a43-5d2b8c1f7e90";
const CREATED_AT = "2026-11-26T10:00:00.000Z";
const UPDATED_AT = "2026-11-27T11:30:00.000Z";

// Overrides are unknown on purpose: $type is compile-time only, so a stored row can hold anything.
function multipleChoiceRow(overrides: Record<string, unknown> = {}): QuestionRow {
  return {
    id: QUESTION_ID,
    teacherId: "fabricated-teacher",
    type: "multiple_choice",
    prompt: "Which is a prime number?",
    options: [
      { id: "a", text: "4" },
      { id: "b", text: "7" },
    ],
    answerKey: { correctOptionIds: ["b"] },
    points: 1,
    archivedAt: null,
    createdAt: new Date(CREATED_AT),
    updatedAt: new Date(UPDATED_AT),
    ...overrides,
  };
}

function trueFalseRow(overrides: Record<string, unknown> = {}): QuestionRow {
  return multipleChoiceRow({
    type: "true_false",
    prompt: "The sky is blue.",
    options: [
      { id: "true", text: "True" },
      { id: "false", text: "False" },
    ],
    answerKey: { correctOptionIds: ["false"] },
    points: 2,
    ...overrides,
  });
}

describe("toTeacherQuestion", () => {
  // Whole objects, so an extra column such as teacherId fails the test.
  it("returns exactly the API fields of a multiple-choice row", () => {
    expect(toTeacherQuestion(multipleChoiceRow())).toEqual({
      id: QUESTION_ID,
      type: "multiple_choice",
      prompt: "Which is a prime number?",
      options: [
        { id: "a", text: "4" },
        { id: "b", text: "7" },
      ],
      answerKey: { correctOptionIds: ["b"] },
      points: 1,
      createdAt: CREATED_AT,
      updatedAt: UPDATED_AT,
    });
  });

  it("returns exactly the API fields of a true/false row", () => {
    expect(toTeacherQuestion(trueFalseRow())).toEqual({
      id: QUESTION_ID,
      type: "true_false",
      prompt: "The sky is blue.",
      options: [
        { id: "true", text: "True" },
        { id: "false", text: "False" },
      ],
      answerKey: { correctOptionIds: ["false"] },
      points: 2,
      createdAt: CREATED_AT,
      updatedAt: UPDATED_AT,
    });
  });

  it("leaves archivedAt out of an archived row", () => {
    const question = toTeacherQuestion(multipleChoiceRow({ archivedAt: new Date(UPDATED_AT) }));

    expect(question).not.toHaveProperty("archivedAt");
  });

  it("keeps fractional points", () => {
    expect(toTeacherQuestion(multipleChoiceRow({ points: 0.5 })).points).toBe(0.5);
  });

  it.each([
    [
      "a correct id that names no option",
      multipleChoiceRow({ answerKey: { correctOptionIds: ["z"] } }),
    ],
    ["two correct ids", multipleChoiceRow({ answerKey: { correctOptionIds: ["a", "b"] } })],
    [
      "changed true/false text",
      trueFalseRow({
        options: [
          { id: "true", text: "Yes" },
          { id: "false", text: "No" },
        ],
      }),
    ],
    ["options that aren't an array", multipleChoiceRow({ options: "corrupt" })],
    ["a missing answer key", multipleChoiceRow({ answerKey: null })],
    [
      "an extra key inside an option",
      multipleChoiceRow({
        options: [
          { id: "a", text: "4" },
          { id: "b", text: "7", isCorrect: true },
        ],
      }),
    ],
    ["a type that isn't built yet", multipleChoiceRow({ type: "short_answer" })],
    ["points of 0", multipleChoiceRow({ points: 0 })],
  ])("throws on a stored row with %s", (_label, row) => {
    expect(() => toTeacherQuestion(row)).toThrow(z.ZodError);
  });
});
