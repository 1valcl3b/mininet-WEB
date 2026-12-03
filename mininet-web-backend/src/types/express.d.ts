declare global {
  namespace Express {
    interface Request {
      userId?: string;
      validatedValues?: {
        body?: unknown;
        params?: unknown;
        query?: unknown;
      };
    }
  }
}

export {};