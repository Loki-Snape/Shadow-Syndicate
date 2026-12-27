const crypto = require('crypto');

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function csrfProtection(req, res, next) {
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
    return res.status(403).send('Your session expired. Reload the page and try again.');
  }

  const submittedBuf = Buffer.from(submittedToken, 'utf8');
  const sessionBuf = Buffer.from(sessionToken, 'utf8');

  if (
    submittedBuf.length !== sessionBuf.length ||
    !crypto.timingSafeEqual(submittedBuf, sessionBuf)
  ) {
    return res.status(403).send('Your session expired. Reload the page and try again.');
  }

  return next();
}

module.exports = csrfProtection;
