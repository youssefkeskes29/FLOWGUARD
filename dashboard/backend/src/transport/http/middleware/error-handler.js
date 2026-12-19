// Last middleware: every error becomes { error: CODE, message?, ...details }.
//   AppError           → its status and code (caller fault: not logged here; the request log carries the code)
//   body-parser errors → 400 BAD_JSON / 413 PAYLOAD_TOO_LARGE (caller fault)
//   anything else      → 500 INTERNAL with a generic message; the stack goes to the log only
import { AppError, errorBody } from '../../../shared/errors.js';

export function errorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, _next) => {
    if (err instanceof AppError) {
      res.locals.errorCode = err.code;
      return res.status(err.status).json(errorBody(err));
    }
    if (err?.type === 'entity.parse.failed') {
      res.locals.errorCode = 'BAD_JSON';
      return res.status(400).json({ error: 'BAD_JSON', message: err.message });
    }
    if (err?.type === 'entity.too.large') {
      res.locals.errorCode = 'PAYLOAD_TOO_LARGE';
      return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE', message: err.message });
    }
    logger.error('request failed', { method: req.method, path: req.path, error: String(err?.stack || err) });
    const status = err?.status >= 400 && err?.status < 600 ? err.status : 500;
    res.status(status).json({ error: 'INTERNAL', message: err?.expose ? err.message : 'Internal error' });
  };
}
