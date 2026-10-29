function protect(req, res, next) {
  return req.app.locals.auth.authenticate(req, res, next);
}

function authorize(...allowedRoles) {
  return function checkRole(req, res, next) {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: "You are not allowed to perform this action." });
    }
    return next();
  };
}

module.exports = { protect, authorize };
