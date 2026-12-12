import { shapes, flameTips, type Game, type Settings, type Point } from './game'
import panelsUrl from './assets/panels-4x.png'
import walkUrl from './assets/walk-4x.png'
import redWalkUrl from './assets/walk-red-4x.png'
import tilesUrl from './assets/tiles-4x.png'
import muralUrl from './assets/mural-4x.webp'
import fontUrl from './assets/font-4x.png'
import creditUrl from './assets/credit-4x.png'
import menuUrl from './assets/menu-4x.webp'
import wordmarksUrl from './assets/menu-wordmarks.svg'
import signatureUrl from './assets/menu-signature.svg'
import settingsLabelsUrl from './assets/menu-settings-labels.svg'
import menuKeysUrl from './assets/menu-keys.svg'
import enterLemmingUrl from './assets/menu-enter-lemming.svg'
import bombLemmingUrl from './assets/menu-bomb-lemming.svg'
import crushedLemmingUrl from './assets/menu-crushed-lemming.svg'
import cupUrl from './assets/menu-cup.svg'
import podiumUrl from './assets/menu-podium.svg'
import nextUrl from './assets/next-4x.webp'
import gameOverUrl from './assets/game-over-4x.webp'
import { drawFlame, impacts, stains } from './impact-art'
import metrics from './assets/vga.json'

export const levels = ['The Easiest','Very Easy',"Children's",'Very Simple','Still Simple',
  'Normal','Bit Harder','More Harder',"Superman's",'God Mode']
export interface Result { score: number; mode: Settings['mode']; level: number; lines: number; name?: string; deaths?: number; presses?: number }
const images = [panelsUrl,walkUrl,muralUrl,fontUrl,creditUrl,menuUrl,nextUrl,gameOverUrl,tilesUrl,cupUrl,podiumUrl,wordmarksUrl,signatureUrl,settingsLabelsUrl,menuKeysUrl,enterLemmingUrl,bombLemmingUrl,crushedLemmingUrl].map(url => { const img=new Image(); img.src=url; return img })
const redWalkCycle = new Image()
redWalkCycle.src = redWalkUrl
export const ready = Promise.all([...images,redWalkCycle].map(img=>img.decode()))
const [helpPlate,walkCycle,mural,font,credit,menuPlate,nextSign,gameOver,tileStrip,menuCup,menuPodium,menuWordmarks,menuSignature,menuSettingsLabels,menuKeys,enterLemming,bombLemming,crushedLemming] = images
const { widths } = metrics
const previewOffsets = [[-1,-1],[0,1],[-5,3],[-5,3],[0,7],[-4,2],[-4,3]]
type Context = CanvasRenderingContext2D
function rect(c: Context,x: number,y: number,w: number,h: number,color: string|CanvasGradient) {
  c.fillStyle=color; c.fillRect(x,y,w,h)
}
// Four bands across a single DOS pixel, ordered from the outer lip inward.
const recessTop=['#929292','#757575','#555555','#424242']
const recessLeft=['#999999','#808080','#656565','#4b4b4b']
const recessBottom=['#bfbfbf','#dfdfdf','#f8f8f8','#dedede']
const recessRight=['#b8b8b8','#d2d2d2','#eaeaea','#d2d2d2']
function bevel(c: Context,x: number,y: number,w: number,h: number,raised=false) {
  for (let i=0;i<4;i++) {
    const d=i/4, width=w-2*d, height=h-2*d
    const band=raised?3-i:i
    rect(c,x+d,y+d,width,.25,raised?recessBottom[band]:recessTop[band])
    rect(c,x+d,y+d+.25,.25,height-.5,raised?recessRight[band]:recessLeft[band])
    rect(c,x+w-d-.25,y+d+.25,.25,height-.5,raised?recessLeft[band]:recessRight[band])
    rect(c,x+d,y+h-d-.25,width,.25,raised?recessTop[band]:recessBottom[band])
  }
}
function drawGround() {
  const plate=document.createElement('canvas')
  plate.width=320*4; plate.height=200*4
  const c=plate.getContext('2d')!
  c.scale(4,4)
  const ground=c.createLinearGradient(0,0,180,200)
  ground.addColorStop(0,'#b4b4b4')
  ground.addColorStop(.5,'#aaaaaa')
  ground.addColorStop(1,'#9f9f9f')
  rect(c,0,0,320,200,ground)
  bevel(c,0,0,320,200,true)
  return plate
}
const menuSurface=drawGround()
function drawPlaySurface() {
  const plate=document.createElement('canvas')
  plate.width=menuSurface.width; plate.height=menuSurface.height
  const c=plate.getContext('2d')!
  c.drawImage(menuSurface,0,0)
  c.scale(4,4)
  function inset(x: number,y: number,w: number,h: number,fill: string|CanvasGradient) {
    rect(c,x+1,y+1,w-2,h-2,fill)
    bevel(c,x,y,w,h)
  }
  const scoreGround=c.createLinearGradient(4,3,44,55)
  scoreGround.addColorStop(0,'#a8a8a8')
  scoreGround.addColorStop(1,'#999999')
  inset(3,2,108,32,scoreGround)
  inset(4,34,42,33,'#000000')
  inset(3,67,109,74,'#000000')
  inset(3,141,109,52,'#aaaaaa')
  inset(114,-1,92,194,'#000000')
  return plate
}
const playSurface=drawPlaySurface()
export function textWidth(text: string) {
  return Array.from(text,ch=>widths[ch.charCodeAt(0)] || 0).reduce((a,b)=>a+b,0)
}
function print(c: Context,text: string,x: number,y: number,align: 'left'|'right'|'center'='left') {
  if (align==='right') x-=textWidth(text)
  if (align==='center') x-=Math.floor(textWidth(text)/2)
  for (const ch of text) {
    const n=ch.charCodeAt(0), w=widths[n]
    if (!w) continue
    c.drawImage(font,(n%16)*40,(n>>4)*32,w*4,28,x,y,w,7)
    x+=w
  }
}
function walker(c: Context,frame: number,x: number,y: number,red=false) {
  const sx=(frame%8)*20, sy=frame<8?0:32
  c.drawImage(red ? redWalkCycle : walkCycle,sx,sy,20,32,x,y,5,8)
}
function tile(c: Context,x: number,y: number,id: number) {
  c.drawImage(tileStrip,(id-1)*36,0,36,32,x,y,9,8)
}
function statBar(c: Context,x: number,y: number,width: number,kind: number) {
  const sx=kind*36
  // Keep the bevels at their native width, narrowing them only on tiny bars.
  const cap=Math.min(1.5,width/2)
  c.drawImage(tileStrip,sx,0,6,32,x,y,cap,8)
  if (width>2*cap) c.drawImage(tileStrip,sx+6,0,24,32,x+cap,y,width-2*cap,8)
  c.drawImage(tileStrip,sx+30,0,6,32,x+width-cap,y,cap,8)
}
const candleX=235.5, candleY=160.25
function candle(c: Context,[x,y]: Point,time: number) {
  c.save()
  c.translate(candleX,candleY)
  // Two gentle oscillations keep a held pose alive between game events.
  drawFlame(c,x+.55*Math.sin(time*.008)+.2*Math.sin(time*.017),y+.32*Math.sin(time*.011))
  c.restore()
}
export function menuCandle(c: Context,time: number) {
  if (!animate('svicka')) return
  // Restore just the mural behind the flame before drawing the next silhouette.
  c.drawImage(mural,(candleX-209)*4,(candleY-3)*4,36,56,candleX,candleY,9,14)
  candle(c,flameTips[0],time)
}
function frame(c: Context,deaths: number,alive: number,surface: HTMLCanvasElement) {
  c.setTransform(c.canvas.width/320,0,0,c.canvas.height/200,0,0)
  c.imageSmoothingEnabled=false
  c.drawImage(surface,0,0,320,200)
  c.drawImage(mural,209,3,106,190)
  if (alive) {
    const height=Math.round(101*alive/20)+1
    c.drawImage(gauge,0,(102-height)*4,16,height*4,220,115-height,4,height)
  }
  print(c,String(deaths),276,158,'center')
  c.drawImage(credit,8,194,304,5)
}
export function menu(c: Context,s: Settings,name: string,results: Result[],editing: boolean) {
  frame(c,0,0,menuSurface)
  candle(c,flameTips[0],animate('svicka') ? performance.now() : 0)
  c.drawImage(menuKeys,2,2+230/4,748/4,264/4)
  c.drawImage(menuPlate,2,2,207,189)
  c.drawImage(enterLemming,2+18/4,2+223/4,58/4,61/4)
  c.drawImage(bombLemming,2+520/4,2+352/4,166/4,144/4)
  c.drawImage(crushedLemming,2+114/4,2+361/4,148/4,133/4)
  c.drawImage(menuWordmarks,2,2,828/4,338/4)
  c.drawImage(menuSignature,2+18/4,2+116/4,791/4,76/4)
  c.drawImage(menuSettingsLabels,2+2,2+90,756/4,172/4)
  // Both awards are registered to the 4× menu painting.
  c.drawImage(menuPodium,2+274/4,2+602/4,361/4,131/4)
  c.drawImage(menuCup,2+628/4,2+523/4,180/4,225/4)
  print(c,{off:'Off',on:'On',mix:'Mix'}[s.mode],28,115,'center')
  print(c,levels[s.level-1],109,115,'center')
  if (s.rows) print(c,String(s.rows),197,108,'center')
  if (!editing) {
    print(c,name,5,139)
    if (!name) walker(c,0,8,138)
  }
  const best=results[0]
  if (best) print(c,best.name || String(best.score),74,154)
  for (const [field,y] of [['deaths',163],['presses',179]] as const) {
    const top=results.reduce<Result|undefined>((a,b)=>(b[field]??0)>(a?.[field]??0)?b:a,undefined)
    if (top) print(c,top.name || String(top[field]),86,y)
  }
}
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)')
const motionOptions=new URLSearchParams(location.search)
const defaultMotion=motionOptions.get('animace') ?? '1'
function animate(option: string) {
  const choice=motionOptions.get(option) ?? defaultMotion
  return choice==='1' || (choice!=='0' && !reducedMotion.matches)
}

function settledRow(c: Context, tiles: number[], marks: number[], y: number) {
  tiles.forEach((v,col)=>{
    if (v) tile(c,col*9,y,v)
    const mark=marks[col]
    if (mark) {
      // 3 = variant 2 underneath 1, 4 = variant 1 underneath 2.
      if (mark>2) c.drawImage(stains[mark===3?1:0],col*9,y,9,8)
      c.drawImage(stains[(mark-1)%2],col*9,y,9,8)
    }
  })
}

function closingBand(c: Context, tiles: number[], marks: number[], y: number, height: number) {
  if (height <= 0) return
  c.save()
  c.translate(0,y)
  c.scale(1,height/8)
  settledRow(c,tiles,marks,0)
  // A warm reflection travels along the bevel as the coloured strip narrows.
  const progress = 1-height/8
  const center = -14+118*progress
  const glint = c.createLinearGradient(center-14,0,center+14,0)
  glint.addColorStop(0,'rgba(255,222,158,0)')
  glint.addColorStop(.5,'rgba(255,245,206,.85)')
  glint.addColorStop(1,'rgba(255,222,158,0)')
  rect(c,0,0,90,8,glint)
  rect(c,0,0,90,1,`rgba(255,235,184,${progress*.8})`)
  c.restore()
}

export function play(c: Context,g: Game) {
  frame(c,g.deaths,g.walkers.length,playSurface)
  if (animate('svicka')) candle(c,g.flameTip(),g.animationTime+g.remainder)
  else candle(c,flameTips[g.face],0)
  // The labels and their yellow glyphs are taken from the reference panel.
  c.drawImage(labels,6,5,39,26)
  print(c,String(g.score),107,5,'right')
  print(c,String(g.lines),107,14,'right')
  print(c,levels[g.level-1],107,23,'right')
  c.drawImage(nextSign,47,34,64,33)
  const [ox,oy]=previewOffsets[g.next]
  for (const [dx,dy] of shapes[g.next]) tile(c,25+ox+dx*9,40+oy+dy*8,g.next+1)
  const max=Math.max(...g.counts)
  g.counts.forEach((v,i)=>{
    if (!v) return
    const width=1+Math.round(104*v/(max+1))
    statBar(c,5,69+i*10,width,i)
  })
  c.drawImage(helpPlate,6,143,104,48)
  for (const [i,line] of ['Move piece','Drop piece','Rotate','Quit game'].entries()) print(c,line,52,152+10*i)
  c.save(); c.beginPath(); c.rect(115,0,90,192); c.clip(); c.translate(115,0)
  const smoothClears = animate('rady')
  for (const layer of g.boardLayers(smoothClears)) {
    if (layer.clearing) closingBand(c,layer.tiles,layer.marks,layer.y,layer.height)
    else settledRow(c,layer.tiles,layer.marks,layer.y)
  }
  if (g.phase==='play' || g.phase==='contact') {
    c.save()
    // In cell units the DOS rotation pivots on the corner (x, y+1).
    const x = g.phase==='play' && animate('posun') ? g.displayX : g.x
    const y = g.phase==='play' && animate('pad') ? g.displayY : g.y
    c.translate(x*9,(y+1)*8)
    if (g.phase==='play' && g.turn && animate('rotace')) {
      c.scale(9,8)
      c.rotate(g.remainingTurn*Math.PI/2)
      c.scale(1/9,1/8)
      c.imageSmoothingEnabled=true
    }
    for (const [dx,dy] of g.cells) tile(c,dx*9,(dy-1)*8,g.current+1)
    c.restore()
  }
  const smoothWalkers = animate('lumici')
  g.walkers.forEach((w,i)=>{
    if (g.phase==='hit' && i===g.victim) return
    const y = (smoothWalkers ? g.walkerY(i) : w.y) - (smoothClears ? g.walkerClearOffset(i) : 0)
    walker(c,w.frame,smoothWalkers ? g.walkerX(i) : w.x,y,w.hair==='red')
  })
  if (g.phase==='over' || g.phase==='ending') c.drawImage(gameOver,6,65,78,59)
  c.restore()
  // 02BBh paints over the saved VGA rectangle, even across a side wall.
  if (g.phase==='hit') {
    const w=g.walkers[g.victim], image=impacts[g.splash]
    const width=image.width/4, height=image.height/4
    c.drawImage(image,115+w.x+2-Math.floor(width/2),Math.max(0,w.y+4-Math.floor(height/2)),width,height)
  }
}
// Colour the original two-tone font once for the three fixed panel labels.
const labels=document.createElement('canvas')
labels.width=156; labels.height=104
const gauge=document.createElement('canvas')
gauge.width=16; gauge.height=408
export async function prepare() {
  await ready
  const c=labels.getContext('2d')!
  c.setTransform(4,0,0,4,0,0)
  for (const [i,line] of ['Score :','Lines :','Level :'].entries()) print(c,line,0,9*i)
  const data=c.getImageData(0,0,labels.width,labels.height)
  for (let i=0;i<data.data.length;i+=4) data.data[i+2]=Math.min(85,data.data[i+2])
  c.putImageData(data,0,0)
  // Retain the fingers in the foreground as the red column rises behind them.
  const glass=gauge.getContext('2d')!
  glass.drawImage(mural,44,40,16,408,0,0,16,408)
  const strip=glass.getImageData(0,0,16,408)
  for (let i=0;i<strip.data.length;i+=4) {
    const darkest=Math.max(strip.data[i],strip.data[i+1],strip.data[i+2])
    strip.data[i+3]=Math.max(0,255-darkest*4)
    strip.data[i]=255; strip.data[i+1]=0; strip.data[i+2]=0
  }
  glass.putImageData(strip,0,0)
}
