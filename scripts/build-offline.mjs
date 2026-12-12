import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { build } from 'vite'

// Use the web entry point so changes to controls, artwork and audio reach both builds.
const { output } = await build({
  base: './',
  build: {
    write: false,
    modulePreload: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    rollupOptions: { output: { inlineDynamicImports: true } }
  }
})
const script = output.find(file => file.type === 'chunk')
const style = output.find(file => file.fileName.endsWith('.css'))
const page = output.find(file => file.fileName === 'index.html')
assert.ok(script && style && page && output.length === 3, 'Unexpected external asset in offline build')
assert.equal(script.imports.length + script.dynamicImports.length, 0)
assert.doesNotMatch(script.code, /<\/script/i)
assert.doesNotMatch(style.source, /<\/style/i)
const scripts = page.source.match(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/g) ?? []
const styles = page.source.match(/<link\b[^>]*\brel="stylesheet"[^>]*>/g) ?? []
assert.equal(scripts.length, 1)
assert.equal(styles.length, 1)
const html = page.source.replace(scripts[0], '')
  .replace(styles[0], () => '<style>' + style.source + '</style>')
  .replace('</body>', () => '<script type="module">' + script.code + '</script>\n</body>')

// Check the finished archive before replacing the downloadable copy.
const archive = `
import os, sys, tempfile, zipfile
from pathlib import Path
target = Path("Lemris-offline.zip")
html = sys.stdin.buffer.read()
with tempfile.NamedTemporaryFile(dir=target.parent, suffix=".zip", delete=False) as temp:
    candidate = Path(temp.name)
try:
    with zipfile.ZipFile(candidate, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as output:
        output.writestr("index.html", html)
    with zipfile.ZipFile(candidate) as output:
        assert output.namelist() == ["index.html"] and output.read("index.html") == html
    os.replace(candidate, target)
finally:
    candidate.unlink(missing_ok=True)
`
execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', archive], { input: Buffer.from(html) })
console.log('Lemris-offline.zip')
