import {
  waitForEvenAppBridge,
  TextContainerProperty,
  TextContainerUpgrade,
  CreateStartUpPageContainer,
  OsEventTypeList,
} from '@evenrealities/even_hub_sdk'

/* ======================= Tunables ======================= */

const MAX_CHARS = 38 // line width used for clipping/wrapping (tune after seeing it on hardware)
const PROGRESS_REFRESH_MS = 5000 // media progress bar redraw interval (each redraw is a Bluetooth write)
const SCROLL_DEBOUNCE_MS = 250
const TOAST_ENABLED = true // pop up new messages for a few seconds, like native notifications
const TOAST_MS = 6000
const DETAIL_LINES = 5 // body lines shown when a notification is opened
const ROWS_PER_SCREEN = 3 // inbox rows (2 lines each) shown at once
const STORAGE_KEY = 'bridgeUrl'

/*
 * Gestures (G2 temples and R1 ring):
 *   MEDIA page   tap = play/pause   swipe up/down = next/prev   hold = volume mode   2x tap = Inbox
 *   INBOX list   tap = open         swipe up/down = move        hold = dismiss       2x tap = Media
 *   INBOX detail tap = back         swipe up/down = prev/next   hold = dismiss       2x tap = Media
 *   Bottom rows of the inbox list: "[ Clear all ]" and "[ Exit app ]" (tap to run).
 *   A popup is showing: tap = open that message, any other gesture closes it first.
 */

/* ======================= Types ======================= */

interface MediaState {
  type: 'state'
  active: boolean
  app?: string
  title?: string
  artist?: string
  playing?: boolean
  state?: string
  positionMs?: number
  durationMs?: number
}
interface Notif {
  id: string
  pkg: string
  app: string
  title: string
  text: string
  lines: string[]
  ts: number
  seen?: boolean
}
type ConnStatus = 'nosetup' | 'connecting' | 'connected' | 'down'
type Page = 'media' | 'inbox'

interface Link {
  onMessage: (m: any) => void
  onStatus: (s: ConnStatus) => void
  connect(url: string): void
  send(cmd: Record<string, unknown>): void
}

/* ======================= Bridge link (WebSocket) ======================= */

class BridgeLink implements Link {
  onMessage: (m: any) => void = () => {}
  onStatus: (s: ConnStatus) => void = () => {}

  private ws: WebSocket | null = null
  private url = ''
  private retryMs = 1000
  private retryTimer: number | undefined
  private lastMsg = 0

  constructor() {
    // Android may drop the socket while suspended: watchdog + reconnect on return.
    window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN && Date.now() - this.lastMsg > 15000) this.ws.close()
    }, 5000)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.url && this.ws?.readyState !== WebSocket.OPEN) {
        this.retryMs = 1000
        this.open()
      }
    })
    window.addEventListener('online', () => this.url && this.open())
  }

  connect(url: string) {
    this.url = url
    this.retryMs = 1000
    this.open()
  }

  private open() {
    window.clearTimeout(this.retryTimer)
    if (this.ws) {
      this.ws.onclose = null
      this.ws.onerror = null
      try { this.ws.close() } catch { /* ignore */ }
    }
    this.onStatus('connecting')
    let ws: WebSocket
    try {
      ws = new WebSocket(this.url)
    } catch {
      this.onStatus('down')
      this.scheduleRetry()
      return
    }
    this.ws = ws
    ws.onopen = () => {
      this.retryMs = 1000
      this.lastMsg = Date.now()
      this.onStatus('connected')
      ws.send(JSON.stringify({ cmd: 'get' }))
      ws.send(JSON.stringify({ cmd: 'notifs' }))
    }
    ws.onmessage = (e) => {
      this.lastMsg = Date.now()
      try {
        const msg = JSON.parse(String(e.data))
        if (msg && typeof msg.type === 'string') this.onMessage(msg)
      } catch { /* ignore malformed frames */ }
    }
    ws.onclose = () => {
      this.onStatus('down')
      this.scheduleRetry()
    }
    ws.onerror = () => { /* onclose follows */ }
  }

  private scheduleRetry() {
    window.clearTimeout(this.retryTimer)
    this.retryTimer = window.setTimeout(() => this.open(), this.retryMs)
    this.retryMs = Math.min(10000, Math.round(this.retryMs * 1.6))
  }

  send(cmd: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(cmd))
  }
}

/* ======================= Mock link (simulator testing: add ?mock=1) ======================= */

class MockLink implements Link {
  onMessage: (m: any) => void = () => {}
  onStatus: (s: ConnStatus) => void = () => {}

  private tracks = [
    { title: 'Example Song One', artist: 'Example Artist', durationMs: 215000 },
    { title: 'A Much Longer Track Title That Needs Clipping To Fit', artist: 'Another Artist', durationMs: 187000 },
    { title: 'Third Song', artist: 'Third Artist', durationMs: 244000 },
  ]
  private i = 0
  private playing = true
  private pos = 0
  private seq = 0
  private notifs: Notif[] = [
    mk('1', 'WhatsApp', 'Alice', ['Alice: are you coming tonight?', 'Alice: let me know by 6']),
    mk('2', 'Gmail', 'Project update', ['Weekly status attached, please review before Friday.']),
    mk('3', 'Messages', 'Mom', ['Call me when you get a chance']),
  ]

  connect() {
    this.onStatus('connected')
    window.setInterval(() => {
      if (this.playing) this.pos += 1000
      if (this.pos >= this.tracks[this.i].durationMs) this.skip(1)
    }, 1000)
    window.setInterval(() => this.pushState(), 5000)
    window.setTimeout(() => this.newNotif(), 10000)
    window.setInterval(() => this.newNotif(), 45000)
    this.pushState()
    this.pushList()
  }

  private newNotif() {
    this.seq++
    const n = mk('n' + this.seq, 'Slack', '#general', [`Dana: new mock message number ${this.seq}`])
    this.notifs.unshift(n)
    this.onMessage({ type: 'notif', item: n })
  }
  private pushList() { this.onMessage({ type: 'notif_list', items: this.notifs }) }
  private skip(d: number) {
    this.i = (this.i + d + this.tracks.length) % this.tracks.length
    this.pos = 0
  }
  private pushState() {
    this.onMessage({
      type: 'state', active: true, app: 'Mock Player', ...this.tracks[this.i],
      playing: this.playing, state: this.playing ? 'playing' : 'paused', positionMs: this.pos,
    })
  }

  send(cmd: Record<string, unknown>) {
    switch (cmd.cmd) {
      case 'toggle': this.playing = !this.playing; break
      case 'next': this.skip(1); break
      case 'prev': this.skip(-1); break
      case 'notifs': this.pushList(); break
      case 'dismiss':
        this.notifs = this.notifs.filter((n) => n.id !== cmd.id)
        this.onMessage({ type: 'notif_removed', id: cmd.id })
        break
      case 'clear': this.notifs = []; this.pushList(); break
    }
    this.pushState()
  }
}

function mk(id: string, app: string, title: string, lines: string[]): Notif {
  return { id, pkg: app.toLowerCase(), app, title, text: lines[lines.length - 1] ?? '', lines, ts: Date.now() }
}

/* ======================= Text helpers ======================= */

// The glasses font probably can't draw emoji, so drop them and tidy whitespace.
const clean = (s: string) =>
  (s ?? '').replace(/[\u{10000}-\u{10FFFF}]/gu, '').replace(/[\u0000-\u0009\u000B-\u001F]/g, '').replace(/[ \t]+/g, ' ').trim()

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 2) + '..' : s)

function wrap(text: string, width: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (word.length > width) {
        if (line) { out.push(line); line = '' }
        for (let i = 0; i < word.length; i += width) out.push(word.slice(i, i + width))
        continue
      }
      const next = line ? line + ' ' + word : word
      if (next.length > width) { out.push(line); line = word } else line = next
    }
    if (line) out.push(line)
  }
  return out
}

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function ago(ts: number): string {
  const m = Math.floor((Date.now() - ts) / 60000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`
}

function bar(pos: number, dur: number, width = 22): string {
  if (dur <= 0 || pos < 0) return '[' + '-'.repeat(width) + ']'
  const filled = Math.min(width, Math.round((pos / dur) * width))
  return '[' + '#'.repeat(filled) + '-'.repeat(width - filled) + ']'
}

/* ======================= App state ======================= */

let status: ConnStatus = 'connecting'
let page: Page = 'media'
let inboxView: 'list' | 'detail' = 'list'
let media: MediaState | null = null
let mediaAt = 0
let volumeMode = false
let notifs: Notif[] = [] // newest first
let selectedKey = 'exit' // 'n:<id>' | 'clear' | 'exit'
let toast: { id: string; until: number } | null = null

type Row = { key: string; kind: 'notif' | 'clear' | 'exit'; n?: Notif }
function rows(): Row[] {
  const r: Row[] = notifs.map((n) => ({ key: 'n:' + n.id, kind: 'notif' as const, n }))
  if (notifs.length) r.push({ key: 'clear', kind: 'clear' })
  r.push({ key: 'exit', kind: 'exit' })
  return r
}
function selIndex(): number {
  const r = rows()
  let i = r.findIndex((x) => x.key === selectedKey)
  if (i < 0) { i = 0; selectedKey = r[0].key }
  return i
}
const unread = () => notifs.filter((n) => !n.seen).length
const selectedNotif = (): Notif | undefined => rows()[selIndex()]?.n

/* ======================= Rendering ======================= */

const LABEL = { play: 'play/pause' }

function renderMedia(): string {
  if (!media || !media.active) {
    const u = unread()
    return `MEDIA CONTROL${u ? `   [${u} new]` : ''}\n\nNothing playing.\nStart something on your phone.\n\n2x tap: inbox`
  }
  const dur = media.durationMs ?? 0
  let pos = media.positionMs ?? -1
  if (media.playing && pos >= 0) pos += Date.now() - mediaAt
  if (dur > 0 && pos > dur) pos = dur

  const stateLabel = media.playing ? 'PLAYING' : media.state === 'buffering' ? 'BUFFERING' : 'PAUSED'
  const u = unread()
  const header = `${clip(clean(media.app ?? 'Media'), 14)} - ${stateLabel}${volumeMode ? ' [VOL]' : ''}${u ? ` [${u} new]` : ''}`
  const time = pos < 0 ? '' : dur > 0 ? ` ${fmt(pos)}/${fmt(dur)}` : ` ${fmt(pos)}`
  const hint = volumeMode
    ? `tap ${LABEL.play}  up vol+  dn vol-\nhold: back to tracks`
    : `tap ${LABEL.play}  up next  dn prev\n2x inbox  hold volume`
  return [
    header,
    '',
    clip(clean(media.title || '(unknown title)'), MAX_CHARS),
    clip(clean(media.artist || ''), MAX_CHARS),
    '',
    bar(pos, dur) + time,
    '',
    hint,
  ].join('\n')
}

function renderList(): string {
  const r = rows()
  const idx = selIndex()
  const start = Math.max(0, Math.min(idx - 1, r.length - ROWS_PER_SCREEN))
  const out = [`INBOX ${unread()} new / ${notifs.length}`]
  for (const row of r.slice(start, start + ROWS_PER_SCREEN)) {
    const mark = row.key === selectedKey ? '> ' : '  '
    if (row.kind === 'notif' && row.n) {
      const n = row.n
      const who = clean(n.title)
      out.push(mark + clip(`${clean(n.app)}${who ? ': ' + who : ''}${n.seen ? '' : ' *'}`, MAX_CHARS - 2))
      out.push('   ' + clip(clean(n.text), MAX_CHARS - 3))
    } else {
      out.push(mark + (row.kind === 'clear' ? '[ Clear all ]' : '[ Exit app ]'))
      out.push('')
    }
  }
  out.push('tap open  up/dn move  2x media')
  return out.join('\n')
}

function renderDetail(n: Notif): string {
  const body = wrap(clean((n.lines.length ? n.lines : [n.text]).join('\n')), MAX_CHARS)
  const shown = body.slice(0, DETAIL_LINES)
  if (body.length > DETAIL_LINES) shown[DETAIL_LINES - 1] = clip(shown[DETAIL_LINES - 1], MAX_CHARS - 2) + '..'
  return [
    `${clip(clean(n.app), 20)} - ${ago(n.ts)}`,
    clip(clean(n.title), MAX_CHARS),
    '',
    ...shown,
    '',
    'tap back  up/dn prev/next  hold del',
  ].join('\n')
}

function renderToast(n: Notif): string {
  const body = wrap(clean(n.text || n.lines.join(' ')), MAX_CHARS).slice(0, 4)
  return [`NEW - ${clip(clean(n.app), 24)}`, clip(clean(n.title), MAX_CHARS), '', ...body, '', 'tap: open'].join('\n')
}

function render(): string {
  if (status === 'nosetup') {
    return 'SETUP NEEDED\n\nNo bridge URL/token set.\nRebuild with VITE_BRIDGE_URL\nor paste it on the app\'s\nsettings page on the phone.'
  }
  if (status === 'connecting') return 'MEDIA CONTROL\n\nConnecting to bridge...'
  if (status === 'down') {
    return 'MEDIA CONTROL\n\nBridge not reachable.\nOpen "Even Media Bridge" on\nyour phone, check notification\naccess and the token.'
  }
  if (toast && Date.now() < toast.until) {
    const n = notifs.find((x) => x.id === toast!.id)
    if (n) return renderToast(n)
  }
  if (page === 'media') return renderMedia()
  if (inboxView === 'detail') {
    const n = selectedNotif()
    if (n) return renderDetail(n)
    inboxView = 'list'
  }
  return renderList()
}

/* ======================= Settings / storage ======================= */

const els = {
  status: document.getElementById('status') as HTMLElement,
  url: document.getElementById('url') as HTMLInputElement,
  save: document.getElementById('save') as HTMLButtonElement,
  theme: document.getElementById('theme') as HTMLSelectElement,
  detail: document.getElementById('detail') as HTMLElement,
}

async function main() {
  const bridge = await waitForEvenAppBridge()

  const readStored = async (key: string): Promise<string> => {
    try {
      const v = await bridge.getLocalStorage(key)
      if (v) return String(v)
    } catch { /* fall through */ }
    try { return localStorage.getItem(key) ?? '' } catch { return '' }
  }
  const writeStored = async (key: string, v: string) => {
    try { localStorage.setItem(key, v) } catch { /* ignore */ }
    try { await bridge.setLocalStorage(key, v) } catch { /* ignore */ }
  }

  const mock = new URLSearchParams(location.search).has('mock') || import.meta.env.VITE_MOCK === '1'
  const link: Link = mock ? new MockLink() : new BridgeLink()

  /* ----- glasses page ----- */
  const mainText = new TextContainerProperty({
    xPosition: 0,
    yPosition: 0,
    width: 576,
    height: 288,
    borderWidth: 0,
    borderColor: 5,
    paddingLength: 4,
    containerID: 1,
    containerName: 'main',
    content: render(),
    isEventCapture: 1,
  })
  const result = await bridge.createStartUpPageContainer(
    new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [mainText] }),
  )
  if (result !== 0) console.error('createStartUpPageContainer failed:', result)

  // Serialize + coalesce redraws so we never queue overlapping Bluetooth writes.
  let lastText = render()
  let busy = false
  let dirty = false
  const refresh = async () => {
    if (busy) { dirty = true; return }
    busy = true
    try {
      do {
        dirty = false
        const text = render()
        if (text !== lastText) {
          lastText = text
          await bridge.textContainerUpgrade(
            new TextContainerUpgrade({ containerID: 1, containerName: 'main', content: text }),
          )
        }
      } while (dirty)
    } finally {
      busy = false
    }
  }

  const setPhoneStatus = () => {
    const [level, head, detail] =
      status === 'connected'
        ? ['ok', 'Connected. Everything is working.', `${notifs.length} notification(s) in your inbox. Look at your glasses.`]
        : status === 'connecting'
          ? ['warn', 'Connecting...', 'This should only take a moment.']
          : status === 'nosetup'
            ? ['bad', 'One step left', 'Paste your connection address below and tap Save.']
            : ['bad', "Can't reach the bridge",
               'Open the Even Media Bridge app on this phone and make sure its checklist is green. Then check the address below is the one it shows.']
    els.status.textContent = head
    els.status.dataset.level = level
    els.detail.textContent = detail
  }

  /* ----- incoming data ----- */
  const sameContent = (a: Notif, b: Notif) =>
    a.title === b.title && a.text === b.text && a.lines.join('\n') === b.lines.join('\n')

  const normalize = (raw: any): Notif => ({
    id: String(raw.id),
    pkg: String(raw.pkg ?? ''),
    app: String(raw.app ?? raw.pkg ?? 'App'),
    title: String(raw.title ?? ''),
    text: String(raw.text ?? ''),
    lines: Array.isArray(raw.lines) ? raw.lines.map(String) : [],
    ts: Number(raw.ts) || Date.now(),
  })

  const removeNotif = (id: string) => {
    const before = rows()
    const i = before.findIndex((r) => r.key === 'n:' + id)
    notifs = notifs.filter((n) => n.id !== id)
    if (selectedKey === 'n:' + id) {
      const after = rows()
      selectedKey = (after[Math.min(Math.max(i, 0), after.length - 1)] ?? after[0]).key
    }
    if (toast?.id === id) toast = null
  }

  link.onMessage = (m) => {
    switch (m.type) {
      case 'state':
        media = m as MediaState
        mediaAt = Date.now()
        break
      case 'notif_list': {
        const old = new Map(notifs.map((n) => [n.id, n]))
        notifs = (Array.isArray(m.items) ? m.items : []).map((raw: any) => {
          const n = normalize(raw)
          const prev = old.get(n.id)
          n.seen = prev ? sameContent(prev, n) && prev.seen : false
          return n
        })
        break
      }
      case 'notif': {
        const n = normalize(m.item)
        const prev = notifs.find((x) => x.id === n.id)
        if (prev && sameContent(prev, n)) break // an app re-posting identical content: ignore
        notifs = [n, ...notifs.filter((x) => x.id !== n.id)]
        const viewing = page === 'inbox' && inboxView === 'detail' && selectedKey === 'n:' + n.id
        if (TOAST_ENABLED && !viewing) {
          toast = { id: n.id, until: Date.now() + TOAST_MS }
          window.setTimeout(() => void refresh(), TOAST_MS + 100)
        }
        break
      }
      case 'notif_removed':
        removeNotif(String(m.id))
        break
    }
    setPhoneStatus()
    void refresh()
  }
  link.onStatus = (s) => { status = s; setPhoneStatus(); void refresh() }
  window.setInterval(() => void refresh(), PROGRESS_REFRESH_MS)

  /* ----- input ----- */
  const move = (d: number) => {
    const r = rows()
    selectedKey = r[Math.min(Math.max(selIndex() + d, 0), r.length - 1)].key
    const n = selectedNotif()
    if (inboxView === 'detail' && n) n.seen = true
    void refresh()
  }
  const dismissSelected = () => {
    const n = selectedNotif()
    if (!n) return
    link.send({ cmd: 'dismiss', id: n.id })
    removeNotif(n.id)
    inboxView = 'list'
    void refresh()
  }

  const onTap = () => {
    if (page === 'media') { link.send({ cmd: 'toggle' }); return }
    if (inboxView === 'detail') { inboxView = 'list'; void refresh(); return }
    const row = rows()[selIndex()]
    if (row.kind === 'notif' && row.n) { row.n.seen = true; inboxView = 'detail' }
    else if (row.kind === 'clear') { link.send({ cmd: 'clear' }); notifs = []; selectedKey = 'exit' }
    else if (row.kind === 'exit') { void bridge.shutDownPageContainer(1); return } // 1 = system exit-confirmation dialog
    void refresh()
  }
  const onDouble = () => {
    page = page === 'media' ? 'inbox' : 'media'
    if (page === 'inbox') inboxView = 'list'
    void refresh()
  }
  const onSwipe = (up: boolean) => {
    if (page === 'media') {
      link.send({ cmd: volumeMode ? (up ? 'volup' : 'voldown') : up ? 'next' : 'prev' })
    } else {
      move(up ? -1 : 1)
    }
  }
  const onHold = () => {
    if (page === 'media') { volumeMode = !volumeMode; void refresh() } else dismissSelected()
  }

  let lastScroll = 0
  bridge.onEvenHubEvent((event) => {
    // A popup is showing: tap opens it, anything else closes it and then acts normally.
    const te = event.textEvent
    const isTap = !!te && te.containerID === 1 && (te.eventType === OsEventTypeList.CLICK_EVENT || te.eventType === undefined)
    if (toast && Date.now() < toast.until && (isTap || event.textEvent || event.sysEvent)) {
      const t = toast
      toast = null
      if (isTap && notifs.some((n) => n.id === t.id)) {
        selectedKey = 'n:' + t.id
        page = 'inbox'
        inboxView = 'detail'
        const n = selectedNotif()
        if (n) n.seen = true
        void refresh()
        return
      }
      void refresh()
    }

    if (te && te.containerID === 1) {
      switch (te.eventType) {
        case OsEventTypeList.CLICK_EVENT:
        case undefined: // the SDK normalizes 0 to undefined in some cases
          onTap()
          break
        case OsEventTypeList.DOUBLE_CLICK_EVENT:
          onDouble()
          break
        case OsEventTypeList.SCROLL_TOP_EVENT:
        case OsEventTypeList.SCROLL_BOTTOM_EVENT: {
          const now = Date.now()
          if (now - lastScroll < SCROLL_DEBOUNCE_MS) break
          lastScroll = now
          onSwipe(te.eventType === OsEventTypeList.SCROLL_TOP_EVENT)
          break
        }
      }
    }
    // Long press never reaches the capturing container; it arrives on sysEvent.
    if (event.sysEvent?.eventType === OsEventTypeList.LONG_PRESS_EVENT) onHold()
  })

  /* ----- appearance of this settings page ----- */
  const applyTheme = (v: string) => {
    document.documentElement.dataset.theme = v
    els.theme.value = v
  }
  applyTheme((await readStored('theme')) || 'system')
  els.theme.addEventListener('change', async () => {
    applyTheme(els.theme.value)
    await writeStored('theme', els.theme.value)
  })

  /* ----- connect ----- */
  const params = new URLSearchParams(location.search)
  const url = params.get('bridge') || (await readStored(STORAGE_KEY)) || import.meta.env.VITE_BRIDGE_URL || ''
  els.url.value = url

  const start = (u: string) => {
    if (mock) { link.connect(u); return }
    if (!/[?&]token=/.test(u)) { status = 'nosetup'; setPhoneStatus(); void refresh(); return }
    link.connect(u)
  }
  els.save.addEventListener('click', async () => {
    const u = els.url.value.trim()
    await writeStored(STORAGE_KEY, u)
    start(u)
  })
  start(url)
}

main().catch((e) => {
  console.error(e)
  els.status.textContent = 'Failed to start: ' + String(e)
})
