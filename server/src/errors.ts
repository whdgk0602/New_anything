import type { ErrorRequestHandler } from 'express';
import { COPY } from '@idea/shared';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export class LlmUnavailableError extends Error {}
/** 무료 AI의 하루 횟수를 다 썼다. 잠시 뒤에 다시 해도 안 되므로 따로 알린다. */
export class LlmDailyLimitError extends LlmUnavailableError {}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    res.locals.errorCode = err.code;
    res.status(err.status).json({ code: err.code, message: err.message });
    return;
  }
  if (err instanceof LlmUnavailableError) {
    const daily = err instanceof LlmDailyLimitError;
    const code = daily ? 'AI_DAILY_LIMIT' : 'AI_UNAVAILABLE';
    res.locals.errorCode = code;
    res.status(503).json({ code, message: daily ? COPY.aiDailyLimit : COPY.aiUnavailable });
    return;
  }
  console.error(err);
  res.locals.errorCode = 'INTERNAL';
  res.status(500).json({ code: 'INTERNAL', message: '알 수 없는 오류가 발생했어요.' });
};
