import { createQuestionBodySchema, updateQuestionBodySchema, uuidSchema } from "@gradelink/shared";
import { Router } from "express";
import { z } from "zod";
import { currentTeacherId } from "../../middleware/require-teacher.ts";
import { validated } from "../../middleware/validate.ts";
import {
  createQuestion,
  getQuestion,
  listQuestions,
  updateQuestion,
} from "../../services/questions.ts";

const noParams = z.strictObject({});
const noQuery = z.strictObject({});
const byId = z.strictObject({ id: uuidSchema });

// /api/teacher/questions. requireTeacher already ran (routes/index.ts). Each handler parses with a
// shared schema, calls one service function with the session's teacher id, and returns (BP-037).
export function createQuestionsRouter(): Router {
  const router = Router();

  router.get(
    "/",
    validated(
      { body: z.undefined(), params: noParams, query: noQuery },
      async (_input, _req, res) => {
        const teacherId = currentTeacherId(res);
        const questions = await listQuestions(teacherId);
        res.json(questions);
      },
    ),
  );

  router.get(
    "/:id",
    validated(
      { body: z.undefined(), params: byId, query: noQuery },
      async ({ params }, _req, res) => {
        const teacherId = currentTeacherId(res);
        const question = await getQuestion(teacherId, params.id);
        res.json(question);
      },
    ),
  );

  router.post(
    "/",
    validated(
      { body: createQuestionBodySchema, params: noParams, query: noQuery },
      async ({ body }, _req, res) => {
        const teacherId = currentTeacherId(res);
        const createdQuestion = await createQuestion(teacherId, body);
        res.status(201).json(createdQuestion);
      },
    ),
  );

  router.put(
    "/:id",
    validated(
      { body: updateQuestionBodySchema, params: byId, query: noQuery },
      async ({ body, params }, _req, res) => {
        const teacherId = currentTeacherId(res);
        const updatedQuestion = await updateQuestion(teacherId, params.id, body);
        res.json(updatedQuestion);
      },
    ),
  );

  return router;
}
