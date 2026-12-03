import type { ErrorFields } from "@gradelink/shared";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../errors.ts";

type RequestSchemas<B extends z.ZodType, P extends z.ZodType, Q extends z.ZodType> = {
  // Use z.undefined() for a route with no body: Express leaves req.body undefined then.
  body: B;
  params: P;
  query: Q;
};

type ParsedRequest<B extends z.ZodType, P extends z.ZodType, Q extends z.ZodType> = {
  body: z.output<B>;
  params: z.output<P>;
  query: z.output<Q>;
};

type Location = keyof RequestSchemas<z.ZodType, z.ZodType, z.ZodType>;

// Looks through wrappers that don't change which keys an object declares.
function unwrap(schema: unknown): unknown {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault ||
    schema instanceof z.ZodPrefault ||
    schema instanceof z.ZodReadonly ||
    schema instanceof z.ZodLazy ||
    schema instanceof z.ZodCatch
  ) {
    return unwrap(schema.unwrap());
  }
  if (schema instanceof z.ZodPipe) {
    return unwrap(schema.in);
  }
  return schema;
}

function elementSchema(node: unknown, index: number): unknown {
  if (node instanceof z.ZodArray) {
    return node.element;
  }

  if (node instanceof z.ZodTuple) {
    return node.def.items[index];
  }

  return undefined;
}

// One level down the raw, untrusted input. Own keys only, so an inherited one never matches.
function childValue(value: unknown, key: PropertyKey): unknown {
  if (typeof value === "object" && value !== null && Object.hasOwn(value, key)) {
    return Reflect.get(value, key);
  }
  return undefined;
}

// Unwraps the schema and, for a discriminated union, picks the option the input's tag names.
// When no option matches, the union itself comes back.
function resolve(schema: unknown, value: unknown): unknown {
  const node = unwrap(schema);

  if (!(node instanceof z.ZodDiscriminatedUnion)) {
    return node;
  }

  const { discriminator } = node.def;
  const tag = childValue(value, discriminator);
  for (const option of node.options) {
    const object = unwrap(option);
    if (!(object instanceof z.ZodObject)) {
      continue;
    }
    const field: unknown = object.shape[discriminator];
    if (field instanceof z.ZodType && field.safeParse(tag).success) {
      return resolve(object, value);
    }
  }

  return node;
}

// A plain union has no tag to pick an option with. A key is certain only when every option is an
// object (a record could hold any key the client types) and exactly one of them declares it.
function unionField(node: unknown, key: string): unknown {
  if (!(node instanceof z.ZodUnion) || node instanceof z.ZodDiscriminatedUnion) {
    return undefined;
  }

  const schemas: unknown[] = [];

  for (const option of node.options) {
    const object = unwrap(option);
    if (!(object instanceof z.ZodObject)) {
      return undefined;
    }

    if (Object.hasOwn(object.shape, key)) {
      schemas.push(object.shape[key]);
    }
  }

  return schemas.length === 1 ? schemas[0] : undefined;
}

// Echoes only keys the schema is certain to declare at that spot. Any other string segment, such
// as a record key or a key only another union option declares, was typed by the client, so it
// and everything after it is masked (TASK-005 decision: messages never include submitted values).
// `input` is the raw value being validated. It only chooses a union option and is never echoed.
function fieldPath(
  location: Location,
  schema: z.ZodType,
  path: readonly PropertyKey[],
  input: unknown,
) {
  const segments: string[] = [];
  let current: unknown = schema;
  let value: unknown = input;
  for (const segment of path) {
    const node = resolve(current, value);
    const field = typeof segment === "string" ? unionField(node, segment) : undefined;
    if (typeof segment === "number") {
      segments.push(String(segment));
      current = elementSchema(node, segment);
    } else if (
      typeof segment === "string" &&
      node instanceof z.ZodObject &&
      Object.hasOwn(node.shape, segment)
    ) {
      segments.push(segment);
      current = node.shape[segment];
    } else if (node instanceof z.ZodDiscriminatedUnion && segment === node.def.discriminator) {
      segments.push(segment);
      current = undefined;
    } else if (typeof segment === "string" && field !== undefined) {
      segments.push(segment);
      current = field;
    } else {
      segments.push("*");
      current = undefined;
    }
    value = childValue(value, segment);
  }
  return [location, ...segments].join(".");
}

// Zod's default messages name types and limits, not input, except unrecognized_keys, which
// lists the submitted keys. Schema authors must not interpolate input into custom messages.
function fieldMessage(issue: z.core.$ZodIssue) {
  return issue.code === "unrecognized_keys" ? "Contains an unexpected field." : issue.message;
}

function collectIssues(
  fields: ErrorFields,
  location: Location,
  schema: z.ZodType,
  error: z.ZodError,
  input: unknown,
) {
  for (const issue of error.issues) {
    const path = fieldPath(location, schema, issue.path, input);
    fields[path] ??= fieldMessage(issue);
  }
}

// Parses body, params and query with the route's shared schemas before the handler runs, so the
// handler only sees parsed, typed values and never reads req.body itself (BP-005, BP-001).
// Any failure is one 400 listing every bad field; submitted values are never echoed.
export function validated<B extends z.ZodType, P extends z.ZodType, Q extends z.ZodType>(
  schemas: RequestSchemas<B, P, Q>,
  handler: (input: ParsedRequest<B, P, Q>, req: Request, res: Response) => unknown,
) {
  return async (req: Request, res: Response) => {
    const body = schemas.body.safeParse(req.body);
    const params = schemas.params.safeParse(req.params);
    const query = schemas.query.safeParse(req.query);

    if (!body.success || !params.success || !query.success) {
      const fields: ErrorFields = {};
      if (!body.success) collectIssues(fields, "body", schemas.body, body.error, req.body);
      if (!params.success)
        collectIssues(fields, "params", schemas.params, params.error, req.params);
      if (!query.success) collectIssues(fields, "query", schemas.query, query.error, req.query);
      throw new AppError(400, "VALIDATION_ERROR", "Some fields aren't valid.", fields);
    }

    await handler({ body: body.data, params: params.data, query: query.data }, req, res);
  };
}
