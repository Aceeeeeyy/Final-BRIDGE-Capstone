/**
 * Global Express error handler.
 *
 * - Client mistakes (bad JSON, oversized body, bad/oversized upload) come back
 *   as the right 4xx with a friendly message, instead of a misleading 500.
 * - Genuine server faults are logged in full on the server but the client only
 *   ever sees a generic message, so database / library internals never leak.
 */
export function errorHandler(err, _req, res, _next) {
  if (err?.name === 'MulterError') {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({
      error: tooLarge ? 'That file is too large. The maximum size is 5 MB.' : `Upload error: ${err.message}`,
    });
  }

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request body is not valid JSON.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The request body is too large.' });
  }

  // Errors we raised ourselves on purpose for the client (see upload.js).
  if (err?.expose === true && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }

  console.error('[Server Error]', err);
  return res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}
