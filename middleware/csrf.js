const crypto = require('crypto');

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function sendExpiredResponse(res) {
  return res.status(403).type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Session Expired</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#070B14;color:#E2E8F0;font-family:system-ui,-apple-system,sans-serif;">
  <p style="margin:0;font-size:16px;">Your session expired.</p>
  <a href="/" style="color:#00F0FF;text-decoration:none;font-size:14px;font-weight:600;border:1px solid #00F0FF;border-radius:6px;padding:8px 18px;">Continue</a>
</body>
</html>`);
}

function csrfProtection(req, res, next) {
  res.set('Cache-Control', 'no-store');

  if (!req.session.csrfToken || typeof req.session.csrfToken !== 'string') {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }

  res.locals.csrfToken = req.session.csrfToken;

  if (!UNSAFE_METHODS.has(req.method)) {
    return next();
  }

  const submittedToken = req.body && req.body._csrf;
  const sessionToken = req.session.csrfToken;

  if (typeof submittedToken !== 'string' || typeof sessionToken !== 'string') {
    return sendExpiredResponse(res);
  }

  const submittedBuf = Buffer.from(submittedToken, 'utf8');
  const sessionBuf = Buffer.from(sessionToken, 'utf8');

  if (
    submittedBuf.length !== sessionBuf.length ||
    !crypto.timingSafeEqual(submittedBuf, sessionBuf)
  ) {
    return sendExpiredResponse(res);
  }

  return next();
}

module.exports = csrfProtection;
