/**
 * Global Error Handling Middleware
 * Catches unhandled errors across routes and controllers,
 * sanitizes production errors, and maps Mongoose/body-parser errors to appropriate HTTP codes.
 */
export const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || 'Internal Server Error';

  // Handle malformed JSON payloads cleanly
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && statusCode === 400)) {
    statusCode = 400;
    message = 'Malformed JSON request payload.';
  } else if (err.type === 'entity.too.large') {
    statusCode = 413;
    message = 'Request payload exceeds maximum allowed size.';
  }

  // Map Mongoose Validation Errors to 400 Bad Request
  if (err.name === 'ValidationError') {
    statusCode = 400;
    message =
      Object.values(err.errors || {})
        .map((e) => e.message)
        .join(', ') || 'Validation Error';
  }

  // Map Duplicate Key Errors to 409 Conflict
  if (err.code === 11000) {
    statusCode = 409;
    const duplicateFields = Object.keys(err.keyValue || {}).join(', ');
    message = `A record with this ${duplicateFields || 'value'} already exists.`;
  }

  // Map Invalid ObjectId Cast Errors to 400 Bad Request
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid format for field ${err.path || 'identifier'}.`;
  }

  console.error(`[Error] ${req.method} ${req.originalUrl} (${statusCode}):`, err?.message || message);

  const isDev = process.env.NODE_ENV === 'development';
  const safeResponseMessage =
    !isDev && Number(statusCode) >= 500 ? 'Internal Server Error' : message;

  res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.status(statusCode).json({
    success: false,
    message: safeResponseMessage,
    ...(isDev && { stack: err.stack }),
  });
};

export default errorHandler;
