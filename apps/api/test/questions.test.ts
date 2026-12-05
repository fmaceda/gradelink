// /api/teacher/questions through the real app, signed in as fabricated teachers
// (TASK-011). Cross-teacher cases live in teacher-isolation.test.ts; caps are step 7's.
import { randomUUID } from "node:crypto";
import {
  errorBodySchema,
  teacherQuestionListSchema,
  teacherQuestionSchema,
} from "@gradelink/shared";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { db, pool } from "../src/db/client.ts";
import { questions } from "../src/db/schema.ts";
import { env } from "../src/env.ts";
import { captureOutput, listen } from "./support/server.ts";
import { createTwoTeachers, type TeacherPair, withTwoTeachers } from "./support/teachers.ts";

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

type NewQuestion = typeof questions.$inferInsert;

// For rows the API can't create: archived, corrupt, or with chosen timestamps.
async function insertQuestion(teacherId: string, overrides: Partial<NewQuestion> = {}) {
  const [row] = await db
    .insert(questions)
    .values({
      teacherId,
      type: "true_false",
      prompt: "Stored directly",
      options: [
        { id: "true", text: "True" },
        { id: "false", text: "False" },
      ],
      answerKey: { correctOptionIds: ["true"] },
      ...overrides,
    })
    .returning();
  if (row === undefined) throw new Error("insert returned no row");
  return row;
}

function day(n: number) {
  return new Date(`2026-11-0${n}T10:00:00.000Z`);
}

describe("/api/teacher/questions", () => {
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

  // Each cap at its limit and one past it, through the route (the shared tests cover the schemas).
  describe("caps", () => {
    function optionsOf(count: number) {
      return Array.from({ length: count }, (_, index) => ({
        text: `Option ${index}`,
        isCorrect: index === 0,
      }));
    }

    it.each([
      ["a 1000-character prompt", { prompt: "x".repeat(1000) }],
      [
        "a 200-character option",
        {
          options: [
            { text: "y".repeat(200), isCorrect: true },
            { text: "z", isCorrect: false },
          ],
        },
      ],
      ["10 options", { options: optionsOf(10) }],
      ["2 options", { options: optionsOf(2) }],
      ["1000 points", { points: 1000 }],
    ])("accepts %s", async (_label, overrides) => {
      const question = await createdQuestion(multipleChoiceBody(overrides));

      const row = await storedRow(question.id);
      expect(row.prompt).toBe(question.prompt);
      expect(row.options).toEqual(question.options);
      expect(row.points).toBe(question.points);
    });

    it("stores a trimmed prompt at its full 1000 characters", async () => {
      const question = await createdQuestion(
        multipleChoiceBody({ prompt: ` ${"x".repeat(1000)} ` }),
      );

      expect(question.prompt).toHaveLength(1000);
    });

    it.each([
      ["a 1001-character prompt", { prompt: "x".repeat(1001) }, "body.prompt"],
      [
        "a 201-character option",
        {
          options: [
            { text: "y".repeat(201), isCorrect: true },
            { text: "z", isCorrect: false },
          ],
        },
        "body.options.0.text",
      ],
      ["11 options", { options: optionsOf(11) }, "body.options"],
      ["1 option", { options: optionsOf(1) }, "body.options"],
      ["1000.01 points", { points: 1000.01 }, "body.points"],
      [
        "no correct option",
        {
          options: [
            { text: "4", isCorrect: false },
            { text: "7", isCorrect: false },
          ],
        },
        "body.options",
      ],
    ])("rejects %s without storing anything", async (_label, overrides, field) => {
      const before = await rowCount();

      const error = await validationError(await create(multipleChoiceBody(overrides)));

      expect(Object.keys(error.fields ?? {})).toEqual([field]);
      expect(await rowCount()).toBe(before);
    });
  });

  // Escaping is the UI's job (TASK-012). The API stores and returns the text unchanged, as JSON.
  describe("HTML in text", () => {
    const html = "<img src=x onerror=alert(1)>";

    it("stores and returns a prompt and an option as literal text", async () => {
      const response = await create(
        multipleChoiceBody({
          prompt: html,
          options: [
            { text: html, isCorrect: true },
            { text: "plain", isCorrect: false },
          ],
        }),
      );

      expect(response.status).toBe(201);
      expect(response.headers.get("content-type")).toContain("application/json");
      const question = teacherQuestionSchema.parse(await response.json());
      expect(question.prompt).toBe(html);
      expect(question.options[0]?.text).toBe(html);
      const row = await storedRow(question.id);
      expect(row.prompt).toBe(html);
      expect(row.options[0]?.text).toBe(html);
    });
  });

  describe("error fields", () => {
    it("names every bad field without echoing any submitted value", async () => {
      const marker = "fabricated-marker-41c7";

      const error = await validationError(
        await create(
          multipleChoiceBody({
            prompt: marker.repeat(50),
            options: [
              { text: marker.repeat(10), isCorrect: true },
              { text: "7", isCorrect: false },
            ],
            extra: marker,
          }),
        ),
      );

      expect(Object.keys(error.fields ?? {}).sort()).toEqual([
        "body",
        "body.options.0.text",
        "body.prompt",
      ]);
      expect(JSON.stringify(error)).not.toContain(marker);
    });
  });

  describe("GET /:id", () => {
    it("returns the teacher's own question, without archivedAt", async () => {
      const created = await createdQuestion(multipleChoiceBody({ points: 0.5 }));

      const response = await teachers.a.request({ path: `${PATH}/${created.id}` });

      expect(response.status).toBe(200);
      const json: unknown = await response.json();
      expect(json).not.toHaveProperty("archivedAt");
      expect(teacherQuestionSchema.parse(json)).toEqual(created);
    });

    it("answers 404 for an id that doesn't exist", async () => {
      const response = await teachers.a.request({ path: `${PATH}/${randomUUID()}` });

      expect(response.status).toBe(404);
      expect(errorBodySchema.parse(await response.json()).error.code).toBe("NOT_FOUND");
    });

    // TASK-011 decision: archived questions are 404 on GET until TASK-029.
    it("answers an archived id exactly like a missing one", async () => {
      const archived = await insertQuestion(teachers.a.id, { archivedAt: new Date() });

      const archivedResponse = await teachers.a.request({ path: `${PATH}/${archived.id}` });
      const missingResponse = await teachers.a.request({ path: `${PATH}/${randomUUID()}` });

      expect(archivedResponse.status).toBe(404);
      expect(archivedResponse.headers.get("content-type")).toBe(
        missingResponse.headers.get("content-type"),
      );
      expect(await archivedResponse.text()).toBe(await missingResponse.text());
    });

    it("rejects an id that isn't a uuid before any lookup", async () => {
      const error = await validationError(await teachers.a.request({ path: `${PATH}/not-a-uuid` }));

      expect(Object.keys(error.fields ?? {})).toEqual(["params.id"]);
    });
  });

  describe("PUT /:id", () => {
    function update(id: string, body: unknown) {
      return teachers.a.request({ method: "PUT", path: `${PATH}/${id}`, body });
    }

    async function updatedQuestion(id: string, body: unknown) {
      const response = await update(id, body);
      expect(response.status).toBe(200);
      return teacherQuestionSchema.parse(await response.json());
    }

    it("replaces the prompt, options, correct answer and points", async () => {
      const created = await createdQuestion(multipleChoiceBody({ points: 2 }));

      const updated = await updatedQuestion(
        created.id,
        multipleChoiceBody({
          prompt: "Which is an even number?",
          options: [
            { text: "3", isCorrect: false },
            { text: "8", isCorrect: true },
          ],
          points: 4,
        }),
      );

      expect(updated).toMatchObject({
        id: created.id,
        type: "multiple_choice",
        prompt: "Which is an even number?",
        options: [
          { id: "a", text: "3" },
          { id: "b", text: "8" },
        ],
        answerKey: { correctOptionIds: ["b"] },
        points: 4,
      });
      const row = await storedRow(created.id);
      expect(row).toMatchObject({
        prompt: updated.prompt,
        options: updated.options,
        answerKey: updated.answerKey,
        points: 4,
      });
    });

    // TASK-011 decision: option ids are regenerated from the new positions on every edit.
    it("gives reordered options the ids of their new positions", async () => {
      const created = await createdQuestion(multipleChoiceBody());

      const updated = await updatedQuestion(
        created.id,
        multipleChoiceBody({
          options: [
            { text: "9", isCorrect: false },
            { text: "4", isCorrect: false },
            { text: "7", isCorrect: true },
          ],
        }),
      );

      expect(updated.options).toEqual([
        { id: "a", text: "9" },
        { id: "b", text: "4" },
        { id: "c", text: "7" },
      ]);
      expect(updated.answerKey).toEqual({ correctOptionIds: ["c"] });
    });

    // TASK-011 decision: a PUT is the whole question, so a left-out points is the create default.
    it("stores 1 when points is left out", async () => {
      const created = await createdQuestion(multipleChoiceBody({ points: 3 }));

      const updated = await updatedQuestion(created.id, multipleChoiceBody());

      expect(updated.points).toBe(1);
      expect((await storedRow(created.id)).points).toBe(1);
    });

    it("changes a true/false answer and keeps the fixed options", async () => {
      const created = await createdQuestion(trueFalseBody({ correctOptionId: "false" }));

      const updated = await updatedQuestion(created.id, trueFalseBody({ correctOptionId: "true" }));

      expect(updated.options).toEqual([
        { id: "true", text: "True" },
        { id: "false", text: "False" },
      ]);
      expect(updated.answerKey).toEqual({ correctOptionIds: ["true"] });
    });

    it("rejects a type change with a type field error and leaves the question as it was", async () => {
      const created = await createdQuestion(multipleChoiceBody());
      const before = await storedRow(created.id);

      const error = await validationError(await update(created.id, trueFalseBody()));

      expect(Object.keys(error.fields ?? {})).toEqual(["body.type"]);
      expect(JSON.stringify(error)).not.toContain("true_false");
      expect(await storedRow(created.id)).toEqual(before);
    });

    // Fixed past dates, so the check holds whatever the database and test clocks say.
    it("moves updatedAt forward and keeps createdAt", async () => {
      const row = await insertQuestion(teachers.a.id, { createdAt: day(1), updatedAt: day(1) });

      const updated = await updatedQuestion(row.id, trueFalseBody());

      expect(updated.createdAt).toBe(day(1).toISOString());
      expect(new Date(updated.updatedAt).getTime()).toBeGreaterThan(day(1).getTime());
      const stored = await storedRow(row.id);
      expect(stored.createdAt).toEqual(day(1));
      expect(stored.updatedAt.getTime()).toBeGreaterThan(day(1).getTime());
    });

    it("answers an archived id exactly like a missing one, and leaves it alone", async () => {
      const archived = await insertQuestion(teachers.a.id, { archivedAt: new Date() });
      const before = await storedRow(archived.id);

      const archivedResponse = await update(archived.id, trueFalseBody({ prompt: "Changed" }));
      const missingResponse = await update(randomUUID(), trueFalseBody({ prompt: "Changed" }));

      expect(archivedResponse.status).toBe(404);
      expect(missingResponse.status).toBe(404);
      expect(await archivedResponse.text()).toBe(await missingResponse.text());
      expect(await storedRow(archived.id)).toEqual(before);
    });

    it("rejects an id that isn't a uuid", async () => {
      const error = await validationError(await update("not-a-uuid", trueFalseBody()));

      expect(Object.keys(error.fields ?? {})).toEqual(["params.id"]);
    });

    it("rejects an unknown field and leaves the question as it was", async () => {
      const created = await createdQuestion(multipleChoiceBody());
      const before = await storedRow(created.id);

      const error = await validationError(
        await update(created.id, multipleChoiceBody({ teacher_id: teachers.b.id })),
      );

      expect(error.fields).toEqual({ body: "Contains an unexpected field." });
      expect(await storedRow(created.id)).toEqual(before);
    });
  });

  // Each list test gets its own teachers, so the bank starts empty and exact lists can be compared.
  describe("GET /", () => {
    async function listIds(teacher: TeacherPair["a"]) {
      const response = await teacher.request({ path: PATH });
      expect(response.status).toBe(200);
      const list = teacherQuestionListSchema.parse(await response.json());
      return list.questions.map((question) => question.id);
    }

    it("returns an empty list for a new teacher", async () => {
      await withTwoTeachers(server.url, async ({ a }) => {
        expect(await listIds(a)).toEqual([]);
      });
    });

    it("returns questions newest first", async () => {
      await withTwoTeachers(server.url, async ({ a }) => {
        const oldest = await insertQuestion(a.id, { createdAt: day(1) });
        const newest = await insertQuestion(a.id, { createdAt: day(3) });
        const middle = await insertQuestion(a.id, { createdAt: day(2) });

        expect(await listIds(a)).toEqual([newest.id, middle.id, oldest.id]);
      });
    });

    it("breaks a created_at tie by id, descending", async () => {
      await withTwoTeachers(server.url, async ({ a }) => {
        const first = await insertQuestion(a.id, { createdAt: day(1) });
        const second = await insertQuestion(a.id, { createdAt: day(1) });

        // Postgres orders uuids by bytes, the same as lowercase hex strings.
        expect(await listIds(a)).toEqual([first.id, second.id].sort().reverse());
      });
    });

    it("leaves out archived questions", async () => {
      await withTwoTeachers(server.url, async ({ a }) => {
        const live = await insertQuestion(a.id);
        await insertQuestion(a.id, { archivedAt: new Date() });

        expect(await listIds(a)).toEqual([live.id]);
      });
    });
  });

  // TASK-011 decision: one bad stored row fails the whole list.
  describe("a corrupt stored row", () => {
    it("answers 500 on GET and on the list, and logs only the error code", async () => {
      await withTwoTeachers(server.url, async ({ a }) => {
        const marker = "Corrupt marker text";
        const corrupt = await insertQuestion(a.id, {
          prompt: marker,
          answerKey: { correctOptionIds: ["z"] },
        });
        const output = captureOutput();
        try {
          for (const path of [`${PATH}/${corrupt.id}`, PATH]) {
            const response = await a.request({ path });
            const body = await response.text();

            expect(response.status).toBe(500);
            expect(errorBodySchema.parse(JSON.parse(body)).error.code).toBe("INTERNAL_ERROR");
            expect(body).not.toContain(marker);
          }
          await output.waitFor("unhandled (ZodError)");
          expect(output.text()).not.toContain(marker);
        } finally {
          output.stop();
        }
      });
    });
  });

  describe("signed out", () => {
    it.each([
      ["the list", PATH],
      ["one question", `${PATH}/${randomUUID()}`],
    ])("answers 401 for %s", async (_label, path) => {
      const response = await fetch(`${server.url}${path}`, {
        headers: { origin: env.BETTER_AUTH_URL },
      });

      expect(response.status).toBe(401);
      expect(errorBodySchema.parse(await response.json()).error.code).toBe("UNAUTHENTICATED");
    });

    it("answers 401 to an update and changes nothing", async () => {
      const row = await insertQuestion(teachers.a.id);
      const before = await storedRow(row.id);

      const response = await fetch(`${server.url}${PATH}/${row.id}`, {
        method: "PUT",
        headers: { origin: env.BETTER_AUTH_URL, "content-type": "application/json" },
        body: JSON.stringify(trueFalseBody({ prompt: "Changed" })),
      });

      expect(response.status).toBe(401);
      expect(errorBodySchema.parse(await response.json()).error.code).toBe("UNAUTHENTICATED");
      expect(await storedRow(row.id)).toEqual(before);
    });

    it("answers 401 to a create and stores nothing", async () => {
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
