import { createQuestionBodySchema } from "@gradelink/shared";
import { Router } from "express";
import { z } from "zod";
import { currentTeacherId } from "../../middleware/require-teacher.ts";
import { validated } from "../../middleware/validate.ts";
import { createQuestion } from "../../services/questions.ts";

// /api/teacher/questions. requireTeacher already ran (routes/index.ts). Each handler parses with a
// shared schema, calls one service function with the session's teacher id, and returns (BP-037).
export function createQuestionsRouter(): Router {
  const router = Router();
  router.post(
    "/",
    validated(
      { body: createQuestionBodySchema, params: z.strictObject({}), query: z.strictObject({}) },
      async ({ body }, _req, res) => {
        const teacherId = currentTeacherId(res);
        const createdQuestion = await createQuestion(teacherId, body);
        res.status(201).json(createdQuestion);
      },
    ),
  );
  return router;
}
