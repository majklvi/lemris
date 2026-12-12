import samplesUrl from './assets/effects.bin?url'
import { sampleLengths, sampleRate, type Game } from './game'

export class AudioPlayer {
  private context?: AudioContext
  private buffers: AudioBuffer[] = []
  private active: Game['effect'] = null
  private source?: AudioBufferSourceNode
  private load?: Promise<void>

  unlock() {
    if (!window.AudioContext) return
    this.context ??= new AudioContext()
    void this.context.resume().catch(()=>{})
    this.load ??= this.prepare(this.context).catch(()=>{ this.load = undefined })
  }
  private async prepare(context: AudioContext) {
    const response = await fetch(samplesUrl)
    if (!response.ok) throw new Error('PCM')
    const bytes = new Uint8Array(await response.arrayBuffer())
    let offset = 0
    this.buffers = sampleLengths.map(length => {
      const buffer = context.createBuffer(1,length,sampleRate)
      const channel = buffer.getChannelData(0)
      for (let i=0;i<length;i++) channel[i] = (bytes[offset+i]-128)/128 * .32
      offset += length
      return buffer
    })
  }
  sync(effect: Game['effect']) {
    if (this.active === effect) return
    if (this.source) { this.source.stop(); this.source.disconnect(); this.source=undefined }
    this.active = null
    if (!effect || !this.buffers.length || this.context?.state !== 'running') return
    const node = this.context.createBufferSource()
    node.buffer = this.buffers[effect.sample]
    node.connect(this.context.destination)
    node.start(0,Math.min(node.buffer.duration,effect.elapsed/1000))
    this.source = node
    this.active = effect
  }
}
