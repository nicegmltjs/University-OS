const { spawn } = require('node:child_process');
const path = require('node:path');
const net = require('node:net');
async function run() {
  // Allocate a free port; never accidentally run tests against a user's existing server.
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const env = { ...process.env, PORT: String(port), UOS_TEST_URL: `http://127.0.0.1:${port}` };
  const server = spawn(process.execPath, ['scripts/serve.cjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('error', reject); server.once('exit', code => reject(Error('Server exited: ' + code))); });
    for (const file of ['browser-smoke.cjs', 'browser-account.cjs']) {
      await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.join('tests', file)], { env, stdio: 'inherit' });
        child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(Error(file + ' failed: ' + code)));
      });
    }
  } finally { server.kill(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
