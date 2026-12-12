import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/game.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
})
const { Game, defaults, biosTick, hitValue, nextSeed, sampleRate, sampleLengths } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
)
const create = (mode = 'off') => new Game({...defaults, mode, sound:false}, 12345678)

test('plamen naváže na rozkreslenou polohu a při obnovení zachová čas i losy', () => {
  const game=create()
  const seed=game.seed, initial=game.flameTip()
  game.changeFace()
  assert.equal(game.seed,nextSeed(seed))
  assert.deepEqual(game.flameTip(),initial)
  game.advance(31)
  const halfway=game.flameTip()
  assert.notDeepEqual(halfway,initial)
  game.changeFace()
  assert.equal(game.seed,nextSeed(nextSeed(seed)))
  game.flameTip().forEach((v,i)=>assert.ok(Math.abs(v-halfway[i])<1e-10))
  game.advance(.5)
  const restored=Object.assign(create(),JSON.parse(JSON.stringify(game)))
  game.advance(180)
  for (let i=0;i<180;i++) restored.advance(1)
  assert.deepEqual(restored.flameTip(),game.flameTip())
  assert.equal(restored.seed,game.seed)
})

test('MIX losuje při narození obě barvy a vybírá volné místo pro celé tělo', () => {
  const colors=new Set()
  for (let seed=0;seed<64;seed++) {
    const game=new Game({...defaults,mode:'mix',sound:false},seed)
    assert.equal(game.phase,'arrival')
    assert.equal(game.walkers.length,1)
    colors.add(game.walkers[0].hair)
    game.board[0].fill(1); game.board[0][7]=0
    const w=game.birth()
    assert.ok(w.x>=63 && w.x+4<72)
    game.board[0][7]=1
    assert.equal(game.birth(),null)
  }
  assert.deepEqual(colors,new Set(['green','red']))
})

test('MIX přidá lumíka i bez řady a po načtení dokončí tentýž příchod', () => {
  const game=create('mix')
  game.advance(300)
  assert.equal(game.phase,'play')
  game.walkers=[{x:80,y:184,frame:0,hair:'green'}]
  const count=game.piecesUntilArrival
  assert.ok(count>=2 && count<=4)
  for (let i=0;i<count;i++) {
    game.cells=[[0,0],[1,0],[0,1],[1,1]]; game.x=2*i; game.y=22
    game.lock()
    assert.equal(game.phase,i<count-1?'play':'incoming')
  }
  assert.deepEqual([game.lines,game.walkers.length,game.fall.after],[0,2,'spawn'])
  game.advance(60.5)
  const copy=Object.assign(create('mix'),JSON.parse(JSON.stringify(game)))
  assert.ok(game.walkers[0].y>0)
  game.advance(250); copy.advance(250)
  assert.equal(game.phase,'play')
  assert.deepEqual(game,copy)
  game.walkers=Array.from({length:20},()=>({x:80,y:184,frame:8,hair:'green'}))
  game.piecesUntilArrival=1
  game.nextPiece()
  assert.deepEqual([game.walkers.length,game.phase],[20,'play'])
})

test('MIX boduje barvy jednotlivě a pro pád dílku počítá přeživší zelené', () => {
  for (const victims of [['red'],['green'],['red','green'],['green','red','red']]) {
    for (const sound of [false,true]) {
      const game=create('mix')
      game.advance(300); game.setSound(sound)
      game.walkers=[...victims.map(hair=>({x:45,y:184,frame:1,hair})),
        {x:0,y:184,frame:2,hair:'green'},{x:80,y:184,frame:3,hair:'red'}]
      game.cells=[[0,0],[-1,0],[0,1],[-1,1]]; game.y=22; game.x=5
      game.press('drop'); game.advance(1)
      const drop=1+game.walkers.filter(w=>w.hair==='green').length
      if (sound) {
        assert.equal(game.score,drop)
        game.advance(Math.ceil(sampleLengths[3]*1000/sampleRate))
        assert.equal(game.phase,'hit')
        const copy=Object.assign(create('mix'),JSON.parse(JSON.stringify(game)))
        const duration=Math.ceil(sampleLengths[game.effect.sample]*1000/sampleRate)
        game.advance(duration); copy.advance(duration)
        assert.deepEqual(copy,game)
      }
      const green=victims.filter(hair=>hair==='green').length
      assert.equal(game.score,1+green+1+44+2000*(victims.length-2*green))
      assert.equal(game.deaths,victims.length)
    }
  }
})

test('první zásah drží vylosovanou kresbu po celou nahrávku, další oběť druhý efekt nespustí', () => {
  const seen=new Set()
  for (let seed=0;seen.size<9 && seed<10000;seed++) {
    const graph=Math.floor(nextSeed(seed)*3/2**32)
    const sample=5+Math.floor(nextSeed(nextSeed(seed))*3/2**32)
    const pair=graph+','+sample
    if (seen.has(pair)) continue
    seen.add(pair)
    const g=create()
    g.seed=seed; g.setSound(true)
    g.walkers=[{x:12,y:160,frame:0},{x:45,y:184,frame:2}]
    g.board[20][1]=g.board[23][5]=1
    g.board[21][2]=1 // +6 probes column 2; +4 draws onto column 1.
    g.checkHits()
    const ms=Math.ceil(sampleLengths[sample]*1000/sampleRate)
    g.advance(ms-1)
    assert.equal(g.phase,'hit'); assert.equal(g.splash,graph); assert.equal(g.effect.sample,sample)
    assert.deepEqual(g.walkers.map(w=>[w.x,w.y]),[[12,160],[45,184]])
    assert.equal(g.marks[21][1],0); assert.equal(g.deaths,0)
    const afterFirstMark=nextSeed(g.seed)
    const lastMark=1+Math.floor(nextSeed(afterFirstMark)*2/2**32)
    g.advance(1)
    assert.equal(g.phase,'play'); assert.equal(g.effect,null)
    assert.equal(g.deaths,2); assert.equal(g.walkers.length,0)
    assert.equal(g.marks[21][1],lastMark)
    assert.equal(g.marks[21][2],0)
    assert.ok(g.marks[23].every(v=>v===0))
  }
  assert.equal(seen.size,9)
})

test('bez zvuku zásah ihned zanechá obě průhledné stopy ve správném pořadí', () => {
  for (const [first,second,expected] of [[0,0,1],[1,1,2],[0,1,4],[1,0,3]]) {
    const g=create(), calls=[]
    const draws=[2,1,first,second,0]
    g.random=limit=>{ calls.push(limit); return draws.shift() }
    g.walkers=[{x:0,y:160,frame:0}]
    g.board[20][0]=g.board[21][0]=1
    g.checkHits()
    assert.equal(g.effect,null); assert.equal(g.phase,'play')
    assert.deepEqual(calls,[3,3,2,2,7])
    assert.equal(g.marks[21][0],expected)
    g.board[22].fill(1); g.clearLines()
    assert.equal(g.marks[22][0],expected)
  }
})

test('sdílený generátor a 16bitové mezivýsledky zásahů', () => {
  assert.equal(nextSeed(12345678), 0xA04A1E87)
  assert.deepEqual([1,6,7,10].map(hitValue), [2000,64000,62464,600000])
})
for (const mode of ['off','on']) {
  test('čtyři řady s plnou populací, KILLMODE '+mode, () => {
    const game = create(mode)
    for (const row of game.board.slice(-4)) row.fill(1)
    game.walkers = Array.from({length:20}, () => ({x:20,y:152,frame:0}))
    game.clearLines()
    game.advance(4)
    assert.equal(game.lines,4)
    assert.equal(game.score,mode === 'off' ? 207464 : -7000)
    assert.ok(game.walkers.every(w => w.y === 184))
  })
  test('zásah před odměnou za hloubku, KILLMODE '+mode, () => {
    const game = create(mode)
    game.walkers = [{x:45,y:184,frame:0},{x:0,y:184,frame:0}]
    game.cells = [[0,0],[1,0],[2,0],[3,0]]
    game.y = 23; game.press('drop'); game.advance(2)
    assert.equal(game.deaths,1)
    assert.equal(game.walkers.length,1)
    assert.equal(game.score,3 + 23*2 + (mode==='on'?2000:-2000))
  })
}
test('rychlý pád odpovídá měření finedown a finespace i přes hranici tiku', () => {
  for (const tickTime of [0,31]) {
    const game=create()
    game.cells=[[-1,1],[-1,0],[0,1],[1,1]]
    game.y=1
    game.tickTime=tickTime
    game.press('drop')
    game.advance(36)
    assert.equal(game.y,22)
    assert.equal(game.score,21)
    assert.equal(game.phase,'play')
    game.release('drop')
    game.press('left')
    game.advance(20)
    assert.equal(game.x,4)
    assert.equal(game.y,22)
    assert.equal(game.score,21)
    assert.ok(game.counts.every(count=>count===0))
    game.release('left')
    game.advance(550)
    assert.equal(game.counts.reduce((sum,n)=>sum+n,0),1)
    assert.deepEqual(game.board[23].map(Boolean),
      [false,false,false,true,true,true,false,false,false,false])
    assert.equal(game.score,43)
  }
})

test('krátký stisk rychlého pádu posune dílek ze druhé řady na devátou', () => {
  const game=create()
  game.y=2
  game.press('drop')
  game.advance(12)
  game.release('drop')
  game.advance(50)
  assert.equal(game.y,9)
  assert.equal(game.score,7)
})

test('gravitace na všech úrovních vykreslí mezisnímky a dosedne v původním tiku', () => {
  for (let level=1;level<=10;level++) {
    const game=new Game({...defaults,level,sound:false},1234)
    game.setSound(true)
    game.current=1; game.cells=[[-1,0],[0,0],[-1,1],[0,1]]
    game.y=21
    const interval=(11-level)*biosTick
    const stepAt=Math.ceil(interval), contactAt=Math.ceil(2*interval)
    const startScore=game.score
    game.advance(stepAt-1)
    assert.deepEqual([game.y,game.displayY],[21,21])
    game.advance(1)
    assert.deepEqual([game.y,game.displayY],[22,21])
    const halfway=Math.floor((contactAt-stepAt)/2)
    game.advance(halfway)
    assert.ok(Math.abs(game.displayY-21.5)<0.02)
    game.advance(contactAt-stepAt-halfway-1)
    assert.equal(game.phase,'play')
    assert.equal(game.score,startScore)
    game.advance(1)
    assert.deepEqual([game.phase,game.displayY,game.score,game.counts[1]],['contact',22,startScore,0])
    game.advance(Math.ceil(sampleLengths[3]*1000/sampleRate))
    assert.deepEqual([game.phase,game.displayY,game.score,game.counts[1]],['play',0,startScore+22*level,1])
  }
})

test('zrychlená kresba nad překážkou zachová čas kontaktu i body za poslední pokus', () => {
  const game=create()
  game.setSound(true)
  game.current=1; game.cells=[[-1,0],[0,0],[-1,1],[0,1]]
  game.y=13; game.board[18][5]=2
  game.press('drop')
  game.advance(1.5)
  assert.deepEqual([game.displayY,game.y,game.score],[13.25,14,1])
  const copy=Object.assign(create(),JSON.parse(JSON.stringify(game)))
  game.advance(4.5)
  for (let i=0;i<9;i++) copy.advance(.5)
  assert.equal(game.y,16)
  assert.ok(game.displayY>15 && game.displayY<16)
  assert.deepEqual(copy,game)
  assert.equal(game.score,3)
  game.advance(1)
  assert.deepEqual([game.phase,game.displayY,game.score],['contact',16,4])
  game.advance(Math.ceil(sampleLengths[3]*1000/sampleRate))
  assert.deepEqual([game.counts[1],game.score,game.displayY],[1,20,0])
})

test('zrychlení uprostřed animace a puštění šipky nechá dílek dojet na přijatou řadu', () => {
  const game=create()
  game.advance(700)
  assert.equal(game.y,1)
  const before=game.displayY
  assert.ok(before>0 && before<1)
  game.press('drop')
  assert.equal(game.displayY,before)
  game.advance(1)
  assert.ok(game.displayY>=before && game.displayY<1)
  assert.equal(game.y,2)
  game.release('drop')
  game.advance(5)
  assert.deepEqual([game.displayY,game.y,game.score],[2,2,1])
  game.advance(150)
  assert.deepEqual([game.displayY,game.y,game.score],[2,2,1])
})

test('140 otočení zachová souřadnice z DOSové sondy u stěn i uprostřed', async () => {
  const rows=JSON.parse(await readFile(new URL('./fixtures/rotace-vysledky.json',import.meta.url),'utf8'))
  assert.equal(rows.length,140)
  for (const [side,gap,type,orientation,x,before,after,accepted] of rows) {
    const game=create(), label=[side,gap,type,orientation].join('/')
    game.current=type; game.cells=before; game.x=x; game.y=8
    game.press('rotate')
    assert.deepEqual(game.cells.map(([dx,dy])=>[dx+0,dy+0]),after,label)
    assert.deepEqual([game.x,game.y,game.pending.rotate],[x,8,!accepted],label)
    assert.equal(game.remainingTurn,accepted?1:0,label)
  }
})

test('držená šipka opakuje i u stěny a po puštění přestane', () => {
  for (const [key,dx,wall] of [['left',-1,1],['right',1,8]]) {
    const game=create()
    game.cells=[[-1,1],[0,1],[0,0],[1,0]]
    game.press(key)
    assert.equal(game.x,5+dx)
    game.advance(498)
    assert.equal(game.presses,1)
    game.advance(1)
    assert.equal(game.x,5+2*dx)
    for (let i=3;i<=10;i++) {
      game.advance(32)
      assert.equal(game.presses,i-1)
      game.advance(1)
      assert.equal(game.presses,i)
      assert.equal(game.x,dx<0?Math.max(wall,5+i*dx):Math.min(wall,5+i*dx))
    }
    game.release(key)
    game.advance(500)
    assert.equal(game.presses,10)
    assert.equal(game.pending[key],false)
  }
})

test('při držení šipky na sebe posuny navazují rovnoměrně a končí u stěny', () => {
  for (const [key,dx,wall] of [['left',-1,1],['right',1,8]]) {
    const game=create()
    game.cells=[[-1,1],[0,1],[0,0],[1,0]]
    game.press(key)
    assert.equal(game.x,5+dx)
    assert.equal(game.displayX,5)
    game.advance(48)
    assert.equal(game.displayX,5+dx/2)
    game.advance(450)
    assert.equal(game.displayX,game.x)
    assert.equal(game.presses,1)
    game.advance(1)
    while (true) {
      const target=game.x
      assert.equal(game.displayX,target-dx)
      game.advance(11)
      assert.ok(Math.abs(game.displayX-(target-2*dx/3))<1e-10)
      game.advance(11)
      assert.ok(Math.abs(game.displayX-(target-dx/3))<1e-10)
      game.advance(11)
      if (target===wall) break
      assert.equal(game.x,target+dx)
    }
    game.advance(100)
    assert.deepEqual([game.x,game.displayX,game.slide],[wall,wall,null])
  }
})

test('změna směru naváže z mezilehlé polohy a nový dílek začne na své kotvě', () => {
  const game=create()
  game.press('left')
  game.advance(24)
  game.release('left')
  const before=game.displayX
  assert.equal(before,4.75)
  game.press('right')
  assert.deepEqual([game.x,game.displayX],[5,before])
  game.press('rotate')
  assert.equal(game.displayX,before)
  assert.equal(game.remainingTurn,1)
  game.advance(16)
  assert.ok(game.displayX>before && game.displayX<5)
  const restored=Object.assign(create(),JSON.parse(JSON.stringify(game)))
  assert.equal(restored.displayX,game.displayX)
  game.advance(17); restored.advance(17)
  assert.equal(game.displayX,5)
  assert.equal(restored.displayX,game.displayX)
  assert.equal(restored.remainingTurn,game.remainingTurn)
  game.press('left')
  game.spawn()
  assert.equal(game.displayX,game.x)
  assert.equal(game.slide,null)
})

test('pokus o posun do usazeného dílku nespustí animaci', () => {
  const game=create()
  game.x=5; game.y=8; game.cells=[[0,0],[0,1],[1,0],[1,1]]
  game.board[8][4]=1
  game.press('left')
  game.advance(60)
  assert.deepEqual([game.x,game.displayX,game.slide],[5,5,null])
})

test('držená rotace I se dokončí při odsunutí od stěny; puštěná se zruší', () => {
  for (const [x,move,dx,before] of [
    [1,'right',1,[[-1,2],[-1,1],[-1,0],[-1,-1]]],
    [9,'left',-1,[[0,-1],[0,0],[0,1],[0,2]]]
  ]) {
    for (const held of [true,false]) {
      const game=create()
      game.current=4; game.x=x; game.y=8; game.cells=before
      game.press('rotate')
      assert.equal(game.pending.rotate,true)
      assert.equal(game.cells,before)
      game.advance(16)
      if (!held) game.release('rotate')
      game.press(move)
      assert.equal(game.x,x+dx)
      assert.deepEqual(game.cells,held?before.map(([u,v])=>[v-1,-u]):before)
      assert.equal(game.pending.rotate,false)
      assert.equal(game.remainingTurn,held?1:0)
      assert.equal(game.presses,2)
    }
  }
})

test('opakování šipky při pádu lumíka čeká v jediném příznaku', () => {
  for (const released of [false,true]) {
    const game=create()
    game.press('left')
    game.advance(490)
    game.walkers=[{x:45,y:120,frame:0}]
    game.startFall(0,'walk')
    game.advance(50)
    assert.ok(game.fall)
    assert.deepEqual([game.x,game.presses,game.pending.left],[4,3,true])
    if (released) game.release('left')
    while (game.fall) game.advance(1)
    game.advance(1)
    assert.equal(game.x,released?4:3)
  }
})

test('jeden stisk vykreslí mezilehlé úhly i při 30 snímcích za sekundu', () => {
  const game=create()
  game.y=8
  game.press('rotate')
  const cells=game.cells
  let previous=game.remainingTurn
  for (let frame=1;frame<=5;frame++) {
    game.advance(33)
    assert.ok(game.remainingTurn>0 && game.remainingTurn<previous)
    assert.equal(game.cells,cells)
    previous=game.remainingTurn
  }
  game.advance(11)
  assert.equal(game.remainingTurn,0)
})

test('animace držené rotace stíhá opakování klávesy', () => {
  const game=create()
  game.y=8
  game.press('rotate')
  game.advance(499)
  for (let i=0;i<8;i++) {
    assert.equal(game.remainingTurn,1)
    game.advance(32)
    assert.ok(game.remainingTurn>0 && game.remainingTurn<0.05)
    game.advance(1)
  }
})

test('další přijatá rotace během animace naváže na právě zobrazený úhel', () => {
  const game=create()
  game.y=8
  game.press('rotate')
  game.advance(33)
  const offset=game.remainingTurn
  assert.ok(offset>0 && offset<1)
  game.release('rotate')
  game.press('rotate')
  assert.equal(game.remainingTurn,1+offset)
  game.advance(33)
  assert.equal(game.remainingTurn,0)
  game.release('rotate')
  game.press('rotate')
  game.spawn()
  assert.equal(game.remainingTurn,0)
})

test('kolize při rotaci u stěny a opakování drženého pádu na dalším dílku', () => {
  const game = create()
  game.x=0; game.y=4; game.cells=[[0,0],[0,1],[0,2],[0,3]]
  game.press('rotate')
  assert.deepEqual(game.cells,[[0,0],[0,1],[0,2],[0,3]])
  game.release('rotate'); game.press('drop'); game.advance(100)
  assert.equal(game.counts.reduce((a,b)=>a+b),1)
  assert.equal(game.y,0)
  game.advance(480)
  assert.ok(game.counts.reduce((a,b)=>a+b)>=2)
})
test('plynulá chůze projde osmi fázemi a u překážky spotřebuje krok na obrat', () => {
  for (const dir of [1,-1]) {
    const game=create(), bank=dir===1 ? 0 : 8
    const w={x:dir===1 ? 6 : 79,y:184,frame:bank}
    game.walkers=[w]
    game.board[23][dir===1 ? 2 : 7]=1
    let time=0
    const until=t=>{ game.advance(t-time); time=t }
    for (let step=1;step<=7;step++) {
      const before=w.x, boundary=Math.ceil((2*step-1)*biosTick)
      until(boundary)
      assert.equal(w.x,before+dir)
      assert.equal(w.frame,bank+step)
      assert.ok(Math.abs(game.walkerX(0)-before)<0.01)
      until(boundary+biosTick)
      assert.ok(Math.abs(game.walkerX(0)-(before+dir/2))<0.01)
      assert.equal(game.walkerY(0),184)
    }
    const wall=w.x, turnAt=Math.ceil(15*biosTick)
    until(turnAt-0.25)
    assert.equal(w.frame,bank+7)
    until(turnAt)
    assert.deepEqual([game.walkerX(0),w.x,w.frame],[wall,wall,bank^8])
    until(Math.ceil(17*biosTick)-0.25)
    assert.equal(game.walkerX(0),wall)
    until(Math.ceil(17*biosTick))
    assert.deepEqual([game.walkerX(0),w.x,w.frame],[wall,wall-dir,(bank^8)+1])
  }
})

test('kresba pádu drží směr a fázi až na podložku a dosedá v původní milisekundě', () => {
  for (const height of [8,24,56]) {
    const game=create(), w={x:8,y:120,frame:6}
    game.walkers=[w]
    game.board[16][0]=1
    game.board[16+height/8][1]=1
    game.advance(55)
    const landing=Math.ceil(height*1.26)
    let previous=120
    for (let quarter=1;quarter<landing*4;quarter++) {
      game.advance(0.25)
      const y=game.walkerY(0)
      assert.ok(w.y<=y && y<w.y+1 && y>previous && y<120+height)
      assert.deepEqual([game.walkerX(0),w.frame],[9,7])
      previous=y
    }
    game.advance(0.25)
    assert.deepEqual([game.fall,game.walkerY(0),w.y],[null,120+height,120+height])
  }
})

test('uložené mezikroky sledují správného lumíka při narození a odebrání souseda', () => {
  const game=create()
  game.walkers=[{x:20,y:184,frame:0},{x:40,y:184,frame:8}]
  game.advance(83.25)
  const positions=[game.walkerX(0),game.walkerX(1)]
  assert.ok(positions[0]>20 && positions[0]<21 && positions[1]<40 && positions[1]>39)
  const copy=Object.assign(create(),JSON.parse(JSON.stringify(game)))
  assert.deepEqual([copy.walkerX(0),copy.walkerX(1)],positions)
  copy.birth()
  assert.deepEqual([copy.walkerX(1),copy.walkerX(2)],positions)
  copy.victim=0; copy.removeVictim()
  assert.deepEqual([copy.walkerX(0),copy.walkerX(1)],positions)
  game.advance(20)
  for (let i=0;i<80;i++) copy.advance(0.25)
  assert.deepEqual([copy.walkerX(0),copy.walkerX(1)],[game.walkerX(0),game.walkerX(1)])
})

test('pád z hrany prochází všemi 56 pixely před krokem dalšího lumíka', () => {
  const game=create()
  game.board[16][0]=1
  game.board[23][1]=1
  const first={x:7,y:120,frame:0}, second={x:70,y:184,frame:0}
  game.walkers=[first,second]
  game.advance(55)
  assert.deepEqual(first,{x:8,y:120,frame:1}) // Left foot still on the ledge.
  game.advance(110)
  assert.deepEqual(first,{x:9,y:120,frame:2})
  const heights=[], times=[]
  const seed=game.seed
  for (let ms=1;ms<=72;ms++) {
    const before=first.y
    game.advance(1)
    if (first.y!==before) { heights.push(first.y); times.push(ms) }
    if (first.y<176) {
      assert.equal(second.x,71)
      assert.equal(game.seed,seed)
    }
    assert.equal(first.x,9)
    assert.equal(first.frame,2)
  }
  assert.deepEqual(heights,Array.from({length:56},(_,i)=>121+i))
  assert.ok(Math.abs(times.at(-1)-times[0]-69.3)<1)
  assert.equal(second.x,72)
})
test('dosednutí přes dvě nesousední řady dokončí každý pád před další řadou a odměnou', () => {
  const game=create()
  for (const r of [19,22]) { game.board[r].fill(1); game.board[r][5]=0 }
  game.board[23][4]=1
  game.cells=[[0,-1],[0,0],[0,1],[0,2]]
  game.x=5; game.y=20
  const a={x:0,y:144,frame:1}, b={x:36,y:168,frame:2}, c={x:72,y:184,frame:3}
  const d={x:18,y:168,frame:4}
  game.walkers=[a,b,c,d]
  game.lock()
  const depth=20*5
  assert.equal(game.score,depth)
  assert.deepEqual([a.y,b.y,c.y,d.y],[152,176,184,176])
  const first=[], second=[]
  let restored
  while (game.scan) {
    const y=a.y, other=d.y
    game.advance(1)
    if (other!==d.y) {
      first.push(d.y)
      assert.ok(game.board[20].every(Boolean))
    }
    if (a.y!==y) second.push(a.y)
    if (a.y===170) restored=Object.assign(create(),JSON.parse(JSON.stringify(game)))
    if (game.scan) { assert.equal(game.score,depth); assert.equal(game.lines,0) }
  }
  assert.deepEqual(first,Array.from({length:8},(_,i)=>177+i))
  assert.deepEqual(second,[160,...Array.from({length:24},(_,i)=>161+i)])
  assert.deepEqual([a.y,b.y,c.y,d.y],[184,176,184,184])
  assert.equal(game.lines,2); assert.equal(game.score,depth+2000)
  while (restored.scan) restored.advance(1)
  assert.deepEqual(restored,game)
})
test('jedna až čtyři řady se zavírají odspodu, kresba veze stopy i lumíka a body přijdou jednou', () => {
  for (let count=1;count<=4;count++) {
    const game=create()
    game.setSound(true)
    for (let i=0;i<count;i++) {
      game.board[23-i].fill(i+1); game.board[23-i][5]=0
      game.marks[23-i][0]=i+1
    }
    const top=23-count
    game.board[top][2]=7; game.marks[top][2]=3
    game.walkers=[{x:0,y:top*8,frame:2}]
    game.cells=[[0,-1],[0,0],[0,1],[0,2]]
    game.x=5; game.y=21
    game.lock()
    for (let i=1;i<=count;i++) {
      const bands=[...game.boardLayers(true)].filter(layer=>layer.clearing)
      assert.deepEqual(bands.map(b=>[b.tiles[0],b.marks[0]]),
        Array.from({length:i},(_,n)=>[n+1,n+1]))
      assert.equal(game.walkers[0].y,(top+i)*8)
      assert.deepEqual([game.score,game.lines],[42,0])
      game.advance(1)
    }
    const score=42+1000*2**(count-1)
    assert.deepEqual([game.score,game.lines,game.phase],[score,count,'lines'])
    game.advance(63.5)
    const layers=[...game.boardLayers(true)]
    const block=layers.find(layer=>layer.tiles[2]===7 && !layer.clearing)
    assert.ok(block.y>top*8 && block.y<184)
    assert.equal(block.marks[2],3)
    assert.ok(Math.abs(game.walkerY(0)-game.walkerClearOffset(0)-block.y)<1e-8)
    assert.equal([...game.boardLayers(false)].find(layer=>layer.tiles[2]===7).y,184)
    const copy=Object.assign(create(),JSON.parse(JSON.stringify(game)))
    assert.deepEqual([...copy.boardLayers(true)],layers)
    game.advance(160); copy.advance(160)
    assert.deepEqual(copy,game)
    assert.deepEqual([game.clearedBands.length,game.walkerClearOffset(0),game.score],[0,0,score])
  }
})

test('u nesousedních řad volné pády skončí v pořadí seznamu a před společnou odměnou', () => {
  const game=create()
  game.setSound(true)
  for (const r of [19,22]) { game.board[r].fill(1); game.board[r][5]=0 }
  game.board[23][4]=1
  game.cells=[[0,-1],[0,0],[0,1],[0,2]]
  game.x=5; game.y=20
  game.walkers=[{x:0,y:144,frame:1},{x:36,y:168,frame:2},
    {x:72,y:184,frame:3},{x:18,y:168,frame:4}]
  game.lock()
  const y=i=>game.walkerY(i)-game.walkerClearOffset(i)
  assert.deepEqual([y(0),y(1),y(2),y(3)],[144,168,184,168])
  game.advance(10.75)
  assert.equal(game.fall.index,3)
  assert.ok(y(3)>176 && y(3)<184)
  game.advance(.25)
  assert.equal(y(3),184)
  game.advance(1)
  assert.deepEqual([game.fall.index,game.score,game.lines],[0,100,0])
  assert.deepEqual(game.clearedBands.map(b=>b.row),[22,20])
  const copy=Object.assign(create(),JSON.parse(JSON.stringify(game)))
  game.advance(30.75)
  assert.ok(y(0)<184)
  game.advance(.25)
  assert.deepEqual([y(0),y(2),y(3),game.score,game.lines],[184,184,184,100,0])
  game.advance(1); copy.advance(32)
  assert.deepEqual(copy,game)
  assert.deepEqual([game.score,game.lines,game.phase],[2100,2,'lines'])
})

test('obnovení uprostřed zvuku zachová pohyb, losy a body', () => {
  const game = create()
  game.setSound(true)
  game.walkers=[{x:0,y:176,frame:0}]
  game.board[23].fill(1); game.clearLines()
  game.advance(210)
  assert.equal(game.phase,'lines')
  assert.ok(game.effect.pulses>0)
  const copy = Object.assign(create(),JSON.parse(JSON.stringify(game)))
  game.advance(1100); copy.advance(1100)
  assert.deepEqual(copy,game)
  assert.equal(game.walkers.length,2)
  assert.equal(game.score,1000)
})
test('pád uvnitř zvukového pulzu dokončí krok populace před losem obličeje', () => {
  const game=create()
  game.setSound(true)
  game.board[16][0]=1; game.board[23].fill(1)
  game.walkers=[{x:8,y:120,frame:0},{x:70,y:184,frame:0}]
  game.clearLines()
  const seed=game.seed
  game.advance(80)
  assert.equal(game.phase,'lines')
  assert.ok(game.walkers[0].y>128 && game.walkers[0].y<184)
  assert.equal(game.walkers[1].x,70)
  assert.equal(game.seed,seed)
  const copy=Object.assign(create(),JSON.parse(JSON.stringify(game)))
  game.advance(55); copy.advance(55)
  assert.deepEqual(copy,game)
  assert.equal(game.walkers[0].y,184)
  assert.equal(game.walkers[1].x,71)
  assert.equal(game.seed,nextSeed(seed))
})
test('DOSBox base1, všech 13 dílků, koncový stav generátoru i populace', () => {
  const game = new Game({...defaults,level:10,rows:3,sound:false},12345678)
  // Keyboard IRQs at the BIOS edges from mereni/dosbox-0.72-losovani.zip.
  const events = new Map([
    [24,'left'],[25,'-left'],[28,'rotate'],[29,'-rotate'],[36,'right'],[37,'-right'],
    [40,'drop'],[43,'-drop'],[57,'left'],[58,'-left'],[63,'left'],[64,'-left'],
    [77,'rotate'],[78,'-rotate'],[85,'drop'],[88,'-drop'],[99,'right'],[100,'-right']
  ])
  const locks = []
  for (let ms=0;ms<12000 && game.phase!=='over';ms++) {
    if (game.tickTime+1>=biosTick) {
      const event=events.get(game.tick+1)
      if (event?.startsWith('-')) game.release(event.slice(1))
      else if (event) game.press(event)
    }
    const type=game.current, total=game.counts[type]
    game.advance(1)
    if (game.counts[type]!==total) locks.push([game.tick,type,game.score])
  }
  assert.deepEqual(locks, [
    [27,0,60600],[40,3,61410],[59,1,61950],[75,0,62400],[85,0,62940],
    [98,4,63300],[110,4,63630],[120,1,63900],[128,6,64110],[134,6,64260],
    [139,4,64380],[142,5,64440],[143,1,64440]
  ])
  assert.equal(game.phase,'over')
  assert.equal(game.seed,198330839)
  assert.equal(game.deaths,0)
  assert.deepEqual(game.walkers,[{frame:10,x:66,y:168},{frame:11,x:64,y:168}])
})
