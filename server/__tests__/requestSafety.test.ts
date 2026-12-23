import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { ensureBody, handleRequestError } from '../middleware/requestSafety.js';

function makeRes() {
  const res = {
    headersSent: false,
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: unknown };
}

describe('requestSafety middleware', () => {
  it('rejects JSON arrays in ensureBody with 400', () => {
    const req = { body: [1, 2, 3] } as Request;
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    ensureBody(req, res, next);
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid request' });
    expect(next).not.toHaveBeenCalled();
  });

  it('defaults missing or primitive bodies to an empty object', () => {
    const req = { body: undefined } as Request;
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    ensureBody(req, res, next);
    expect(req.body).toEqual({});
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('handles null errors safely in handleRequestError', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const req = {} as Request;
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;

    handleRequestError(null, req, res, next);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Something went wrong' });
    vi.restoreAllMocks();
  });
});
