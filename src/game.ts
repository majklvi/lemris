export type Point = [number, number]
export type Control = 'left' | 'right' | 'rotate' | 'drop'
export type Mode = 'off' | 'on' | 'mix'
export interface Settings { mode: Mode; level: number; rows: number; sound: boolean }
export interface Walker { x: number; y: number; frame: number; hair?: 'green' | 'red' }
export const shapes: Point[][] = [
  [[0,2],[0,1],[0,0],[-1,0]], [[-1,1],[0,1],[0,0],[-1,0]],
  [[-1,0],[0,1],[0,0],[1,0]], [[-1,0],[0,1],[0,0],[1,1]],
  [[-2,0],[-1,0],[0,0],[1,0]], [[-1,1],[-1,0],[0,1],[1,1]],
  [[-1,1],[0,1],[0,0],[1,0]]
]
export const sampleLengths = [28178,35966,23148,469,18750,13033,13149,11595]
export const sampleRate = 1193181 / 54
export const biosTick = 65536 / 1193181 * 1000
export const flameTips: Point[] = [[6.8,.4],[2.5,1.1],[5.3,1.7],[8,.65],[6,1.4]]
export const defaults: Settings = {mode:'off', level:1, rows:0, sound:true}
type Phase = 'start' | 'arrival' | 'incoming' | 'play' | 'contact' | 'hit' | 'clearing' | 'lines' | 'reward' | 'bonus' | 'level' | 'ending' | 'over'
type Effect = { sample: number; elapsed: number; pulses: number }
type ReturnTo = 'walk' | 'firstWalk' | 'rows' | 'reward' | 'spawn'
type Fall = { index: number; credit: number; after: ReturnTo }
type CellMotion = {from: number; elapsed: number; duration: number}
type ClearedBand = {row: number; started: number; tiles: number[]; marks: number[]}
type WalkerShift = {index: number; row: number; started: number; duration: number; distance: number}
const clearDuration = 150
function remainingShift(time: number, started: number, duration: number) {
  const t = Math.min(1, (time-started)/duration)
  return (1-t)*(1-t)*(1+2*t)
}
// 55 pixel intervals in 69.3 ms at the documented 3000-cycle setting.
const pixelTime = 1.26
// finedown/finespace: 20 row intervals in 36 RTC counts at 1024 Hz.
const fastDropInterval = 1.75
const turnDuration = 176
const slideDuration = 96
const keyRepeatInterval = 33
const controls: Control[] = ['left','right','rotate','drop']
const emptyRow = () => Array<number>(10).fill(0)

function displayCell(target: number, motion: CellMotion | null, fraction = 0) {
  if (!motion) return target
  const progress = Math.min(1, (motion.elapsed + fraction) / motion.duration)
  return motion.from + (target - motion.from) * progress
}

export function nextSeed(seed: number) { return (Math.imul(seed, 0x08088405) + 1) >>> 0 }
export function hitValue(count: number) {
  return count >= 10 ? 100000 * (count - 4) : count ? (1000 << count) & 65535 : 0
}
export function populationBonus(level: number, remaining: number, mode: Mode) {
  if (mode === 'mix') return 0
  if (mode === 'on') return -1500 * level * remaining
  const regular = ((10000 + 1000 * level) << (remaining - 1)) & 65535
  return regular + (remaining === 4 ? 100000 * level : 0)
}

export class Game {
  settings: Settings
  seed: number
  board = Array.from({length:24}, emptyRow)
  marks = Array.from({length:24}, emptyRow)
  walkers: Walker[] = []
  // Parallel to walkers so the DOS population records stay in whole pixels.
  walkerStrides: ({from: number; started: number; duration: number} | null)[] = []
  animationTime = 0
  clearedBands: ClearedBand[] = [] // Bottom to top, including ties at the same board row.
  walkerShifts: WalkerShift[] = []
  phase: Phase = 'start'
  effect: Effect | null = null
  level: number
  score: number
  lines = 0
  deaths = 0
  presses = 0
  counts = Array<number>(7).fill(0)
  current = 0
  next = 0
  x = 5
  y = 0
  cells: Point[] = []
  slide: CellMotion | null = null
  descent: CellMotion | null = null
  get displayX() { return displayCell(this.x,this.slide) }
  get displayY() { return displayCell(this.y,this.descent,this.remainder) }
  // Presentation only. Collision tests always use the accepted cells.
  turn: {distance: number; elapsed: number; duration?: number} | null = null
  get remainingTurn() {
    if (!this.turn) return 0
    // Positions saved before per-turn durations used a 66 ms ease-out.
    if (this.turn.duration === undefined) return this.turn.distance * (1 - this.turn.elapsed / 66) ** 2
    const progress = this.turn.elapsed / this.turn.duration
    return this.turn.distance * (1-progress) * (1-progress*progress)
  }
  face = 0
  flameMotion: {from: Point; started: number} | null = null
  tick = 0
  tickTime = 0
  gravity = 0
  fastTime = 0
  remainder = 0
  pending = {left:false, right:false, rotate:false, drop:false}
  repeatIn = {left:-1, right:-1, rotate:-1, drop:-1}
  remainingRows = 0
  arrivals = 0
  arrivalTime = 0
  hits = 0
  redHits = 0
  piecesUntilArrival = 0
  victim = -1
  splash = 0
  fall: Fall | null = null
  scan: {row: number; nextWalker: number; cleared: number} | null = null
  gravityDue = false

  constructor(settings: Settings, seed: number) {
    this.settings = {...settings}
    this.seed = seed >>> 0
    this.level = settings.level
    this.score = 5000 * (settings.level - 1 + settings.rows)
    for (let r = 24 - settings.rows; r < 24; r++) {
      for (let n = 0; n < 7; n++) this.board[r][this.random(10)] = 8
    }
    this.next = this.random(7)
    this.beginEffect('start', 1)
  }
  random(limit: number) {
    this.seed = nextSeed(this.seed)
    return Math.floor(this.seed * limit / 0x100000000)
  }
  addScore(points: number) { this.score = (this.score + points) | 0 }
  flameTip(fraction = this.remainder): Point {
    const target = flameTips[this.face]
    if (!this.flameMotion) return target
    const {from, started} = this.flameMotion
    const remaining = remainingShift(this.animationTime+fraction, started, 2*biosTick)
    return [target[0]+(from[0]-target[0])*remaining, target[1]+(from[1]-target[1])*remaining]
  }
  changeFace() {
    // Sample at the simulation boundary, even when advancing several ticks at once.
    this.flameMotion = {from:this.flameTip(0), started:this.animationTime}
    this.face = (this.face + 1 + this.random(4)) % 5
  }
  solid(x: number, y: number) {
    if (x < 0 || x >= 90 || y >= 192) return true
    return y >= 0 && this.board[Math.floor(y / 8)][Math.floor(x / 9)] !== 0
  }
  supported(w: Walker) {
    return this.solid(w.x,w.y+8) || this.solid(w.x+4,w.y+8)
  }
  walkerX(index: number, fraction = this.remainder) {
    const x = this.walkers[index].x, stride = this.walkerStrides[index]
    if (!stride) return x
    const progress = Math.min(1,(this.animationTime + fraction - stride.started) / stride.duration)
    return stride.from + (x - stride.from) * progress
  }
  walkerY(index: number) {
    const y = this.walkers[index].y
    if (this.fall?.index !== index) return y
    // Each pixel takes one or two simulation milliseconds. Carry the unused
    // credit into the next pixel and reach each foot position on its exact step.
    const elapsed = Math.floor(this.fall.credit)
    const duration = Math.ceil(pixelTime - (this.fall.credit - elapsed))
    return y + (elapsed + this.remainder) / duration
  }
  walkerClearOffset(index: number) {
    let offset = 0
    for (const shift of this.walkerShifts) {
      if (shift.index === index) offset += shift.distance *
        remainingShift(this.animationTime+this.remainder,shift.started,shift.duration)
    }
    return offset
  }
  *boardLayers(animate: boolean) {
    let bottom = 192, next = 0
    for (let row=23; row>=0; row--) {
      while (animate && this.clearedBands[next]?.row===row) {
        const band = this.clearedBands[next++]
        const height = 8*remainingShift(this.animationTime+this.remainder,band.started,clearDuration)
        bottom -= height
        yield {tiles:band.tiles, marks:band.marks, y:bottom, height, clearing:true}
      }
      bottom -= 8
      yield {tiles:this.board[row], marks:this.marks[row], y:bottom, height:8, clearing:false}
    }
  }
  startFall(index: number, after: ReturnTo) {
    if (this.supported(this.walkers[index])) return false
    if (this.walkerStrides[index]) this.walkerStrides[index] = null
    // If the walker will land below a closing band, its remaining visual
    // displacement must reach zero by the physical landing on that floor.
    const w = this.walkers[index]
    const shifts = this.walkerShifts.filter(shift=>shift.index===index)
    if (shifts.length) {
      const foot = {...w}
      while (!this.supported(foot)) foot.y++
      const flight = Math.ceil((foot.y-w.y)*pixelTime)
      for (const shift of shifts) {
        if (foot.y+8 <= shift.row*8 || this.animationTime+flight >= shift.started+shift.duration) continue
        shift.distance *= remainingShift(this.animationTime,shift.started,shift.duration)
        shift.started = this.animationTime
        shift.duration = flight
      }
    }
    this.fall = {index, credit:0, after}
    return true
  }
  fallStep(f: Fall) {
    f.credit++
    if (f.credit < pixelTime) return
    f.credit -= pixelTime
    const w = this.walkers[f.index]
    w.y++
    if (!this.supported(w)) return
    this.fall = null
    switch (f.after) {
      case 'walk': case 'firstWalk': this.walk(f.index+1,f.after); break
      case 'rows': this.scanRows(); break
      case 'reward': this.rewardRows(); break
      case 'spawn': this.spawn(); break
    }
  }
  birth() {
    let x: number
    if (this.settings.mode==='mix') {
      const entrances: number[] = []
      for (let left=0; left<=85; left++) {
        if (!this.solid(left,0) && !this.solid(left+4,0)) entrances.push(left)
      }
      if (!entrances.length) return null
      x = entrances[this.random(entrances.length)]
    } else x = this.random(86)
    const w: Walker = {x, y:0, frame:this.random(8) + 8 * this.random(2)}
    if (this.settings.mode==='mix') w.hair = this.random(2) ? 'red' : 'green'
    this.walkers.unshift(w)
    for (const shift of this.walkerShifts) shift.index++
    this.walkerStrides.unshift(null)
    return w
  }
  walk(start = 0, after: 'walk' | 'firstWalk' = 'walk') {
    // Older saved populations have no presentation history.
    while (this.walkerStrides.length < this.walkers.length) this.walkerStrides.push(null)
    const duration = this.effect ? 2450 * 1000 / sampleRate : 2 * biosTick
    for (let i=start;i<this.walkers.length;i++) {
      const w = this.walkers[i]
      const left = w.frame >= 8
      w.frame = (left ? 8 : 0) + ((w.frame + 1) % 8)
      if (this.solid(w.x + (left ? -1 : 5), w.y)) {
        this.walkerStrides[i] = null
        w.frame ^= 8
      }
      else {
        const from = this.walkerX(i,0)
        w.x += left ? -1 : 1
        if (this.startFall(i,after)) return
        this.walkerStrides[i] = {from, started:this.animationTime, duration}
      }
    }
    this.changeFace()
    if (after==='firstWalk') this.firstGravity()
  }
  firstGravity() {
    if (++this.gravity >= 11 - this.level) { this.gravity = 0; this.descend() }
  }
  fits(x: number, y: number, cells: Point[]) {
    return cells.every(([dx,dy]) => {
      const c = x + dx, r = y + dy
      return c >= 0 && c < 10 && r < 24 && (r < 0 || this.board[r][c] === 0)
    })
  }
  spawn() {
    this.current = this.next
    this.next = this.random(7)
    this.cells = shapes[this.current].map(([x,y]) => [x,y])
    this.turn = null
    this.slide = null
    this.descent = null
    this.x = 5; this.y = 0; this.gravity = 0; this.fastTime = 0
    this.pending.drop = false
    this.phase = 'play'
    if (!this.fits(this.x, this.y, this.cells)) this.end()
    return this.phase === 'play'
  }
  nextPiece() {
    if (this.settings.mode==='mix' && --this.piecesUntilArrival<=0) {
      this.piecesUntilArrival = 2+this.random(3)
      if (this.walkers.length<20 && this.birth() && this.startFall(0,'spawn')) {
        this.phase = 'incoming'
        return
      }
    }
    this.spawn()
  }
  get protectedPopulation() {
    return this.settings.mode==='mix' ? this.walkers.filter(w=>w.hair!=='red').length : this.walkers.length
  }
  end() {
    if (this.phase === 'ending' || this.phase === 'over') return
    this.releaseAll()
    this.walkerStrides = []
    this.clearedBands = []
    this.walkerShifts = []
    this.fall=null; this.scan=null; this.gravityDue=false
    this.beginEffect('ending', 2)
  }
  press(key: Control) {
    if (this.phase !== 'play' || this.repeatIn[key] >= 0) return
    this.repeatIn[key] = 499
    this.request(key)
  }
  request(key: Control) {
    this.presses++
    // The IRQ releases the wait immediately. Repeats during the same drop
    // must not restart its cadence.
    if (key === 'drop' && !this.pending.drop) this.fastTime = fastDropInterval - 1
    if (key === 'left' && this.pending.right) this.pending.right = false
    else if (key === 'right' && this.pending.left) this.pending.left = false
    else this.pending[key] = true
    if (!this.fall) this.movement()
  }
  release(key: Control) { this.repeatIn[key] = -1; this.pending[key] = false }
  releaseAll() { for (const key of controls) this.release(key) }
  movement() {
    for (const [key, dx] of [['left',-1], ['right',1]] as const) {
      if (this.pending[key] && this.fits(this.x + dx, this.y, this.cells)) {
        const from = this.displayX
        const nextRepeat = this.repeatIn[key] > 0 ? this.repeatIn[key] : slideDuration
        const tapInterval = this.slide ? Math.max(keyRepeatInterval,this.slide.elapsed) : slideDuration
        const duration = Math.min(slideDuration,nextRepeat,tapInterval)
        this.x += dx
        this.slide = from === this.x ? null : {from, elapsed:0, duration}
        this.pending[key] = false
      }
    }
    if (this.pending.rotate) {
      const turned: Point[] = this.cells.map(([x,y]) => [y - 1,-x])
      if (this.fits(this.x, this.y, turned)) {
        // A single tap gets the full sweep. Catch up to closely spaced taps
        // or the next keyboard repeat without queueing visual turns.
        const nextRepeat = this.repeatIn.rotate > 0 ? this.repeatIn.rotate : turnDuration
        const tapInterval = this.turn ? Math.max(keyRepeatInterval,this.turn.elapsed) : turnDuration
        const duration = Math.max(keyRepeatInterval,Math.min(turnDuration,nextRepeat,tapInterval))
        this.turn = {distance:1 + this.remainingTurn, elapsed:0, duration}
        this.cells = turned
        this.pending.rotate = false
      }
    }
  }
  descend() {
    if (this.pending.drop) this.addScore(this.level * (this.protectedPopulation + 1))
    if (this.fits(this.x, this.y + 1, this.cells)) {
      // Start at the current simulation boundary, even when advance() is
      // consuming several milliseconds from a single browser frame.
      const from = displayCell(this.y,this.descent)
      const duration = this.pending.drop ? fastDropInterval - this.fastTime : (11-this.level)*biosTick - this.tickTime
      this.y++
      this.descent = {from, elapsed:0, duration:Math.max(1,Math.ceil(duration))}
    } else {
      this.descent = null
      this.beginEffect('contact', 3)
    }
  }
  lock() {
    for (const [dx,dy] of this.cells) {
      if (this.y + dy >= 0) this.board[this.y + dy][this.x + dx] = this.current + 1
    }
    this.counts[this.current]++
    this.hits = 0
    this.redHits = 0
    this.checkHits()
  }
  checkHits() {
    this.victim = this.walkers.findIndex(w => this.solid(w.x,w.y) || this.solid(w.x+4,w.y+7)
      || this.solid(w.x,w.y+7) || this.solid(w.x+4,w.y))
    if (this.victim >= 0) {
      if (this.hits === 0) {
        this.splash = this.random(3)
        this.beginEffect('hit', 5 + this.random(3))
      } else this.removeVictim()
      return
    }
    this.deaths += this.hits
    const hitPoints = this.settings.mode==='mix' ? 2000*(this.redHits-(this.hits-this.redHits))
      : hitValue(this.hits) * (this.settings.mode === 'on' ? 1 : -1)
    this.addScore(hitPoints)
    this.addScore(this.y * this.level * (this.protectedPopulation + 1))
    this.clearLines()
  }
  removeVictim() {
    const [w] = this.walkers.splice(this.victim, 1)
    if (w.hair==='red') this.redHits++
    this.walkerStrides.splice(this.victim, 1)
    this.walkerShifts = this.walkerShifts.filter(shift=>shift.index!==this.victim)
    for (const shift of this.walkerShifts) if (shift.index>this.victim) shift.index--
    if (w.y < 184) {
      for (const offset of [0,6]) {
        const mark = 1 + this.random(2)
        const row = Math.floor((w.y + 8) / 8)
        const probe = Math.floor((w.x + offset) / 9)
        // The DOS probe indexes a linear board; its +6 can cross the right edge.
        if (this.board[row+Math.floor(probe/10)]?.[probe%10]) {
          const column=Math.floor((w.x+Math.min(offset,4))/9)
          const old=this.marks[row][column]
          this.marks[row][column]=old && old!==mark ? mark+2 : mark
        }
      }
    }
    this.hits++
    this.checkHits()
  }
  clearLines() {
    this.phase='clearing'
    this.scan={row:23,nextWalker:-1,cleared:0}
    this.scanRows()
  }
  scanRows() {
    const s=this.scan!
    while (s.row>=0) {
      if (s.nextWalker<0) {
        if (!this.board[s.row].every(Boolean)) { s.row--; continue }
        const [tiles] = this.board.splice(s.row,1), [marks] = this.marks.splice(s.row,1)
        this.board.unshift(emptyRow()); this.marks.unshift(emptyRow())
        // A later deletion below a previous band carries that band down too.
        const insert = this.clearedBands.findIndex(band=>band.row<s.row)
        for (const band of this.clearedBands) if (band.row<s.row) band.row++
        for (const shift of this.walkerShifts) if (shift.row<s.row) shift.row++
        this.clearedBands.splice(insert<0 ? this.clearedBands.length : insert,0,
          {row:s.row, started:this.animationTime, tiles, marks})
        s.cleared++
        s.nextWalker=0
      }
      while (s.nextWalker<this.walkers.length) {
        const index=s.nextWalker++, w=this.walkers[index]
        if (Math.floor(w.y/8)>=s.row) continue
        w.y+=8
        this.walkerShifts.push({index,row:s.row,started:this.animationTime,duration:clearDuration,distance:8})
        if (this.startFall(index,'rows')) return
      }
      // Recheck the same board row after every survivor has landed.
      s.nextWalker=-1
      return
    }
    const cleared=s.cleared
    this.scan=null
    this.remainingRows = cleared
    if (cleared) {
      this.addScore(1000 * 2 ** (cleared - 1))
      this.lines += cleared
      this.beginEffect('lines', 4)
    } else this.nextPiece()
  }
  rewardRows() {
    this.phase='reward'
    while (this.remainingRows > 0) {
      const remaining = this.remainingRows--
      if (this.walkers.length < 20) {
        if (this.birth() && this.startFall(0,'reward')) return
      }
      else {
        this.addScore(populationBonus(this.level, remaining, this.settings.mode))
        if (remaining === 4 && this.settings.mode === 'off') { this.beginEffect('bonus', 1); return }
      }
    }
    if (this.level < 10 && this.lines > 11 * this.level) {
      this.level++
      this.beginEffect('level', 0)
    } else this.nextPiece()
  }
  beginEffect(phase: Phase, sample: number) {
    this.phase = phase
    this.effect = {sample, elapsed:0, pulses:0}
    if (!this.settings.sound) this.finishEffect()
  }
  finishEffect() {
    this.effect = null
    switch (this.phase) {
      case 'start':
        this.arrivals = this.settings.rows ? Math.min(20,1 + this.random(this.settings.rows)) : 0
        if (this.settings.mode==='mix') {
          this.arrivals = Math.max(1,this.arrivals)
          this.piecesUntilArrival = 2+this.random(3)
        }
        if (this.arrivals) { this.birth(); this.phase = 'arrival' } else this.spawn()
        break
      case 'contact': this.lock(); break
      case 'hit': this.removeVictim(); break
      case 'lines': case 'bonus': this.rewardRows(); break
      case 'level': this.nextPiece(); break
      case 'ending': this.phase = 'over'; break
    }
  }
  setSound(on: boolean) {
    this.settings.sound = on
    if (!on && this.effect && !this.fall) this.finishEffect()
  }
  advance(ms: number) {
    this.remainder += ms
    while (this.remainder >= 1) { this.remainder--; this.step() }
  }
  step() {
    if (this.phase === 'over') return
    this.animationTime++
    if (this.clearedBands.length) this.clearedBands = this.clearedBands.filter(b=>this.animationTime-b.started<clearDuration)
    if (this.walkerShifts.length) this.walkerShifts = this.walkerShifts.filter(s=>this.animationTime-s.started<s.duration)
    const e = this.effect
    if (e) {
      const sample = ++e.elapsed * sampleRate / 1000
      if (this.fall) { this.fallStep(this.fall); return }
      if (!this.settings.sound || sample >= sampleLengths[e.sample]) { this.finishEffect(); return }
      const halfWindow=Math.floor(sample/1225)
      const pulse=(halfWindow+1)/2
      if (this.phase !== 'contact' && halfWindow%2 && pulse>e.pulses) {
        e.pulses=pulse
        if (['lines','bonus','level'].includes(this.phase)) this.walk()
        else this.changeFace()
      }
      return
    }
    this.tickTime++
    const newTick = this.tickTime >= biosTick
    if (newTick) { this.tickTime -= biosTick; this.tick++ }
    if (this.phase === 'play') {
      if (this.descent && ++this.descent.elapsed >= this.descent.duration) this.descent = null
      if (this.slide && ++this.slide.elapsed >= this.slide.duration) this.slide = null
      if (this.turn && ++this.turn.elapsed >= (this.turn.duration ?? 66)) this.turn = null
      // Keyboard IRQs keep arriving while a walker's pixel fall holds up
      // the main loop. Its one-bit movement requests remain pending.
      for (const key of controls) {
        if (this.repeatIn[key] > 0 && --this.repeatIn[key] === 0) {
          this.repeatIn[key] = keyRepeatInterval
          this.request(key)
        }
      }
    }
    if (this.fall) {
      if (this.phase==='play' && newTick) this.gravityDue=true
      this.fallStep(this.fall)
      return
    }
    if (this.scan) { this.scanRows(); return }
    if (this.phase === 'arrival') {
      const w = this.walkers[0]
      if (++this.arrivalTime < 1.17) return
      this.arrivalTime -= 1.17
      if (!this.solid(w.x,w.y+8) && !this.solid(w.x+4,w.y+8)) w.y++
      else {
        if (this.tick % 2) this.changeFace()
        if (--this.arrivals) this.birth()
        else {
          if (this.spawn() && this.tick > 0) {
            if (this.tick % 2) this.walk(0,'firstWalk')
            else this.firstGravity()
          }
        }
      }
      return
    }
    this.movement()
    const gravityTick=newTick || this.gravityDue
    this.gravityDue=false
    if (this.pending.drop) {
      this.fastTime++
      if (this.fastTime >= fastDropInterval) {
        this.fastTime -= fastDropInterval
        this.gravity = 0
        this.descend()
      }
    } else if (gravityTick && ++this.gravity >= 11 - this.level) {
      this.gravity = 0; this.descend()
    }
    // The BIOS edge releases the gravity wait. Re-entering the loop then
    // services the new odd tick, possibly with a freshly spawned piece.
    if (newTick && this.tick % 2 && this.phase === 'play') this.walk()
  }
}
