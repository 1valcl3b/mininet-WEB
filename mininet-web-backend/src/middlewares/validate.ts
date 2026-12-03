import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";

import HttpError from "../errors/HttpError.js";

export function validate(schema: ZodType, source: "body" | "params" | "query" = "body") {
  return (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req[source]);

    if (!parsed.success) {
      next(new HttpError(
        "Validation error",
        400,
        parsed.error.issues.map((issue) => ({
          path: [source, ...issue.path].map((part) =>
            typeof part === "string" || typeof part === "number" ? part : String(part),
          ),
          message: issue.message,
        })),
      ));
      return;
    }

    req.validatedValues ??= {};
    req.validatedValues[source] = parsed.data;
    if (source === "body") req.body = parsed.data;
    next();
  };
}

export function validatedBody<T>(req: Request, source: "body" | "params" | "query" = "body"): T {
  return (req.validatedValues?.[source] ?? req[source]) as T;
}