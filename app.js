const { start } = require('./server');

start().catch((error) => {
  console.error('Unable to start TrikeSecure:', error.message);
  process.exit(1);
});
