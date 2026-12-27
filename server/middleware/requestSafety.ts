import type { ErrorRequestHandler, RequestHandler } from 'express';

/** Routes read fields from the body, so requests without one get an empty object. */
export const ensureBody: RequestHandler = (req, res, next) => {
  if (Array.isArray(req.body)) {
    res.status(400).json({ error: 'Invalid request' });
    return;
  }
  if (!req.body || typeof req.body !== 'object') req.body = {};
  next();
};

export const unknownApiRoute: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Not found' });
};

/** Keeps internal details out of responses. Express needs all four parameters to detect this handler. */
export const handleRequestError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const status = Number((err as { status?: unknown } | null)?.status);
  if (status === 413) {
    res.status(413).json({ error: 'Request is too large' });
  } else if (status >= 400 && status < 500) {
    res.status(status).json({ error: 'Invalid request' });
  } else {
    console.error('[yotsuba-server] request failed:', err);
    res.status(500).json({ error: 'Something went wrong' });
  }
};
