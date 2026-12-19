// Application errors with a stable code. The HTTP error handler turns them into
// { error: CODE, message?, ...details } with the given status. Caller faults use 4xx and are not logged
// as errors; anything that is not an AppError is a system fault (500, logged with its stack).

export class AppError extends Error {
  /**
   * @param {number} status HTTP status
   * @param {string} code stable, documented code clients may branch on
   * @param {string} [message] human text (omitted from the body when undefined)
   * @param {Record<string, unknown>} [details] extra top-level fields of the error body
   * @param {{ cause?: unknown }} [options]
   */
  constructor(status, code, message, details = {}, options = {}) {
    super(message ?? code, options);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.publicMessage = message;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new AppError(400, code, message, details);
export const notFound = (code, message, details) => new AppError(404, code, message, details);
export const conflict = (code, message, details) => new AppError(409, code, message, details);

/** JSON body for an AppError (shape shared by every route). */
export function errorBody(err) {
  return { error: err.code, ...(err.publicMessage !== undefined ? { message: err.publicMessage } : {}), ...err.details };
}

export const errorMessage = (err) => String(err?.message || err);
