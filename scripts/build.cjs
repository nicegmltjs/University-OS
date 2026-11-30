const fs = require('node:fs');
const esbuild = require('esbuild');
async function build() {
  fs.mkdirSync('dist', { recursive: true });
  await esbuild.build({ entryPoints: ['app.js'], bundle: true, format: 'esm', target: ['es2022'], outfile: 'dist/app.js' });
  for (const name of ['index.html', 'demo.html', 'config.js']) fs.copyFileSync(name, `dist/${name}`);
  // Local-only public configuration is opt-in and never written into tracked config.js.
  if (fs.existsSync('config.local.js')) fs.copyFileSync('config.local.js', 'dist/config.js');
  console.log('Local build ready in dist/. No deployment performed.');
}
build().catch(error => { console.error(error); process.exitCode = 1; });
