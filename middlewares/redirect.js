// middlewares/redirectIfAuthenticated.js
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
dotenv.config();

function redirectIfAuthenticated(req, res, next) {
  const token = req.cookies.token;

  if (!token) {
    // No token → let user proceed to login page
    return next();
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // If no role in token, treat as invalid
    if (!decoded.role) {
      res.clearCookie('token');
      return next();
    }

    // Redirect based on role
    const dashboard = decoded.role === 'admin' ? '/admin/dashboard' : '/user';
    return res.redirect(dashboard);
  } catch (err) {
    // Invalid or expired token → clear cookie and continue
    res.clearCookie('token');
    return next();
  }
}

module.exports = redirectIfAuthenticated;
