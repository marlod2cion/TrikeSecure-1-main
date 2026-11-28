import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientRoot = path.join(root, 'client');
const serverRoot = path.join(root, 'server');
const outputRoot = path.join(root, 'dist-hostinger');
const archive = path.join(outputRoot, 'trikesecure-hostinger.zip');
const viteCli = path.join(clientRoot, 'node_modules', 'vite', 'bin', 'vite.js');

if (!fs.existsSync(viteCli)) {
  throw new Error('Client dependencies are missing. Run npm install --prefix client first.');
}

console.log('Building the React client for /api...');
// Leave room for Vite's native transformers on memory constrained machines.
const build = spawnSync(process.execPath, ['--max-old-space-size=1024', viteCli, 'build', clientRoot], {
  cwd: clientRoot,
  env: { ...process.env, VITE_API_URL: '/api' },
  stdio: 'inherit',
});
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status || 1);

const builtClient = path.join(clientRoot, 'dist');
if (!fs.existsSync(path.join(builtClient, 'index.html'))) {
  throw new Error('The frontend build did not create client/dist/index.html.');
}

fs.mkdirSync(outputRoot, { recursive: true });
const staging = fs.mkdtempSync(path.join(outputRoot, '.stage-'));
const temporaryArchive = path.join(outputRoot, 'trikesecure-hostinger.tmp.zip');

try {
  // Only these server files belong in a deployable ZIP. Local credentials,
  // database dumps, node_modules, and user uploads stay on the local machine.
  for (const name of ['package.json', 'package-lock.json', 'config.js', 'db.js']) {
    fs.copyFileSync(path.join(serverRoot, name), path.join(staging, name));
  }
  // Managed launchers can load the entry file with require() instead of running it directly.
  fs.copyFileSync(path.join(serverRoot, 'index.js'), path.join(staging, 'server.js'));
  fs.writeFileSync(path.join(staging, 'app.js'), "require('./server').launch();\n");
  fs.writeFileSync(path.join(staging, 'index.js'), "require('./app');\n");
  for (const name of ['auth', 'data', 'migrations', 'routes', 'services']) {
    fs.cpSync(path.join(serverRoot, name), path.join(staging, name), { recursive: true });
  }
  fs.cpSync(builtClient, path.join(staging, 'public'), { recursive: true });

  const entries = fs.readdirSync(staging);
  fs.rmSync(temporaryArchive, { force: true });
  const zip = spawnSync('tar', ['-a', '-c', '-f', temporaryArchive, '-C', staging, ...entries], {
    stdio: 'inherit',
  });
  if (zip.error) throw new Error(`Could not create ZIP: ${zip.error.message}`);
  if (zip.status !== 0) throw new Error('Could not create the Hostinger ZIP.');

  fs.rmSync(archive, { force: true });
  fs.renameSync(temporaryArchive, archive);
  console.log(`Ready to upload: ${archive}`);
} finally {
  // The temporary directory is created directly inside the known output folder.
  if (path.dirname(staging) === outputRoot && path.basename(staging).startsWith('.stage-')) {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  fs.rmSync(temporaryArchive, { force: true });
}
