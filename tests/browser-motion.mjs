import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import ts from 'typescript'
import { preview } from 'vite'

// Generate ordinary saved positions through the simulation. The production page
// restores each one paused, so screen comparisons don't depend on frame rate.
const source = await readFile(new URL('../src/game.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
})
const { Game, defaults } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'))
const fresh = () => new Game({...defaults, sound:false}, 1234)
const scenes = new Map()
function sample(name, game, elapsed, interval) {
  game.advance(elapsed)
  const first = JSON.stringify(game)
  game.advance(interval)
  scenes.set(name, [first, JSON.stringify(game)])
}

let game = fresh()
game.y = 6; game.press('rotate')
sample('rotation', game, 25, 30)
game = fresh(); game.press('left')
sample('horizontal movement', game, 22, 32)
sample('gravity', fresh(), 620, 85)
game = fresh(); game.press('drop')
sample('fast drop', game, 1.25, 0.5)
game = fresh(); game.walkers = [{x:8, y:184, frame:2}]
sample('walking', game, 78, 57)
game = fresh(); game.walkers = [{x:8, y:120, frame:0}]
game.board[16][0] = 1; game.board[23][1] = 1
sample('ledge fall', game, 55.25, 1)
game = fresh(); game.setSound(true)
game.board[23].fill(2); game.board[22].fill(1); game.board[21][2] = 7
game.walkers = [{x:0, y:168, frame:2}]
game.clearLines()
sample('two-row collapse', game, 25, 57)

async function capture(page, url) {
  await page.goto(url)
  const results = new Map()
  for (const [name, positions] of scenes) {
    const frames = []
    for (const position of positions) {
      await page.evaluate(s => localStorage.setItem('lemris.v1.position', s), position)
      await page.reload()
      await page.waitForFunction(() => document.querySelector('#board')?.getAttribute('aria-label')?.startsWith('Skóre '))
      frames.push(await page.evaluate(async () => {
        const ctx = document.querySelector('#board').getContext('2d')
        const pixels = ctx.getImageData(115*4, 0, 90*4, 192*4).data
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))).join(',')
      }))
    }
    results.set(name, frames)
  }
  return results
}

let server, browser
try {
  let url = process.argv[2]
  if (!url) {
    server = await preview({preview:{host:'127.0.0.1', port:0}})
    url = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
  }
  browser = await chromium.launch({channel:'chrome'})
  const page = await browser.newPage({reducedMotion:'reduce'})
  const smooth = await capture(page, new URL('?animace=1', url).href)
  const stepped = await capture(page, new URL('?animace=0', url).href)
  const normal = await capture(page, url)
  for (const [name, frames] of smooth) {
    assert.notEqual(frames[0], frames[1], name + ': expected two distinct animation frames')
    assert.notDeepEqual(frames, stepped.get(name), name + ': expected a visible interpolation')
    assert.deepEqual(normal.get(name), frames, name + ': interpolation missing at the default URL')
    console.log('OK', name)
  }
} finally {
  await browser?.close()
  if (server) await server.close()
}
