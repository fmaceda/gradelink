// POST /api/teacher/questions through the real app, signed in as fabricated teachers
// (TASK-011). Cross-teacher cases live in teacher-isolation.test.ts; caps are step 7's.
import { errorBodySchema, teacherQuestionSchema } from "@gradelink/shared";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { db, pool } from "../src/db/client.ts";
import { questions } from "../src/db/schema.ts";
import { env } from "../src/env.ts";
import { listen } from "./support/server.ts";
import { createTwoTeachers, type TeacherPair } from "./support/teachers.ts";

const PATH = "/api/teacher/questions";

function multipleChoiceBody(overrides: Record<string, unknown> = {}) {
  return {
    type: "multiple_choice",
    prompt: "Which is a prime number?",
    options: [
      { text: "4", isCorrect: false },
      { text: "7", isCorrect: true },
      { text: "9", isCorrect: false },
    ],
    ...overrides,
  };
}

function trueFalseBody(overrides: Record<string, unknown> = {}) {
  return { type: "true_false", prompt: "The sky is blue.", correctOptionId: "false", ...overrides };
}

describe("POST /api/teacher/questions", () => {
  let server: Awaited<ReturnType<typeof listen>>;
  let teachers: TeacherPair;

  beforeAll(async () => {
    server = await listen(createApp());
    teachers = await createTwoTeachers(server.url);
  });

  afterAll(async () => {
    try {
      await teachers?.cleanup();
      await server?.close();
    } finally {
      await pool.end();
    }
  });

  function create(body: unknown) {
    return teachers.a.request({ method: "POST", path: PATH, body });
  }

  async function storedRow(id: string) {
    const [row] = await db.select().from(questions).where(eq(questions.id, id));
    if (row === undefined) throw new Error("question not stored");
    return row;
  }

  // Only teacher A's rows, so other test files writing at the same time can't change the count.
  async function rowCount() {
    const [result] = await db
      .select({ value: count() })
      .from(questions)
      .where(eq(questions.teacherId, teachers.a.id));
    return result?.value ?? 0;
  }

  async function createdQuestion(body: unknown) {
    const response = await create(body);
    expect(response.status).toBe(201);
    return teacherQuestionSchema.parse(await response.json());
  }

  async function validationError(response: Response) {
    expect(response.status).toBe(400);
    const body = errorBodySchema.parse(await response.json());
    expect(body.error.code).toBe("VALIDATION_ERROR");
    return body.error;
  }

  describe("create", () => {
    it("stores a multiple-choice question for the signed-in teacher", async () => {
      const question = await createdQuestion(multipleChoiceBody());

      expect(question).toMatchObject({
        type: "multiple_choice",
        prompt: "Which is a prime number?",
        options: [
          { id: "a", text: "4" },
          { id: "b", text: "7" },
          { id: "c", text: "9" },
        ],
        answerKey: { correctOptionIds: ["b"] },
      });
      expect((await storedRow(question.id)).teacherId).toBe(teachers.a.id);
    });

    it("stores a true/false question with the fixed options", async () => {
      const question = await createdQuestion(trueFalseBody());

      expect(question).toMatchObject({
        type: "true_false",
        options: [
          { id: "true", text: "True" },
          { id: "false", text: "False" },
        ],
        answerKey: { correctOptionIds: ["false"] },
      });
      expect((await storedRow(question.id)).teacherId).toBe(teachers.a.id);
    });

    // options is the student-visible column (ARCHITECTURE.md rule 14).
    it("keeps the correct flag out of the stored options", async () => {
      const question = await createdQuestion(multipleChoiceBody());

      const row = await storedRow(question.id);
      expect(row.options).toEqual([
        { id: "a", text: "4" },
        { id: "b", text: "7" },
        { id: "c", text: "9" },
      ]);
      expect(row.answerKey).toEqual({ correctOptionIds: ["b"] });
    });
  });

  describe("points", () => {
    it("defaults to 1 when left out", async () => {
      const question = await createdQuestion(multipleChoiceBody());

      expect(question.points).toBe(1);
      expect((await storedRow(question.id)).points).toBe(1);
    });

    it("stores 0.5 exactly", async () => {
      const question = await createdQuestion(trueFalseBody({ points: 0.5 }));

      expect(question.points).toBe(0.5);
      expect((await storedRow(question.id)).points).toBe(0.5);
    });

    it.each([
      ["zero", 0],
      ["a negative number", -1],
      ["a numeric string", "2"],
      ["more than 1000", 1000.5],
    ])("rejects %s without storing anything", async (_label, points) => {
      const before = await rowCount();

      const error = await validationError(await create(multipleChoiceBody({ points })));

      expect(Object.keys(error.fields ?? {})).toEqual(["body.points"]);
      expect(await rowCount()).toBe(before);
    });
  });

  describe("rejected bodies", () => {
    it.each([
      ["teacher_id", "fabricated-teacher-id"],
      ["id", "0b6f1e4c-2f4a-4c1e-9a43-5d2b8c1f7e90"],
      ["status", "published"],
    ])("rejects an unknown %s field without echoing it", async (field, value) => {
      const before = await rowCount();

      const error = await validationError(await create(multipleChoiceBody({ [field]: value })));

      // An exact match, so the field's name can't be in a key or message. Searching the text for it
      // would be unreliable: "id" is inside the fixed word "valid".
      expect(error.fields).toEqual({ body: "Contains an unexpected field." });
      expect(error.message).toBe("Some fields aren't valid.");
      expect(JSON.stringify(error)).not.toContain(value);
      expect(await rowCount()).toBe(before);
    });

    it.each(["short_answer", "multiple_answer"])(
      "rejects the %s type until TASK-024",
      async (type) => {
        const error = await validationError(await create(multipleChoiceBody({ type })));

        expect(Object.keys(error.fields ?? {})).toEqual(["body.type"]);
      },
    );
  });

  describe("signed out", () => {
    it("answers 401 and stores nothing", async () => {
      const before = await rowCount();

      const response = await fetch(`${server.url}${PATH}`, {
        method: "POST",
        headers: { origin: env.BETTER_AUTH_URL, "content-type": "application/json" },
        body: JSON.stringify(multipleChoiceBody()),
      });

      expect(response.status).toBe(401);
      expect(errorBodySchema.parse(await response.json()).error.code).toBe("UNAUTHENTICATED");
      expect(await rowCount()).toBe(before);
    });
  });
});
