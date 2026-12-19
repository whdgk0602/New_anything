import type { ErrorRequestHandler } from 'express';
import { COPY } from '@idea/shared';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export class LlmUnavailableError extends Error {}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ code: err.code, message: err.message });
    return;
  }
  if (err instanceof LlmUnavailableError) {
    res.status(503).json({ code: 'AI_UNAVAILABLE', message: COPY.aiUnavailable });
    return;
  }
  console.error(err);
  res.status(500).json({ code: 'INTERNAL', message: '알 수 없는 오류가 발생했어요.' });
};
