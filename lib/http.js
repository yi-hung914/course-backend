export function fail(res, status, message, extra = {}) {
  return res.status(status).json({ ok: false, message, ...extra });
}

export function handleRequestError(err, req, res, next) {
  if (res.headersSent) return next(err);
  console.error("[request]", err?.name, req.method);

  const status = err?.statusCode || err?.status || 500;

  return res.status(status).json({
    error: status === 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
  });
}
