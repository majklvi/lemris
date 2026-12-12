import { defaults, Game, type Control, type Settings } from './game'
import { levels, menu, menuCandle, play, prepare, textWidth, type Result } from './render'
import { AudioPlayer } from './audio'

const el=<T extends HTMLElement=HTMLElement>(id: string)=>document.getElementById(id) as T
const board=el<HTMLCanvasElement>('board'), ctx=board.getContext('2d')!
const nameField=el<HTMLInputElement>('name'), dialog=el<HTMLDialogElement>('dialog')
const audio=new AudioPlayer()
function read<T>(key: string,fallback: T): T {
  try { return JSON.parse(localStorage.getItem('lemris.v1.'+key) || 'null') ?? fallback }
  catch { return fallback }
}
function store(key: string,value: unknown) {
  try { localStorage.setItem('lemris.v1.'+key,JSON.stringify(value)) } catch { /* Optional storage. */ }
}
function valid(s: Settings) {
  return s && ['off','on','mix'].includes(s.mode) && typeof s.sound==='boolean' &&
    Number.isInteger(s.level) && s.level>=1 && s.level<=10 && Number.isInteger(s.rows) && s.rows>=0 && s.rows<=23
}
let settings=read('settings',defaults)
if (!valid(settings)) settings={...defaults}
function readResults(key: string) {
  const saved=read<Result[]>(key,[])
  return Array.isArray(saved) ? saved : []
}
const tables={results:readResults('results'),resultsMix:readResults('resultsMix')}
const tableKey=()=>settings.mode==='mix' ? 'resultsMix' : 'results'
let name=read('name','')
nameField.value=name
let seed=read('seed',crypto.getRandomValues(new Uint32Array(1))[0])
let game: Game|null=null, paused=false, loaded=false
let previousTime=performance.now()
const saved=read<Game|null>('position',null)
const phases=['start','arrival','incoming','play','contact','hit','clearing','lines','reward','bonus','level','ending']
if (saved && valid(saved.settings) && phases.includes(saved.phase) &&
  [saved.board,saved.marks].every(b=>Array.isArray(b) && b.length===24 && b.every(row=>Array.isArray(row)&&row.length===10)) &&
  Array.isArray(saved.walkers) && Array.isArray(saved.cells) && saved.pending && saved.repeatIn) {
  game=Object.assign(new Game(saved.settings,saved.seed),saved)
  settings={...game.settings}
  paused=true
}
const active=()=>game!==null && game.phase!=='over'
function paint() {
  if (!loaded) return
  if (game) {
    play(ctx,game)
    const description='Skóre '+game.score+', řady '+game.lines+', živí '+game.walkers.length+', zásahy '+game.deaths
    if (board.getAttribute('aria-label')!==description) board.setAttribute('aria-label',description)
  } else {
    board.setAttribute('aria-label','Hlavní nabídka Lemris')
    menu(ctx,settings,name,tables[tableKey()],document.activeElement===nameField)
  }
}
function update() {
  const running=active(), over=game?.phase==='over'
  el('menu-controls').hidden=!!game
  el('over-controls').hidden=!over
  el('return').hidden=!over
  el('touch').hidden=!running || paused
  el('quit').hidden=!running || game?.phase==='ending'
  el('pause').hidden=!running
  el('overlay').hidden=!paused
  el('mode').setAttribute('aria-label','Změnit KILLMODE, nyní '+settings.mode.toUpperCase())
  el('mix-rule').hidden=settings.mode!=='mix' || (!!game && !paused)
  el('sound').setAttribute('aria-pressed',String(settings.sound))
  el('status').textContent=game?(paused?'Pauza':over?'Konec partie':'Hra běží'):
    'KILLMODE '+settings.mode+', '+levels[settings.level-1]+', počet řad '+settings.rows
  paint()
}
function record() {
  if (game?.phase!=='over') return
  seed=game.seed
  const key=tableKey()
  tables[key]=[{name,score:game.score,mode:game.settings.mode,level:game.level,lines:game.lines,
    deaths:game.deaths,presses:game.presses},...tables[key]].sort((a,b)=>b.score-a.score).slice(0,8)
  store(key,tables[key]); store('seed',seed); store('position',null)
  update()
}
function advance(time: number) {
  const delta=time-previousTime
  if (delta<=0) return
  previousTime=time
  if (active() && !paused) { game!.advance(delta); if (!active()) record() }
}
function pause() {
  if (!active() || paused) return
  advance(performance.now())
  if (!active()) return
  paused=true; game!.releaseAll(); audio.sync(null); store('position',game); update()
}
function start() {
  audio.unlock()
  if (!game) { game=new Game(settings,seed); store('position',game) }
  paused=false; previousTime=performance.now(); update(); board.focus({preventScroll:true})
}
function back() { if (game?.phase==='over') { game=null; update(); el('primary').focus() } }
function end() {
  if (!active()) return
  paused=false; game!.end()
  if (!active()) record()
  previousTime=performance.now(); update()
}
el('primary').onclick=el('resume').onclick=start
el('pause').onclick=()=>paused?start():pause()
el('quit').onclick=end
el('back').onclick=el('return').onclick=back
el('mode').onclick=()=>{
  const next={off:'on',on:'mix',mix:'off'} as const
  settings.mode=next[settings.mode]; store('settings',settings); update()
}
function adjust(key: 'level'|'rows',delta: number) {
  const [min,max]=key==='level'?[1,10]:[0,23]
  settings[key]=Math.max(min,Math.min(max,settings[key]+delta))
  store('settings',settings); update()
}
document.querySelectorAll<HTMLButtonElement>('[data-setting]').forEach(btn=>{
  btn.onclick=()=>adjust(btn.dataset.setting as 'level'|'rows',Number(btn.dataset.delta))
})
nameField.oninput=()=>{
  let fitted=''
  for (const ch of nameField.value) {
    if (textWidth(ch) && textWidth(fitted+ch)<=148) fitted+=ch
  }
  name=nameField.value=fitted; store('name',name)
}
nameField.onfocus=nameField.onblur=()=>requestAnimationFrame(paint)
const fullscreen=el<HTMLButtonElement>('fullscreen')
fullscreen.hidden=!document.fullscreenEnabled
fullscreen.onclick=async event=>{
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
    if (event.detail>0 && active() && !paused) board.focus({preventScroll:true})
  } catch {
    el('status').textContent='Prohlížeč nepovolil změnu režimu celé obrazovky.'
  }
}
document.addEventListener('fullscreenchange',()=>{
  const expanded=!!document.fullscreenElement
  fullscreen.setAttribute('aria-pressed',String(expanded))
  fullscreen.title=expanded?'Zpět do okna':'Celá obrazovka'
})
el('sound').onclick=()=>{
  audio.unlock()
  settings.sound=!settings.sound
  if (active()) { game!.setSound(settings.sound); if (!active()) record() }
  audio.sync(!paused && settings.sound?game?.effect ?? null:null)
  store('settings',settings); update()
}
el('records').onclick=el('scores-area').onclick=()=>{
  pause()
  const list=el('results'); list.replaceChildren()
  const results=tables[tableKey()]
  el('dialog-title').textContent=settings.mode==='mix'?'Rekordy MIX':'Rekordy'
  if (!results.length) list.textContent='Zatím bez výsledků.'
  for (const r of results) {
    const row=document.createElement('li')
    row.textContent=[r.name,'KILLMODE '+r.mode.toUpperCase(),r.score.toLocaleString('cs-CZ')].filter(Boolean).join(' · ')
    list.append(row)
  }
  dialog.showModal()
}
const keys: Record<string,Control>={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'rotate',Enter:'rotate',ArrowDown:'drop',Space:'drop'}
document.addEventListener('keydown',e=>{
  if (dialog.open || e.altKey || e.ctrlKey || e.metaKey) return
  if (e.code==='Escape' && document.fullscreenElement) {
    e.preventDefault()
    if (!e.repeat) void document.exitFullscreen()
    return
  }
  if (e.target===fullscreen && (e.code==='Enter' || e.code==='Space')) return
  const editing=e.target===nameField
  if (editing && e.code!=='Enter') return
  if (e.code==='KeyM') { if (!e.repeat) el('sound').click(); return }
  if (!game) {
    if (e.code==='Tab' && !e.shiftKey && (e.target===document.body || e.target===board)) {
      e.preventDefault(); if (!e.repeat) el('mode').click(); return
    }
    if (e.code==='Enter' && (editing || !(e.target instanceof HTMLButtonElement))) { e.preventDefault(); start() }
    else if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)) {
      e.preventDefault()
      if (e.code==='ArrowLeft'||e.code==='ArrowRight') adjust('level',e.code==='ArrowLeft'?-1:1)
      else adjust('rows',e.code==='ArrowDown'?-1:1)
    }
    return
  }
  if (!active()) { if (['Escape','Enter'].includes(e.code)) { e.preventDefault(); back() } return }
  if (e.code==='Escape') { e.preventDefault(); if (!e.repeat) end(); return }
  if (e.code==='KeyP') { e.preventDefault(); if (!e.repeat) paused?start():pause(); return }
  if (paused || !keys[e.code] || (['Space','Enter'].includes(e.code) && e.target instanceof HTMLButtonElement)) return
  e.preventDefault(); if (!e.repeat) { advance(performance.now()); game.press(keys[e.code]) }
})
document.addEventListener('keyup',e=>{
  if (keys[e.code]) { advance(performance.now()); game?.release(keys[e.code]) }
})
document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach(btn=>{
  const key=btn.dataset.key as Control
  btn.onpointerdown=e=>{
    if (!active() || paused) return
    e.preventDefault(); btn.setPointerCapture(e.pointerId); advance(performance.now()); game!.press(key)
  }
  btn.onlostpointercapture=btn.onpointerup=btn.onpointercancel=()=>{
    advance(performance.now()); game?.release(key)
  }
})
window.addEventListener('blur',pause)
window.addEventListener('pagehide',pause)
document.addEventListener('visibilitychange',()=>{ if (document.hidden) pause() })
function frame(time: number) {
  advance(time)
  audio.sync(paused || !settings.sound?null:game?.effect ?? null)
  if (active() && !paused) paint()
  else if (!game && loaded) menuCandle(ctx,time)
  requestAnimationFrame(frame)
}
void prepare().then(()=>{ loaded=true; update(); requestAnimationFrame(frame) })

