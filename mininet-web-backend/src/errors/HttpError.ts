export interface ValidationIssue {
  path: (string | number)[];
  message: string;
}

export default class HttpError extends Error {
  readonly code: number;
  readonly issues?: ValidationIssue[];

  constructor(message: string, code = 400, issues?: ValidationIssue[]) {
    super(message);
    this.name = "HttpError";
    this.code = code;
    this.issues = issues;
  }
}