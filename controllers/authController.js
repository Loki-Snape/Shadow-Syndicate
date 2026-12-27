const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { STARTING_CREDITS } = require('../config/game');
const hints = require('../config/hints');

const USERNAME_REGEX = /^[A-Za-z0-9_]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function renderAuth(res, view, error = null) {
  return res.render(view, {
    layout: 'auth-layout',
    hints,
    error,
  });
}

exports.getRegister = (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect('/dashboard');
  }
  renderAuth(res, 'register');
};

exports.postRegister = async (req, res) => {
  const { username, email, password } = req.body;

  if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
    return renderAuth(res, 'register', 'All fields must be valid text values.');
  }

  const trimmedUsername = username.trim();
  const trimmedEmail = email.trim();

  if (trimmedUsername.length < 3 || trimmedUsername.length > 20) {
    return renderAuth(res, 'register', 'Username must be between 3 and 20 characters.');
  }

  if (!USERNAME_REGEX.test(trimmedUsername)) {
    return renderAuth(res, 'register', 'Username may only contain letters, numbers, and underscores.');
  }

  if (trimmedEmail.length === 0 || trimmedEmail.length > 255) {
    return renderAuth(res, 'register', 'Email must be between 1 and 255 characters.');
  }

  if (!EMAIL_REGEX.test(trimmedEmail)) {
    return renderAuth(res, 'register', 'Please enter a valid email address.');
  }

  if (password.length < 8) {
    return renderAuth(res, 'register', 'Password must be at least 8 characters long.');
  }

  if (Buffer.byteLength(password, 'utf8') > 72) {
    return renderAuth(res, 'register', 'Password must be at most 72 bytes long.');
  }

  try {
    const existingUser = await db.query(
      'SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)',
      [trimmedUsername, trimmedEmail]
    );

    if (existingUser.rows.length > 0) {
      return renderAuth(res, 'register', 'Username or email already registered.');
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = await db.query(
      'INSERT INTO users (username, email, password_hash, credits) VALUES ($1, $2, $3, $4) RETURNING id, username',
      [trimmedUsername, trimmedEmail, hashedPassword, STARTING_CREDITS]
    );

    const user = newUser.rows[0];
    return req.session.regenerate((regenErr) => {
      if (regenErr) {
        console.error('Session regeneration error:', regenErr);
        return renderAuth(res, 'register', 'An error occurred during registration.');
      }

      req.session.userId = user.id;
      req.session.username = user.username;

      return res.redirect('/dashboard');
    });
  } catch (err) {
    if (err && err.code === '23505') {
      return renderAuth(res, 'register', 'Username or email already registered.');
    }
    console.error('Registration error:', err);
    renderAuth(res, 'register', 'An error occurred during registration.');
  }
};

exports.getLogin = (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect('/dashboard');
  }
  renderAuth(res, 'login');
};

exports.postLogin = async (req, res) => {
  const { email, password } = req.body;

  if (
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    email.trim().length === 0 ||
    password.length === 0
  ) {
    return renderAuth(res, 'login', 'All fields are required.');
  }

  const identifier = email.trim();

  try {
    const result = await db.query(
      'SELECT * FROM users WHERE email = $1 OR username = $1',
      [identifier]
    );

    if (result.rows.length === 0) {
      return renderAuth(res, 'login', 'Invalid credentials.');
    }

    const user = result.rows[0];
    const isMatch = await bcrypt.compare(password, user.password_hash);

    if (!isMatch) {
      return renderAuth(res, 'login', 'Invalid credentials.');
    }

    return req.session.regenerate((regenErr) => {
      if (regenErr) {
        console.error('Session regeneration error:', regenErr);
        return renderAuth(res, 'login', 'An error occurred during login.');
      }

      req.session.userId = user.id;
      req.session.username = user.username;

      return res.redirect('/dashboard');
    });
  } catch (err) {
    console.error('Login error:', err);
    renderAuth(res, 'login', 'An error occurred during login.');
  }
};

exports.logout = (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('Logout error:', err);
    }
    res.clearCookie('connect.sid');
    res.redirect('/login');
  });
};
