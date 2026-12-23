const { build } = require('esbuild')
const fs = require('node:fs')

function notices(bundles) {
  const packages = new Set()
  for (const { metafile } of bundles) {
    for (const file of Object.keys(metafile.inputs)) {
      const root = file.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)
      if (root) packages.add(root[0])
    }
  }
  const text = [...packages].sort().map(root => {
    const { name, version } = JSON.parse(fs.readFileSync(root + '/package.json', 'utf8'))
    const file = fs.readdirSync(root).find(f => /^licen[cs]e/i.test(f))
    const license = file ? fs.readFileSync(root + '/' + file, 'utf8')
      : fs.readFileSync(root + '/README.md', 'utf8').split(/^## license$/im)[1]
    return name + ' ' + version + '\n\n' + license.trim()
  })
  fs.writeFileSync('dist/ThirdPartyNotices.txt', text.join('\n\n--------------------------------\n\n'))
}

const options = { bundle: true, legalComments: 'eof', minify: true, metafile: true }
Promise.all([
  build({ ...options, entryPoints: ['src/extension.js'], outfile: 'dist/extension.js',
    platform: 'node', target: 'node22', external: ['vscode', 'pg-native'] }),
  build({ ...options, entryPoints: ['src/editor.js'], outfile: 'dist/editor.js',
    platform: 'browser', target: 'chrome130' })
]).then(notices).catch(error => { console.error(error); process.exitCode = 1 })
