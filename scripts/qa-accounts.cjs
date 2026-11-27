const { readFileSync } = require('node:fs');

module.exports = function readQaAccounts(file = process.env.QA_ACCOUNTS_FILE) {
  if (!file) throw new Error('Set QA_ACCOUNTS_FILE to the generated synthetic account file.');
  const accounts = {};
  const text = readFileSync(file, 'utf8');
  for (const [, role, email, password] of text.matchAll(/^(LGU|PRESIDENT|DRIVER|COMMUTER)\r?\nEmail: ([^\r\n]+)\r?\nPassword: ([^\r\n]+)/gm)) {
    if (!email.endsWith('@example.invalid')) throw new Error('The QA accounts must be synthetic.');
    accounts[role.toLowerCase()] = { email, password };
  }
  if (Object.keys(accounts).length !== 4) throw new Error('The synthetic account file must contain all four roles.');
  return accounts;
};
