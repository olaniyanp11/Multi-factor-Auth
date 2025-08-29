const jwt = require('jsonwebtoken');

function authenticateToken(req, res, next) {
  const token = req.cookies.token;

  if (!token) {
    req.flash('error', 'Please log in to access this page.');
    return res.redirect('/login');
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_jwt_secret');
    req.user = decoded; // Attach user data to request
    return next();
  } catch (err) {
    // Invalid/expired token
    res.clearCookie('token'); // important!
    req.flash('error', 'Session expired. Please log in again.');
    return res.redirect('/login');
  }
}

module.exports = authenticateToken;
