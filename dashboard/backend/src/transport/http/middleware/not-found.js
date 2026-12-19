// Unknown /api/* routes answer JSON instead of the Express HTML page.
export function apiNotFound(req, res) {
  res.locals.errorCode = 'NOT_FOUND';
  res.status(404).json({ error: 'NOT_FOUND', message: `No route ${req.method} ${req.originalUrl.split('?')[0]}` });
}
