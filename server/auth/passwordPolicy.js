function validatePassword(password) {
  return typeof password === 'string' && password.length >= 8
    && Buffer.byteLength(password, 'utf8') <= 72
    && /[A-Z]/.test(password) && /\d/.test(password) && /[^a-zA-Z0-9]/.test(password);
}

function validateEmail(email) {
  return typeof email === 'string' && email.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

module.exports = { validatePassword, validateEmail };
