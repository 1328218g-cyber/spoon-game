// 에디냥 PC판 — 에디냥 웹(서버)을 그대로 띄우고, PC에서만 되는 "🎙️ 방송하기"를 더한 프로그램.
//  · 창 1 (에디냥 창): 에디냥 웹 그대로. 로그인/메뉴/데이터는 전부 서버에 있어서 모바일·다른 PC와 똑같이 이어진다.
//  · 창 2 (방송 창): 스푼 웹. 여기서 방송을 켜면 고음질 사운드 엔진(broadcast_inject.js)이 마이크 대신
//    리버브·EQ·컴프레서·배경음악·효과음이 섞인 소리를 넣는다. (짜잔 에디봇 방송하기와 같은 엔진)
//  · 에디냥 창의 🎙️ 방송하기 메뉴 → (preload-app.js) → 여기 IPC → 방송 창 엔진(window.__ediAudio) 순서로 조절된다.
const { app, BrowserWindow, WebContentsView, ipcMain, shell, dialog, desktopCapturer, globalShortcut, Menu, protocol, session, net, clipboard, nativeImage } = require('electron')
const path = require('path')
const fs = require('fs')
const http = require('http')
const crypto = require('crypto')

// 에디냥 서버 주소 — 실행할 때 EDINYANG_SERVER 환경변수로 바꿔서 테스트 서버에도 붙일 수 있다
const SERVER = (process.env.EDINYANG_SERVER || 'https://spoon-game-server.onrender.com').replace(/\/+$/, '')
const SPOON_URL = process.env.EDINYANG_SPOON_URL || 'https://www.spooncast.net/kr' // (테스트용으로만 바꿈)
const SPOON_PARTITION = 'persist:edinyang-spoon' // 방송 창 로그인은 따로 저장 (껐다 켜도 유지)

// 🔊 창을 내리거나(최소화) 다른 창에 가려져도 에디냥 창의 TTS·효과음이 밀렸다가 한꺼번에 나오지 않게 —
//    크롬의 백그라운드 절전(숨은 창 타이머를 1분에 한 번으로 묶기 · 가려진 창 멈추기)을 프로그램 전체에서 끈다.
//    (창마다 준 backgroundThrottling:false 만으로는 윈도우에서 최소화했을 때 계속 묶이는 경우가 있었다)
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,IntensiveWakeUpThrottling')

let appWin = null
let bcastWin = null
let panelWin = null // 방송 창의 🎙️ 버튼으로 여는 방송하기 팝업 창 (서버 /bcpanel)
let dockView = null // 방송 창 왼쪽(스푼 "오디오 설정" 자리)에 고정으로 붙는 방송하기 화면 (서버 /bcpanel)
let bcastCloseOk = false
let engineCode = ''
let buttonCode = '' // 방송 창에 띄우는 🎙️ 방송하기 버튼 (spoon_button.js)
let bcastSettings = null // 마지막으로 받은 사운드 설정 — 방송 창이 새 페이지를 열 때마다 다시 넣는다
let pcWanted = false // PC 소리 켜둔 상태인지 — 방송 창이 페이지를 새로 열면 PC 소리도 다시 켠다
let localPort = 0

const alive = (w) => w && !w.isDestroyed()

if (!app.requestSingleInstanceLock()) { app.quit() }
app.on('second-instance', () => { if (alive(appWin)) { if (appWin.isMinimized()) appWin.restore(); appWin.show(); appWin.focus() } })

function sendToApp(channel, data) {
  if (alive(appWin)) appWin.webContents.send(channel, data)
  // 방송하기 팝업 창에도 상태(녹음·방송 창 열림)는 알려준다 — 단축키는 에디냥 창 한 곳에서만 처리 (두 번 울리지 않게)
  if (alive(panelWin) && channel !== 'bcast:hotkey') panelWin.webContents.send(channel, data)
  if (dockView && !dockView.webContents.isDestroyed() && channel !== 'bcast:hotkey') dockView.webContents.send(channel, data)
}

// ─────────────────────────────────────────────
// 📌 창 크기 고정 — 켜두면 모든 창(에디냥·방송 창·방송하기·메뉴 팝업)이 지금 크기·위치를 기억해요
//   · 내렸다 올려도, 다른 모니터로 옮겨도(더블 모니터) 키워둔 크기 그대로 · 최대화해 둔 창은 최대화 그대로
//   · 프로그램을 껐다 켜도 기억 (사용자 폴더 › edinyang-winlock.json)
//   · 고정 중에 창 가장자리를 끌어서 크기를 바꾸면 고정한 크기로 돌아가요 (바꾸려면 고정을 끄고 바꾼 뒤 다시 켜기)
// ─────────────────────────────────────────────
const winLockFile = () => path.join(app.getPath('userData'), 'edinyang-winlock.json')
let winLock = { on: false, wins: {} }
try { const j = JSON.parse(fs.readFileSync(winLockFile(), 'utf8')); if (j && typeof j === 'object') winLock = { on: !!j.on, wins: (j.wins && typeof j.wins === 'object') ? j.wins : {} } } catch (_) {}
let winLockSaveT = null
function winLockSave() {
  clearTimeout(winLockSaveT)
  winLockSaveT = setTimeout(() => { try { fs.writeFileSync(winLockFile(), JSON.stringify(winLock)) } catch (_) {} }, 400)
}
const lockedWins = new Map() // key -> BrowserWindow
function winOnScreen(b) {
  try {
    const { screen } = require('electron')
    return !!b && b.width >= 200 && b.height >= 150 && screen.getAllDisplays().some((d) => { const a = d.workArea; return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 20 && b.y < a.y + a.height - 80 })
  } catch (_) { return false }
}
// 새 창을 만들 때: 고정이 켜져 있고 기억한 자리가 화면 안이면 그 크기·위치로
function lockedBounds(key, fallback) {
  const s = winLock.on && winLock.wins[key]
  if (s && winOnScreen(s)) return { x: s.x, y: s.y, width: s.width, height: s.height }
  return fallback
}
function winSnap(key, w) {
  if (!alive(w) || w.isMinimized() || w.isFullScreen()) return
  const n = w.getNormalBounds()
  winLock.wins[key] = { x: n.x, y: n.y, width: n.width, height: n.height, max: w.isMaximized() }
  winLockSave()
}
function winApply(key, w) {
  const s = winLock.wins[key]
  if (!winLock.on || !s || !alive(w) || w.isMinimized() || w.isFullScreen()) return
  if (s.max) { if (!w.isMaximized()) w.maximize(); return }
  if (w.isMaximized()) w.unmaximize()
  const b = w.getBounds()
  const pos = winOnScreen({ ...s }) ? { x: s.x, y: s.y } : { x: b.x, y: b.y }
  if (b.width !== s.width || b.height !== s.height || b.x !== pos.x || b.y !== pos.y) w.setBounds({ x: pos.x, y: pos.y, width: s.width, height: s.height })
}
function trackWin(key, w) {
  if (!alive(w)) return
  lockedWins.set(key, w)
  let applying = false
  const apply = () => { if (applying || !alive(w)) return; applying = true; try { winApply(key, w) } finally { setTimeout(() => { applying = false }, 300) } }
  if (winLock.on) {
    if (winLock.wins[key] && winLock.wins[key].max) w.once('ready-to-show', () => apply())
    setTimeout(() => { if (winLock.wins[key]) apply(); else winSnap(key, w) }, 50)
  }
  // 내렸다 올렸을 때 · 최대화 풀었을 때 → 고정한 크기로
  w.on('restore', () => { if (winLock.on) setTimeout(apply, 60) })
  // 작업표시줄에서 다시 눌러 앞으로 올 때도 한 번 더 맞춘다 (restore 신호가 안 오는 경우 대비)
  const recheck = () => {
    if (!winLock.on || applying || !alive(w) || w.isMinimized() || w.isFullScreen()) return // (닫힌 창이면 그만 — 창을 닫을 때 뜨던 오류)
    const s = winLock.wins[key]; if (!s) return
    const b = w.getBounds()
    if (s.max ? !w.isMaximized() : (w.isMaximized() || b.width !== s.width || b.height !== s.height)) apply()
  }
  w.on('show', () => setTimeout(recheck, 60))
  w.on('focus', () => setTimeout(recheck, 60))
  w.on('unmaximize', () => { if (!winLock.on || applying) return; const s = winLock.wins[key]; if (s) { s.max = false; winLockSave() } setTimeout(apply, 60) })
  w.on('maximize', () => { if (!winLock.on || applying) return; const s = winLock.wins[key]; if (s) { s.max = true; winLockSave() } })
  // 옮기면 위치만 새로 기억하고 크기는 고정 (다른 모니터로 옮기다 크기가 바뀌어도 되돌림)
  w.on('moved', () => {
    if (!winLock.on || applying || w.isMinimized() || w.isMaximized() || w.isFullScreen()) return
    const s = winLock.wins[key]; if (!s) return winSnap(key, w)
    const b = w.getBounds()
    s.x = b.x; s.y = b.y; winLockSave()
    if (b.width !== s.width || b.height !== s.height) apply()
  })
  w.on('resized', () => {
    if (!winLock.on || applying || w.isMinimized() || w.isMaximized() || w.isFullScreen()) return
    const s = winLock.wins[key]; if (!s) return winSnap(key, w)
    const b = w.getBounds()
    if (b.width !== s.width || b.height !== s.height) apply()
  })
  w.on('closed', () => { if (lockedWins.get(key) === w) lockedWins.delete(key) })
}
function winLockBroadcast() {
  sendToApp('win:lock', winLock.on)
  if (alive(bcastWin)) bcastWin.webContents.executeJavaScript(`window.__ediWinLock && window.__ediWinLock(${winLock.on ? 'true' : 'false'})`, true).catch(() => {})
}
function setWinLock(on) {
  winLock.on = !!on
  if (winLock.on) for (const [k, w] of lockedWins) winSnap(k, w) // 켜는 순간의 크기·위치를 기억
  winLockSave()
  winLockBroadcast()
  return winLock.on
}
ipcMain.handle('win:lock-get', () => winLock.on)
ipcMain.handle('win:lock-set', (_e, on) => setWinLock(on))
ipcMain.on('win:lock-toggle', () => setWinLock(!winLock.on)) // 방송 창 위쪽 버튼 (preload-spoon 은 send 만)
ipcMain.on('win:lock-ask', () => winLockBroadcast())
app.whenReady().then(() => {
  const { screen } = require('electron')
  // 모니터를 빼거나 해상도·배율이 바뀌면 고정한 크기로 다시 맞춘다 (화면 밖이면 원래 자리에 두고 크기만)
  const re = () => { if (winLock.on) setTimeout(() => { for (const [k, w] of lockedWins) { try { winApply(k, w) } catch (_) {} } }, 400) }
  screen.on('display-removed', re); screen.on('display-added', re); screen.on('display-metrics-changed', re)
})

// ─────────────────────────────────────────────
// 🎵 음악·효과음 파일 → 방송 창이 재생할 수 있는 주소로 (사용자가 고른 파일만, 127.0.0.1 에서만)
// ─────────────────────────────────────────────
const bcastFiles = new Map() // id -> 절대경로
const BCAST_AUDIO_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.webm', '.opus'])
const BCAST_MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.webm': 'audio/webm', '.opus': 'audio/ogg' }

function serveBcastFile(req, res) {
  const id = decodeURIComponent((req.url || '').slice('/bcast-file/'.length).split('?')[0])
  const fp = bcastFiles.get(id)
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' }
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return }
  if (!fp || !fs.existsSync(fp)) { res.writeHead(404, cors); res.end('Not Found'); return }
  const size = fs.statSync(fp).size
  const type = BCAST_MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream'
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '')
  if (m) {
    const start = m[1] ? parseInt(m[1], 10) : 0
    const end = m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1
    if (start >= size || start > end) { res.writeHead(416, { ...cors, 'Content-Range': `bytes */${size}` }); res.end(); return }
    res.writeHead(206, { ...cors, 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 })
    fs.createReadStream(fp, { start, end }).pipe(res)
  } else {
    res.writeHead(200, { ...cors, 'Content-Type': type, 'Content-Length': size })
    fs.createReadStream(fp).pipe(res)
  }
}

// 스푼 웹(https)은 보안 규칙(CSP·사설망 차단) 때문에 http://127.0.0.1 음악 주소를 못 불러온다 → "재생 실패".
// 그래서 방송 창 전용 주소(edinyang-file://f/…)를 따로 만들고, 앱 안에서 로컬 음악 서버로 이어준다 (보안 설정은 그대로).
const FILE_SCHEME = 'edinyang-file'
protocol.registerSchemesAsPrivileged([{ scheme: FILE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: true } }])
function setupFileScheme() {
  session.fromPartition(SPOON_PARTITION).protocol.handle(FILE_SCHEME, (req) => {
    const id = new URL(req.url).pathname.replace(/^\/+/, '')
    return net.fetch(`http://127.0.0.1:${localPort}/bcast-file/${id}`, { method: req.method, headers: req.headers })
  })
}

function startLocalServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      try {
        if ((req.url || '').startsWith('/bcast-file/')) return serveBcastFile(req, res)
        res.writeHead(404); res.end()
      } catch (_) { try { res.writeHead(500); res.end() } catch (__) {} }
    })
    server.listen(0, '127.0.0.1', () => { localPort = server.address().port; resolve() })
  })
}

// ─────────────────────────────────────────────
// 📻 방송 창 (스푼 웹) — 사운드 엔진 주입
// ─────────────────────────────────────────────
// 화면 공유 요청이 오면 화면 대신 "PC 전체 소리(loopback)"를 넘겨준다 (엔진의 🔊 PC 소리 섞기용, 윈도우)
function setupLoopback(ses) {
  try {
    if (!ses || ses.__ediLoopback) return
    ses.__ediLoopback = true
    ses.setDisplayMediaRequestHandler((_req, cb) => {
      desktopCapturer.getSources({ types: ['screen'] })
        .then((src) => cb(src && src[0] ? { video: src[0], audio: 'loopback' } : {}))
        .catch(() => cb({}))
    })
  } catch (e) { console.warn('[방송하기] PC 소리 잡기 설정 실패:', e.message) }
}

// 방송 창이 페이지를 새로 열 때마다 엔진을 넣고, 마지막 설정도 다시 적용
function hookEngine(win) {
  const wc = win.webContents
  wc.on('dom-ready', () => {
    if (!engineCode) return
    wc.executeJavaScript(engineCode, true).then(() => {
      if (bcastSettings) return wc.executeJavaScript(`window.__ediAudio && window.__ediAudio.set(${JSON.stringify(bcastSettings)})`, true)
    }).then(() => {
      if (pcWanted) return wc.executeJavaScript('window.__ediAudio && window.__ediAudio.set({ pcOn: true })', true)
    }).catch(() => {})
    if (buttonCode) wc.executeJavaScript(buttonCode, true).catch(() => {})
  })
}

const bcastBoundsFile = () => path.join(app.getPath('userData'), 'bcast-window.json')
// 📝 스푼 투표·편지함 요청 기록 — 방송 창(스푼 웹)에서 DJ가 스푼 화면의 투표·편지함 버튼을 쓰면, 스푼이 주고받는
//    /play/ 요청(방식·주소·보낸 값·받은 값)을 다운로드 폴더 '에디냥_스푼놀이_기록.json' 에 남긴다
//    (로그인 토큰 같은 헤더는 안 남김) → 이걸 보고 PC에서 투표·편지함 시작/종료 버튼을 붙인다
const spoonWsIds = new Set()
let roomFrames = [], roomFrameTimer = null
function queueRoomFrame(d) {
  roomFrames.push(d); if (roomFrames.length > 500) roomFrames.shift()
  if (!roomFrameTimer) roomFrameTimer = setTimeout(flushRoomFrames, 250)
}
async function flushRoomFrames() {
  roomFrameTimer = null
  if (!roomFrames.length) return
  const frames = roomFrames.splice(0, 200)
  try {
    const token = await appDjToken(); if (!token) return
    await net.fetch(SERVER + '/session/pc-relay/events', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ frames }) })
  } catch (_) {}
  if (roomFrames.length) roomFrameTimer = setTimeout(flushRoomFrames, 250)
}
function recordPlayRequests(win) {
  const dbg = win.webContents.debugger
  const reqs = new Map()
  const file = () => path.join(app.getPath('downloads'), '에디냥_스푼놀이_기록.json')
  const save = (entry) => {
    try {
      let log = []; try { log = JSON.parse(fs.readFileSync(file(), 'utf-8')) } catch (_) {}
      log.push(entry); fs.writeFileSync(file(), JSON.stringify(log.slice(-200), null, 1), 'utf-8')
    } catch (_) {}
  }
  const attach = () => { try { if (!dbg.isAttached()) { dbg.attach('1.3'); dbg.sendCommand('Network.enable').catch(() => {}) } } catch (_) {} }
  win.webContents.on('did-start-loading', attach)
  attach()
  dbg.on('message', async (_e, method, p) => {
    try {
      // 📻 내 DJ 계정 모드 — 방송 창이 받은 스푼 방 소식(웹소켓)을 서버로 넘겨줘서, 에디냥 봇이 방에 안 들어가도 되게
      if (method === 'Network.webSocketCreated') { if (/^wss:\/\/kr-wala\.spooncast\.net\/ws/.test(String(p.url || ''))) spoonWsIds.add(p.requestId); return }
      if (method === 'Network.webSocketClosed') { spoonWsIds.delete(p.requestId); return }
      if (method === 'Network.webSocketFrameReceived') {
        if (botAcctMode === 'dj' && spoonWsIds.has(p.requestId)) { const d = String((p.response && p.response.payloadData) || ''); if (d.includes('"MESSAGE"')) queueRoomFrame(d) }
        return
      }
      if (method === 'Network.requestWillBeSent') {
        const u = String(p.request && p.request.url || '')
        if (!/^https:\/\/kr-api\.spooncast\.net\/play\//.test(u) || p.request.method === 'OPTIONS') return
        reqs.set(p.requestId, { at: new Date().toISOString(), method: p.request.method, url: u, body: p.request.postData || null })
      } else if (method === 'Network.responseReceived') {
        const r = reqs.get(p.requestId); if (r) r.status = p.response && p.response.status
      } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
        const r = reqs.get(p.requestId); if (!r) return
        reqs.delete(p.requestId)
        if (method === 'Network.loadingFinished') { try { const b = await dbg.sendCommand('Network.getResponseBody', { requestId: p.requestId }); r.response = String(b.body || '').slice(0, 4000) } catch (_) {} }
        else r.error = p.errorText
        if (r.method === 'GET' && /\/messages\/|\/my\/|\/current\//.test(r.url) && r.status === 200) return // 자주 오는 목록 조회는 빼고
        save(r)
      }
    } catch (_) {}
  })
}
function openBroadcastWin() {
  if (alive(bcastWin)) {
    if (bcastWin.isMinimized()) bcastWin.restore()
    bcastWin.show(); bcastWin.focus()
    return
  }
  // 크기·위치: 마지막으로 쓰던 그대로, 처음이면 스푼 방송 화면(왼쪽 방송하기 · 가운데 방송 · 오른쪽 청취자)이 다 보이게 넓게
  const { screen } = require('electron')
  const wa = screen.getPrimaryDisplay().workArea
  let bnd = null
  try { bnd = JSON.parse(fs.readFileSync(bcastBoundsFile(), 'utf8')) } catch (_) {}
  const onScreen = bnd && screen.getAllDisplays().some((d) => { const a = d.workArea; return bnd.x < a.x + a.width - 80 && bnd.x + bnd.width > a.x + 80 && bnd.y >= a.y - 20 && bnd.y < a.y + a.height - 80 })
  if (!onScreen || !(bnd.width >= 400) || !(bnd.height >= 300)) {
    const width = Math.min(1360, wa.width), height = wa.height
    bnd = { width, height, x: wa.x + Math.max(0, Math.round((wa.width - width) / 2)), y: wa.y }
  }
  bnd = lockedBounds('bcast', bnd) // 📌 창 크기 고정이 켜져 있으면 고정한 크기·위치로
  bcastWin = new BrowserWindow({
    width: bnd.width, height: bnd.height, x: bnd.x, y: bnd.y,
    title: '📻 에디냥 방송 창',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      partition: SPOON_PARTITION,
      preload: path.join(__dirname, 'preload-spoon.js'),
      contextIsolation: false, // 엔진이 스푼 웹과 같은 window 를 써야 마이크 요청을 가로챌 수 있다
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false, // 창을 내려놔도 소리 처리가 느려지지 않게
    },
  })
  bcastWin.setMenuBarVisibility(false)
  trackWin('bcast', bcastWin)
  hookEngine(bcastWin)
  setupLoopback(bcastWin.webContents.session)
  try { recordPlayRequests(bcastWin) } catch (_) {}
  hkAttach(bcastWin.webContents)
  bcastWin.loadURL(SPOON_URL)
  bcastWin.on('page-title-updated', (e) => { e.preventDefault() })
  // 🩺 방송 창이 하얗게 멈출 때 원인 기록 (다운로드 › 에디냥_방송창_오류.txt)
  //    · 스푼 화면 오류(콘솔 빨간 글씨) · 방송 창 자체가 죽은 경우(render-process-gone) 둘 다 남겨요
  const bcastErrLog = (line) => {
    try {
      const f = path.join(app.getPath('downloads'), '에디냥_방송창_오류.txt')
      let old = ''; try { old = fs.readFileSync(f, 'utf-8') } catch (_) {}
      fs.writeFileSync(f, (old + `[${new Date().toLocaleString('ko-KR')}] ${line}\n`).slice(-60000), 'utf-8')
    } catch (_) {}
  }
  bcastWin.webContents.on('console-message', (e, level, message, line, sourceId) => {
    const lv = typeof level === 'number' ? level : (e && e.level === 'error' ? 3 : 0)
    const msg = typeof message === 'string' ? message : (e && e.message) || ''
    if (lv >= 3) bcastErrLog(`스푼 화면 오류: ${String(msg).slice(0, 2000)} (${sourceId || (e && e.sourceId) || ''}:${line || (e && e.lineNumber) || ''})`)
  })
  bcastWin.webContents.on('render-process-gone', async (e, d) => {
    bcastErrLog(`방송 창이 멈췄어요: ${d && d.reason} (코드 ${d && d.exitCode})`)
    if (!alive(bcastWin)) return
    const { response } = await dialog.showMessageBox(bcastWin, { type: 'warning', buttons: ['다시 불러오기', '그대로 두기'], defaultId: 0, cancelId: 1, message: `방송 창이 멈췄어요 (${d && d.reason}).\n다시 불러올까요? 원인은 다운로드 › 에디냥_방송창_오류.txt 에 남겼어요.`, noLink: true })
    if (response === 0 && alive(bcastWin)) bcastWin.webContents.reload()
  })
  // 스푼 웹 안에서 새 창으로 여는 링크는 같은 창에서 (스푼 외 주소는 기본 브라우저로)
  // 스푼 로그인(카카오·구글·네이버·애플 등)은 작은 팝업 창을 열어서 진행하고, 끝나면 팝업이 스스로 닫힌다.
  // ⚠️ 예전엔 이 팝업 주소를 방송 창 자체에 열어서, 로그인이 끝나 팝업이 닫힐 때 방송 창까지 닫혀버렸다.
  // → 짜잔 에디봇처럼 팝업은 같은 로그인 저장소(partition)를 쓰는 별도 창으로 그대로 열어준다.
  bcastWin.webContents.setWindowOpenHandler(() => ({
    action: 'allow',
    overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 520, height: 720, icon: path.join(__dirname, 'build', 'icon.png') },
  }))
  // 방송 중에 실수로 닫지 않게 확인
  bcastWin.on('close', (e) => {
    try { if (!bcastWin.isMinimized() && !bcastWin.isMaximized() && !bcastWin.isFullScreen()) fs.writeFileSync(bcastBoundsFile(), JSON.stringify(bcastWin.getBounds())) } catch (_) {}
    if (app.__quitting || bcastCloseOk) return
    e.preventDefault()
    const w = bcastWin
    const really = () => { bcastCloseOk = true; try { w.close() } catch (_) {} bcastCloseOk = false }
    w.webContents.executeJavaScript('window.__ediAudio ? window.__ediAudio.status() : null', true).then(async (st) => {
      if (!st || !st.active) return really()
      const { response } = await dialog.showMessageBox(w, { type: 'warning', buttons: ['계속 방송', '창 닫기'], defaultId: 0, cancelId: 0, message: '방송 중이에요. 방송 창을 닫으면 방송 소리가 끊겨요.', noLink: true })
      if (response === 1) really()
    }).catch(really)
  })
  bcastWin.on('closed', () => { destroyDock(); bcastWin = null; sendToApp('bcast:win', false) })
  sendToApp('bcast:win', true)
}

// ─────────────────────────────────────────────
// 🎙️ 에디냥 창 ↔ 방송 창 엔진 연결 (짜잔 에디봇 bcast:* 와 같은 약속)
// ─────────────────────────────────────────────
const ALLOWED = new Set(['get', 'set', 'status', 'levels', 'devices', 'test', 'playBgm', 'stopBgm', 'playPad', 'bgmPause', 'bgmFade', 'playSfx', 'recStart', 'recStop', 'outro'])

async function callIn(win, fn, arg) {
  const wc = win.webContents
  await wc.executeJavaScript(engineCode, true).catch(() => {}) // 아직 안 들어갔으면 넣기 (이미 있으면 그냥 지나감)
  return wc.executeJavaScript(`(async () => { const A = window.__ediAudio; if (!A) return { __err: '방송 창 준비 중이에요' }; try { return await A[${JSON.stringify(fn)}](${JSON.stringify(arg === undefined ? null : arg)}); } catch (e) { return { __err: String((e && (e.message || e.name)) || e || '재생 실패') }; } })()`, true)
}

ipcMain.handle('app:version', () => app.getVersion())

ipcMain.handle('bcast:call', async (_e, fn, arg) => {
  if (!ALLOWED.has(fn)) return { ok: false, error: '알 수 없는 요청' }
  try {
    if (fn === 'set') {
      const a = (arg && typeof arg === 'object') ? { ...arg } : {}
      const pcOn = a.pcOn; delete a.pcOn
      bcastSettings = { ...(bcastSettings || {}), ...a }
      if (pcOn !== undefined) pcWanted = !!pcOn
      if (!alive(bcastWin)) return { ok: true, result: null } // 창을 열면 그때 적용된다
      let last = await callIn(bcastWin, 'set', a).catch(() => null)
      if (pcOn !== undefined) last = await callIn(bcastWin, 'set', { pcOn: !!pcOn }).catch(() => last)
      return { ok: true, result: last }
    }
    if (!alive(bcastWin)) return { ok: false, error: '방송 창을 먼저 열어주세요' }
    const r = await callIn(bcastWin, fn, arg)
    if (r && r.__err) return { ok: false, error: r.__err }
    return { ok: true, result: r, win: 'dj' }
  } catch (e) { return { ok: false, error: e.message } }
})

ipcMain.handle('bcast:open-win', () => { openBroadcastWin(); return { ok: true } })

ipcMain.handle('bcast:file-url', (_e, filePath) => {
  try {
    const fp = path.resolve(String(filePath || ''))
    if (!BCAST_AUDIO_EXT.has(path.extname(fp).toLowerCase()) || !fs.existsSync(fp)) return { ok: false, error: '음악 파일(mp3·wav·ogg·m4a 등)만 쓸 수 있어요.' }
    const id = crypto.createHash('sha1').update(fp).digest('hex').slice(0, 16) + path.extname(fp).toLowerCase()
    bcastFiles.set(id, fp)
    return { ok: true, url: `${FILE_SCHEME}://f/${encodeURIComponent(id)}`, name: path.basename(fp) }
  } catch (e) { return { ok: false, error: e.message } }
})

// ⏺️ 방송 녹음 — 방송 창에서 5초마다 보내는 조각을 다운로드\에디냥 방송녹음 폴더에 이어 붙여 저장
const recDir = () => path.join(app.getPath('downloads'), '에디냥 방송녹음')
const recFiles = new Map() // id -> { fd, file }
const pad2 = (n) => String(n).padStart(2, '0')
// 🎙️ 방송 창의 "방송하기" 버튼 → 방송 창 위에 방송하기 팝업 창을 띄운다 (에디냥 창은 그대로 두고)
function openPanelWin() {
  if (alive(panelWin)) { if (panelWin.isMinimized()) panelWin.restore(); panelWin.show(); panelWin.focus(); return }
  const { screen } = require('electron')
  const wa = screen.getPrimaryDisplay().workAreaSize
  const b = alive(bcastWin) ? bcastWin.getBounds() : { x: 40, y: 0, width: 520 }
  const width = Math.min(680, wa.width), height = Math.min(860, wa.height)
  // 방송 창 오른쪽 옆에 붙여서 띄우고, 자리가 없으면 화면 오른쪽 끝
  const x = Math.min(b.x + b.width + 8, Math.max(0, wa.width - width)), y = Math.max(0, b.y)
  const pb = lockedBounds('panel', { width, height, x, y }) // 📌 창 크기 고정
  panelWin = new BrowserWindow({
    width: pb.width, height: pb.height, x: pb.x, y: pb.y, title: '🎙️ 에디냥 방송하기',
    parent: alive(bcastWin) ? bcastWin : undefined, // 방송 창보다 항상 위에
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload-app.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  })
  panelWin.setMenuBarVisibility(false)
  trackWin('panel', panelWin)
  panelWin.loadURL(SERVER + '/bcpanel')
  panelWin.on('page-title-updated', (e) => { e.preventDefault() })
  panelWin.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
  panelWin.on('closed', () => { panelWin = null })
}
// 📌 방송 창 왼쪽 고정 화면 — 스푼 "오디오 설정" 칸 자리(spoon_button.js 가 알려줌)에 방송하기 화면을 겹쳐 띄운다
function destroyDock() {
  if (!dockView) return
  try { if (alive(bcastWin)) bcastWin.contentView.removeChildView(dockView) } catch (_) {}
  try { if (!dockView.webContents.isDestroyed()) dockView.webContents.close() } catch (_) {}
  dockView = null
}
ipcMain.on('bcast:slot', (e, rect) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  if (!rect || !(rect.w > 0) || !(rect.h > 0)) { if (dockView) dockView.setVisible(false); return }
  if (!dockView) {
    dockView = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-app.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
    dockView.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
    dockView.webContents.loadURL(SERVER + '/bcpanel?dock=1')
    hkAttach(dockView.webContents)
    bcastWin.contentView.addChildView(dockView)
  }
  const z = bcastWin.webContents.getZoomFactor() || 1
  dockView.setBounds({ x: Math.round(rect.x * z), y: Math.round(rect.y * z), width: Math.round(rect.w * z), height: Math.round(rect.h * z) })
  dockView.setVisible(true)
})

ipcMain.on('bcast:show-panel', (e) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  openPanelWin()
})
// 🐱 방송 창 위쪽 에디냥 메뉴 바로가기 (spoon_button.js)
//  · ＋ 를 누르면 에디냥 창의 메뉴 목록(사이드바에 보이는 것)을 넘겨준다
//  · 바로가기를 누르면 그 메뉴만 보이는 팝업 창을 연다 (메뉴마다 창 하나, 이미 열려 있으면 앞으로)
ipcMain.on('bcast:menus', async (e) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  let list = []
  try {
    if (alive(appWin)) {
      list = await appWin.webContents.executeJavaScript(`(() => {
        const root = document.getElementById('appRoot'); if (!root || !root.classList.contains('ready')) return []
        return [...document.querySelectorAll('#sidebar .nav-item[data-panel]')]
          .filter((n) => n.dataset.panel !== 'broadcast' && getComputedStyle(n).display !== 'none')
          .map((n) => { const img = n.querySelector('.ic img'); const ic = n.querySelector('.ic'); const lb = n.querySelector('.lbl')
            return { p: n.dataset.panel, l: ((lb || n).textContent || '').trim(), ic: img ? img.src : '', e: !img && ic ? (ic.textContent || '').trim() : '' } })
      })()`, true)
    }
  } catch (_) { list = [] }
  if (alive(bcastWin)) bcastWin.webContents.executeJavaScript(`window.__ediMenus && window.__ediMenus(${JSON.stringify(Array.isArray(list) ? list : [])})`).catch(() => {})
})
// 🎁 선물 이펙트 — 에디냥 창이 선물 소식을 받으면 방송 창(스푼) 가운데에 스푼 원본 애니메이션(lottie)을 띄운다
//  애니메이션 파일은 여기서 받아서 넘겨준다 (스푼 웹 보안 규칙에 막히지 않게) · 플레이어는 vendor/lottie_svg.min.js
let lottieCode = null
const lottieCache = new Map() // url -> json 문자열 (최근 40개)
async function getLottieJson(url) {
  try {
    const u = new URL(String(url || ''))
    if (u.protocol !== 'https:' || !/(^|\.)spooncast\.net$/.test(u.hostname)) return null
    if (lottieCache.has(url)) { const v = lottieCache.get(url); lottieCache.delete(url); lottieCache.set(url, v); return v }
    const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 4000) // 오래 걸리면 기다리지 않고 그림으로
    let r
    try { r = await net.fetch(url, { signal: ac.signal }) } finally { clearTimeout(to) }
    if (!r.ok) return null
    const txt = await r.text()
    if (txt.length > 6 * 1024 * 1024) return null
    JSON.parse(txt) // 올바른 JSON 인지 확인
    lottieCache.set(url, txt)
    if (lottieCache.size > 40) lottieCache.delete(lottieCache.keys().next().value)
    return txt
  } catch (_) { return null }
}
ipcMain.on('bcast:gift', async (e, d) => {
  if (!alive(appWin) || e.sender !== appWin.webContents || !alive(bcastWin) || !d || typeof d !== 'object') return
  const s = (v, n) => String(v == null ? '' : v).slice(0, n)
  const g = { nick: s(d.nick, 60), sticker: s(d.sticker, 80), image: s(d.stickerImage, 500), lottieUrl: s(d.lottieUrl, 500), combo: Math.max(1, Math.min(9999, Number(d.comboCount) || 1)), amount: Math.max(0, Math.min(1e7, Number(d.amount) || 0)) }
  const wc = bcastWin.webContents
  // 애니메이션 준비가 실패해도 선물 그림으로는 꼭 띄운다
  let anim = null
  try {
    if (g.lottieUrl) {
      anim = await getLottieJson(g.lottieUrl)
      if (anim) {
        if (lottieCode == null) { try { lottieCode = fs.readFileSync(path.join(__dirname, 'vendor', 'lottie_svg.min.js'), 'utf-8') } catch (_) { lottieCode = '' } }
        // 스푼 웹이 쓰는 lottie 와 섞이지 않게 따로 담아둔다 (window.__ediLottie)
        if (lottieCode) await wc.executeJavaScript(`if (!window.__ediLottie) { (function () { var module = { exports: {} }, exports = module.exports, define; ${lottieCode}\n; window.__ediLottie = module.exports; })(); } true`, true)
        else anim = null
      }
    }
  } catch (err) { console.warn('[선물 이펙트] 애니메이션 준비 실패:', err && err.message); anim = null }
  try {
    if (!alive(bcastWin)) return
    await wc.executeJavaScript(`window.__ediGiftFx && window.__ediGiftFx(${JSON.stringify(g)}, ${anim || 'null'})`, true)
  } catch (err) { console.warn('[선물 이펙트] 표시 실패:', err && err.message) }
})
// 📸 방송 화면 캡처 — 방송 창 가운데 칸(선물 애니메이션 포함)을 사진으로: 사진\에디냥 캡처 폴더에 저장 + 클립보드에 복사
const captureDir = () => path.join(app.getPath('pictures'), '에디냥 캡처')
// 🎁 방송 창 청취자 목록에서 시청자를 누르면 → 복권 · 룰렛권 바로 지급 (에디냥 "실시간 지급"과 같은 서버 기능을 PC가 대신 호출)
async function ediApi(p, body) {
  const token = await appDjToken()
  if (!token) throw new Error('에디냥 창에 로그인해주세요')
  const r = await net.fetch(SERVER + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) } : { headers: { Authorization: 'Bearer ' + token } })
  return r.json()
}
const toSpoon = (fn, arg) => { try { if (alive(bcastWin)) bcastWin.webContents.executeJavaScript(`window.${fn} && window.${fn}(${JSON.stringify(arg)})`, true).catch(() => {}) } catch (_) {} }
// 접속자 목록(닉네임 → 고유닉)은 60초 동안 기억해서 다시 누를 땐 바로 · 마우스를 올리면 미리 받아둠
let grantMembers = { at: 0, list: [], p: null }
async function grantMembersGet(maxAgeMs) {
  if (Date.now() - grantMembers.at < maxAgeMs) return grantMembers.list
  if (grantMembers.p) return grantMembers.p
  grantMembers.p = (async () => {
    try {
      const d = await ediApi('/live/members')
      if (!d || !d.success) throw new Error((d && d.error) || '접속자 목록을 못 불러왔어요')
      grantMembers = { at: Date.now(), list: d.members || [], p: null }
      return grantMembers.list
    } finally { grantMembers.p = null }
  })()
  return grantMembers.p
}
const findMember = (list, nick) => { const low = nick.toLowerCase(); return list.find((x) => (x.nickname || '') === nick) || list.find((x) => String(x.nickname || '').trim().toLowerCase() === low) }
ipcMain.on('bcast:grant-prefetch', (e) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  grantMembersGet(30000).catch(() => {})
})
ipcMain.on('bcast:grant-menu', async (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  const nick = String((m && m.nick) || '').trim()
  // ① 메뉴는 바로 띄우고 (룰렛 목록은 에디냥 창에 이미 있음)
  let roulettes = []
  try { if (alive(appWin)) roulettes = await appWin.webContents.executeJavaScript("typeof rouletteData!=='undefined'&&rouletteData.list?rouletteData.list.map(r=>r.name||''):[]", true) } catch (_) {}
  let u = Date.now() - grantMembers.at < 60000 ? findMember(grantMembers.list, nick) : null
  toSpoon('__ediGrantMenu', { nick: (u && u.nickname) || nick, tag: (u && u.tag) || '', roulettes })
  if (u && u.tag) return
  // ② 고유닉은 접속자 목록에서 찾아서 이어서 알려줌 — 실패하거나(봇이 막 들어오는 중 등) 목록에 없으면 새로 받아서 최대 3번
  let lastErr = ''
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1500 * i))
    try {
      u = findMember(await grantMembersGet(i ? 0 : 60000), nick)
      if (u && u.tag) return toSpoon('__ediGrantTag', { tag: u.tag })
      lastErr = `'${nick}'님을 지금 접속자에서 못 찾았어요`
    } catch (err) { lastErr = err.message || String(err) }
  }
  toSpoon('__ediGrantTag', { error: lastErr, retry: true })
})
ipcMain.on('bcast:grant', async (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  const tag = String((m && m.tag) || '').trim(), nick = String((m && m.nick) || '').trim()
  const amount = Math.max(1, Math.min(9999, Math.floor(Number(m && m.amount) || 1)))
  try {
    if (!tag) throw new Error('고유닉이 없어요')
    if (m.kind === 'lotto') {
      const d = await ediApi('/activity/grant-lotto', { target: tag, amount, nickname: nick })
      toSpoon('__ediGrantDone', d && d.success ? { ok: true, msg: `복권 ${amount}장 지급 (보유 ${d.lotto}장)` } : { error: (d && d.error) || '실패' })
    } else if (m.kind === 'roulette') {
      const idx = Math.max(1, Math.floor(Number(m.idx) || 1))
      const d = await ediApi('/roulette/history/' + encodeURIComponent(tag) + '/coupon', { idx, delta: amount, nickname: nick })
      toSpoon('__ediGrantDone', d && d.success ? { ok: true, msg: `룰렛${idx} ${amount}장 지급 (보유 ${(d.coupons && d.coupons[idx]) || amount}장)` } : { error: (d && d.error) || '실패' })
    }
  } catch (err) { toSpoon('__ediGrantDone', { error: err.message || String(err) }) }
})

// 📮 편지함 · 📊 투표함 — 공식 에디냥(1번)과 같은 방식
//    · 지금 방송·진행 중인 편지함/투표는 방송 창 DJ 스푼 로그인으로 직접 물어봐요 (GET /play/status/?live_id=)
//      예전엔 에디냥 봇이 방에서 받은 스푼 이벤트로만 알아서, 봇이 늦게 들어왔거나 이벤트를 못 받으면 안 보였어요
//    · 공개 · 종료 · 삭제 · 열기도 스푼 앱과 같은 요청으로
const SP_API = 'https://kr-api.spooncast.net'
const SP_HDR = { Accept: 'application/json', Origin: 'https://www.spooncast.net', Referer: 'https://www.spooncast.net/' }
const COUNT_KEYS = ['count', 'vote_count', 'poll_count', 'votes', 'total_count', 'item_count']
const spFirst = (j) => (j && Array.isArray(j.results) ? j.results[0] : j) || {}
function jwtUid(t) {
  try {
    const p = JSON.parse(Buffer.from(String(t).split('.')[1] || '', 'base64url').toString('utf8'))
    const u = p.sub || p.user_id || p.userId || p.uid || p.id
    return /^\d+$/.test(String(u)) ? String(u) : null
  } catch (_) { return null }
}
async function spRaw(tok, method, url, body) {
  try {
    const form = body instanceof URLSearchParams
    const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 12000)
    const r = await session.fromPartition(SPOON_PARTITION).fetch(url.startsWith('http') ? url : SP_API + url, {
      method, signal: ac.signal,
      headers: { ...SP_HDR, Authorization: 'Bearer ' + tok, 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: body === undefined ? undefined : form ? body.toString() : JSON.stringify(body),
    })
    clearTimeout(to)
    const t = await r.text()
    return { s: r.status, t }
  } catch (e) { return { s: 0, t: '연결 실패 ' + (e && e.message) } }
}
async function spGetJ(tok, url) {
  const r = await spRaw(tok, 'GET', url)
  let j = null; try { j = JSON.parse(r.t) } catch (_) {}
  if (r.s < 200 || r.s >= 300) { const e = new Error((j && (j.detail || j.message)) || (r.s ? '스푼 응답 ' + r.s : r.t)); e.status = r.s; throw e }
  return j || {}
}
function playLog(method, url, body, status, response) { // 다운로드 › 에디냥_스푼놀이_기록.json
  try {
    const f = path.join(app.getPath('downloads'), '에디냥_스푼놀이_기록.json')
    let log = []; try { log = JSON.parse(fs.readFileSync(f, 'utf-8')) } catch (_) {}
    log.push({ at: new Date().toISOString(), from: 'edinyang', method, url, body: body instanceof URLSearchParams ? body.toString() : JSON.stringify(body), status, response: String(response || '').slice(0, 3000) })
    fs.writeFileSync(f, JSON.stringify(log.slice(-200), null, 1), 'utf-8')
  } catch (_) {}
}
// 지금 방송 번호 — 방송 창 DJ 로그인 계정 정보에서 (20초 기억) · 못 찾으면 에디냥 봇이 알고 있는 번호
const playMe = { uid: null, at: 0, liveId: null }
async function playLive(tok, fresh) {
  const uid = jwtUid(tok)
  if (!fresh && uid && playMe.uid === uid && playMe.liveId && Date.now() - playMe.at < 20000) return playMe.liveId
  let liveId = null
  if (uid) {
    try {
      const me = spFirst(await spGetJ(tok, `/users/${uid}/`))
      liveId = me.current_live_id || (me.current_live && (me.current_live.id || me.current_live.live_id)) || null
      if (!liveId && me.tag) {
        try {
          const sj = await spGetJ(tok, `https://kr-gw.spooncast.net/search/user?keyword=${encodeURIComponent(me.tag)}&page_size=20`)
          const m = (sj.results || []).find((u) => String(u.id) === uid)
          liveId = (m && (m.current_live_id || (m.current_live && m.current_live.id))) || null
        } catch (_) {}
      }
    } catch (_) {}
  }
  if (!liveId) { try { const st = await ediApi('/status'); if (st && st.liveId) liveId = st.liveId } catch (_) {} }
  Object.assign(playMe, { uid, at: Date.now(), liveId: liveId ? String(liveId) : null })
  return playMe.liveId
}
async function playStatus(tok, live) {
  try { return spFirst(await spGetJ(tok, `/play/status/?live_id=${encodeURIComponent(live)}`)) } catch (_) { return null }
}
// 진행 중인 편지함/투표 { type, id } — 스푼에 물어보고, 안 되면 에디냥 봇이 받은 이벤트로
async function playNow(tok, live) {
  const st = await playStatus(tok, live)
  if (st) {
    const pc = st.play_content || {}
    return { type: st.in_progress && pc.play_id ? (pc.play_type || null) : null, id: pc.play_id || null, ok: true }
  }
  try {
    const s = await ediApi('/status')
    if (s && s.poll && s.poll.id && !/END|CLOSE|FINISH|DONE/i.test(s.poll.command || '')) return { type: 'poll', id: s.poll.id, ok: false }
    if (s && s.mailbox && s.mailbox.id && !/END|CLOSE|FINISH|DONE/i.test(s.mailbox.command || '')) return { type: 'mailbox', id: s.mailbox.id, ok: false }
  } catch (_) {}
  return { type: null, id: null, ok: false }
}
const withCount = (it) => { const k = COUNT_KEYS.find((x) => typeof it[x] === 'number'); return { ...it, item_order: it.item_order != null ? it.item_order : it.order, count: k ? it[k] : (it.count != null ? it.count : null) } }

ipcMain.on('bcast:mailbox', async (e) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  try {
    const tok = await spoonToken()
    if (!tok) return toSpoon('__ediMailbox', { error: '방송 창에 스푼 로그인이 안 돼 있어요' })
    const live = await playLive(tok)
    if (!live) return toSpoon('__ediMailbox', { error: '지금 방송 중이 아니에요 — 방송을 켠 계정으로 방송 창에 로그인해 주세요' })
    const now = await playNow(tok, live)
    if (now.type !== 'mailbox' || !now.id) return toSpoon('__ediMailbox', { mailbox: null })
    const id = now.id
    let info = {}; try { info = spFirst(await spGetJ(tok, `/play/mailbox/${id}/`)) } catch (_) {}
    const mb = { id, title: info.title || '', count: info.total_count || 0 }
    const messages = []
    try {
      let url = `/play/mailbox/${id}/messages/`
      for (let n = 0; url && n < 20; n++) {
        const j = await spGetJ(tok, url)
        messages.push(...(Array.isArray(j.results) ? j.results : []))
        url = j.next && /^https:\/\/kr-api\.spooncast\.net\//.test(j.next) ? j.next : ''
      }
    } catch (err) { if (!messages.length) return toSpoon('__ediMailbox', { mailbox: mb, error: err.message || String(err) }) }
    let currentId = null
    try { const c = spFirst(await spGetJ(tok, `/play/mailbox/${id}/current/`)); currentId = c && (c.id || c.message_id || c.mailbox_message_id) || null } catch (_) {}
    toSpoon('__ediMailbox', { mailbox: mb, currentId, messages: messages.map((m) => ({ id: m.id, message: m.message || '', created: m.created, is_anonymous: !!m.is_anonymous, nickname: m.is_anonymous ? '' : (m.nickname || ''), profile_url: m.is_anonymous ? '' : (m.profile_url || ''), status: m.status })) })
  } catch (err) { toSpoon('__ediMailbox', { error: err.message || String(err) }) }
})

ipcMain.on('bcast:poll', async (e) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  try {
    const tok = await spoonToken()
    if (!tok) return toSpoon('__ediPoll', { error: '방송 창에 스푼 로그인이 안 돼 있어요' })
    const live = await playLive(tok)
    if (!live) return toSpoon('__ediPoll', { error: '지금 방송 중이 아니에요 — 방송을 켠 계정으로 방송 창에 로그인해 주세요' })
    const now = await playNow(tok, live)
    if (now.type !== 'poll' || !now.id) return toSpoon('__ediPoll', { poll: null })
    let detail = null, error = ''
    try {
      const p = spFirst(await spGetJ(tok, `/play/poll/${now.id}/`))
      detail = { ...p, items: (p.items || p.poll_options || p.options || []).map(withCount) }
    } catch (err) { error = err.message || String(err) }
    toSpoon('__ediPoll', { poll: { id: now.id, title: (detail && detail.title) || '', total: (detail && detail.poll_count) || 0 }, detail, error })
  } catch (err) { toSpoon('__ediPoll', { error: err.message || String(err) }) }
})

// 📦 투표 시작/종료 · 편지함 열기/닫기 · 사연 공개/삭제
let playPref = { poll: -1, mailbox: -1, remove: -1 } // 스푼이 받아준 모양을 기억해서 다음엔 그걸 먼저
ipcMain.on('bcast:play-act', async (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents || !m) return
  const done = (r) => toSpoon('__ediPlayCreated', r)
  const why = (r) => { let x = ''; try { const j = JSON.parse(r.t); x = j.detail || j.message || '' } catch (_) {} return `스푼이 거절했어요 (${r.s}${x ? ' · ' + x : ''})` }
  try {
    const tok = await spoonToken(); if (!tok) return done({ error: '방송 창에 스푼 로그인이 안 돼 있어요' })
    const id = Number(m.id) || m.id, msgId = Number(m.msgId) || m.msgId
    const one = async (method, url, body, okMsg) => {
      const r = await spRaw(tok, method, url, body); playLog(method, url, body, r.s, r.t)
      return r.s >= 200 && r.s < 300 ? { ok: true, msg: okMsg } : { error: why(r), body: `${method} ${url}\n보낸 값: ${JSON.stringify(body)}\n받은 값: ${r.t.slice(0, 500)}` }
    }
    if (m.act === 'poll-end') return done(await one('PUT', `/play/poll/${id}/`, { command: 'END' }, '투표를 끝냈어요'))
    if (m.act === 'mailbox-end') return done(await one('PUT', `/play/mailbox/${id}/`, { command: 'END' }, '편지함을 닫았어요'))
    if (m.act === 'mailbox-show') {
      if (!msgId) return done({ error: '사연을 골라주세요' })
      return done(await one('PUT', `/play/mailbox/${id}/current/`, { message_id: msgId, is_publish: true }, '사연을 시청자에게 공개했어요'))
    }
    if (m.act === 'mailbox-remove') {
      if (!msgId) return done({ error: '사연을 골라주세요' })
      const M = msgId
      const tries = [[`/play/mailbox/${id}/remove/`, { message_id: M }], [`/play/mailbox/${id}/remove/`, { message_ids: [M] }], [`/play/mailbox/${id}/remove/`, { ids: [M] }], [`/play/mailbox/${id}/remove/`, { id: M }]]
      const order = tries.map((_, i) => i); if (playPref.remove >= 0) { order.splice(order.indexOf(playPref.remove), 1); order.unshift(playPref.remove) }
      const log = []
      for (const i of order) {
        const [u, b] = tries[i]
        const r = await spRaw(tok, 'POST', u, b); playLog('POST', u, b, r.s, r.t)
        log.push(`POST ${u} ${JSON.stringify(b)} → ${r.s} ${r.t.slice(0, 160)}`)
        if (r.s >= 200 && r.s < 300) {
          let gone = false
          try { const all = []; let url = `/play/mailbox/${id}/messages/`; for (let n = 0; url && n < 20; n++) { const j = await spGetJ(tok, url); all.push(...(j.results || [])); url = j.next || '' } gone = !all.some((l) => Number(l.id) === Number(M)) } catch (_) {}
          if (gone) { playPref.remove = i; return done({ ok: true, msg: '사연을 삭제했어요' }) }
          return done({ error: '스푼이 받았는데 사연이 그대로예요', body: log.join('\n') })
        }
      }
      return done({ error: '사연을 못 지웠어요', body: log.join('\n') })
    }
    if (m.act === 'poll-create' || m.act === 'mailbox-create') {
      const T = m.act === 'poll-create' ? 'poll' : 'mailbox'
      const title = String(m.title || '').trim().slice(0, 50)
      const items = (Array.isArray(m.items) ? m.items : []).map((x) => String(x || '').trim().slice(0, 30)).filter(Boolean).slice(0, 5)
      if (!title) return done({ error: T === 'poll' ? '투표 제목을 적어주세요' : '편지함 제목을 적어주세요' })
      if (T === 'poll' && items.length < 2) return done({ error: '선택지를 2개 이상 적어주세요' })
      const live = await playLive(tok, true)
      if (!live) return done({ error: '지금 방송 중이 아니에요 — 방송을 켠 계정으로 방송 창에 로그인해 주세요' })
      const st0 = await playStatus(tok, live)
      if (st0 && st0.in_progress) return done({ error: (st0.play_content || {}).play_type === 'poll' ? '지금 투표가 진행 중이에요 — 먼저 종료해 주세요' : '지금 편지함이 열려 있어요 — 먼저 닫아 주세요' })
      const L = Number(live)
      const tries = T === 'mailbox'
        ? [{ live_id: L, title }, { live_id: String(L), title }, { live: L, title }, { live_id: L, mailbox_title: title }]
        : (() => {
            const fmts = [(n, i) => ({ order: i + 1, name: n }), (n) => n, (n, i) => ({ item_order: i + 1, name: n }), (n) => ({ name: n })]
            const list = []
            for (const tk of ['title', 'poll_title']) for (const k of ['options', 'poll_options', 'items', 'poll_items', 'choices']) for (const f of fmts) list.push({ live_id: L, [tk]: title, [k]: items.map(f) })
            for (const k of ['options', 'items', 'poll_options']) { const u = new URLSearchParams({ live_id: String(L), title }); items.forEach((n) => u.append(k, n)); list.push(u) }
            return list
          })()
      const order = tries.map((_, i) => i); const pf = playPref[T]
      if (pf >= 0 && pf < tries.length) { order.splice(order.indexOf(pf), 1); order.unshift(pf) }
      const log = []
      for (const i of order) {
        const b = tries[i]
        const r = await spRaw(tok, 'POST', `/play/${T}/`, b); playLog('POST', `/play/${T}/`, b, r.s, r.t)
        log.push(`POST /play/${T}/ ${b instanceof URLSearchParams ? '(폼) ' + b.toString() : JSON.stringify(b)} → ${r.s} ${r.t.slice(0, 160)}`)
        if (r.s >= 200 && r.s < 300) {
          const st = await playStatus(tok, live)
          if (st && st.in_progress && (st.play_content || {}).play_type === T) { playPref[T] = i; return done({ ok: true, msg: T === 'poll' ? '투표를 시작했어요' : '편지함을 열었어요' }) }
          break // 받아줬는데 안 열렸으면 더 보내지 않아요
        }
      }
      return done({ error: T === 'poll' ? '투표를 못 열었어요 — 아래 내용을 캡처해서 보내주세요' : '편지함을 못 열었어요 — 아래 내용을 캡처해서 보내주세요', body: log.slice(-6).join('\n') })
    }
  } catch (err) { done({ error: err.message || String(err) }) }
})

// ⚙️ 방송 설정 — 🖼️ 배경 사진 · ✏️ 방제 · 📢 라이브 공지 바꾸기 (공식 에디냥 '사진변경'과 같은 순서)
//    · 방송 창 DJ 스푼 로그인으로 바로 바꿔요 · 다른 칸(태그·방제/공지·배경)은 지금 그대로 두고 그 칸만
//    · 배경 사진은 이 PC 사용자 폴더 › edinyang-bg 에 보관 (최대 30장)
const bgDir = () => path.join(app.getPath('userData'), 'edinyang-bg')
const bgListFile = () => path.join(bgDir(), 'list.json')
function bgLoad() { try { const a = JSON.parse(fs.readFileSync(bgListFile(), 'utf8')); return Array.isArray(a) ? a : [] } catch (_) { return [] } }
function bgSave(a) { try { fs.mkdirSync(bgDir(), { recursive: true }); fs.writeFileSync(bgListFile(), JSON.stringify(a)) } catch (_) {} }
function bgView() { return bgLoad().filter((b) => b.kind !== 'shot').map((b) => ({ id: b.id, name: b.name, thumb: b.thumb, cur: !!b.cur })) }
// 📸 선물 스샷 — 캡처하면 자동으로 들어와요 (최대 10장 · 넘으면 오래된 것부터 이 목록에서만 빠져요 · 사진 폴더 파일은 그대로)
function shotView() { return bgLoad().filter((b) => b.kind === 'shot').reverse().map((b) => ({ id: b.id, name: b.name, thumb: b.thumb, cur: !!b.cur })) }
function shotAdd(img, name) {
  try {
    let im = img; const sz = im.getSize(); if (sz.width > 2000) im = im.resize({ width: 2000, quality: 'best' })
    const list = bgLoad()
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    fs.mkdirSync(bgDir(), { recursive: true })
    fs.writeFileSync(path.join(bgDir(), id + '.jpg'), im.toJPEG(90))
    const thumb = 'data:image/jpeg;base64,' + im.resize({ width: 180, quality: 'good' }).toJPEG(80).toString('base64')
    list.push({ id, name: name || '스샷', thumb, kind: 'shot' })
    const shots = list.filter((b) => b.kind === 'shot')
    const drop = new Set(shots.slice(0, Math.max(0, shots.length - 10)).map((b) => b.id))
    for (const d of drop) { try { fs.unlinkSync(path.join(bgDir(), d + '.jpg')) } catch (_) {} }
    bgSave(list.filter((b) => !drop.has(b.id)))
    toSpoon('__ediBgList', { photos: bgView(), shots: shotView() })
  } catch (_) {}
}
const keepLive = (lv) => { const b = {}; if (lv.title) b.title = lv.title; if (Array.isArray(lv.tags)) b.tags = lv.tags; if (Array.isArray(lv.categories)) b.categories = lv.categories; if (lv.welcome_message != null) b.welcome_message = lv.welcome_message; return b }
async function liveMine(tok) {
  const live = await playLive(tok, true)
  if (!live) { const e = new Error('지금 방송 중이 아니에요 — 방송을 켠 계정으로 방송 창에 로그인해 주세요'); e.noLive = true; throw e }
  let lv = {}; try { lv = spFirst(await spGetJ(tok, `/lives/${live}/`)) } catch (_) {}
  return { live, lv }
}
async function livePut(tok, live, lv, patch) {
  let r = await spRaw(tok, 'PUT', `/lives/${live}/`, { ...keepLive(lv), ...patch })
  if (r.s === 400) r = await spRaw(tok, 'PUT', `/lives/${live}/`, patch) // 다른 칸과 같이 보내서 거절되면 그 칸만
  if (r.s < 200 || r.s >= 300) { let m = ''; try { const j = JSON.parse(r.t); m = j.detail || j.message || '' } catch (_) {} throw new Error(`스푼이 거절했어요 (${r.s}${m ? ' · ' + m : ''})`) }
}
ipcMain.on('bcast:live-info', async (e) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  const out = { photos: bgView(), shots: shotView() }
  try {
    const tok = await spoonToken(); if (!tok) return toSpoon('__ediLiveInfo', { ...out, error: '방송 창에 스푼 로그인이 안 돼 있어요' })
    const { lv } = await liveMine(tok)
    toSpoon('__ediLiveInfo', { ...out, ok: true, title: lv.title || '', notice: lv.welcome_message || '', bg: lv.img_url || '' })
  } catch (err) { toSpoon('__ediLiveInfo', { ...out, error: err.message || String(err) }) }
})
ipcMain.on('bcast:live-field', async (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents || !m) return
  const F = { title: ['방제', 60], welcome_message: ['라이브 공지', 1000] }[m.key]
  if (!F) return
  const done = (r) => toSpoon('__ediLiveDone', { ...r, key: m.key })
  try {
    const value = String(m.value || '').replace(/\r\n/g, '\n').slice(0, F[1])
    if (!value.trim()) return done({ error: `${F[0]}를 적어주세요` })
    const tok = await spoonToken(); if (!tok) return done({ error: '방송 창에 스푼 로그인이 안 돼 있어요' })
    const { live, lv } = await liveMine(tok)
    await livePut(tok, live, lv, { [m.key]: value })
    const short = value.length > 24 ? value.slice(0, 24) + '…' : value
    done({ ok: true, msg: `${F[0]}를 [${short.replace(/\n/g, ' ')}] (으)로 바꿨어요` })
  } catch (err) { done({ error: err.message || String(err) }) }
})
ipcMain.on('bcast:bg-add', (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents || !m) return
  try {
    const mt = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(m.data || ''))
    if (!mt) return toSpoon('__ediBgList', { photos: bgView(), shots: shotView(), error: '사진을 못 읽었어요' })
    let img = nativeImage.createFromBuffer(Buffer.from(mt[1], 'base64'))
    if (img.isEmpty()) return toSpoon('__ediBgList', { photos: bgView(), shots: shotView(), error: '이 사진 형식은 못 써요 (jpg · png 로 해주세요)' })
    const sz = img.getSize(); if (sz.width > 2000) img = img.resize({ width: 2000, quality: 'best' })
    const list = bgLoad()
    if (list.filter((b) => b.kind !== 'shot').length >= 30) return toSpoon('__ediBgList', { photos: bgView(), shots: shotView(), error: '사진은 30장까지 보관돼요 — 안 쓰는 사진을 지워 주세요' })
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    fs.mkdirSync(bgDir(), { recursive: true })
    fs.writeFileSync(path.join(bgDir(), id + '.jpg'), img.toJPEG(90))
    const thumb = 'data:image/jpeg;base64,' + img.resize({ width: 180, quality: 'good' }).toJPEG(80).toString('base64')
    list.push({ id, name: String(m.name || '사진').replace(/\.[a-z0-9]+$/i, '').slice(0, 30) || '사진', thumb })
    bgSave(list)
    toSpoon('__ediBgList', { photos: bgView(), shots: shotView() })
  } catch (err) { toSpoon('__ediBgList', { photos: bgView(), shots: shotView(), error: err.message || String(err) }) }
})
ipcMain.on('bcast:bg-del', (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents || !m) return
  const id = String(m.id || ''); if (!/^[a-z0-9]{4,30}$/.test(id)) return
  bgSave(bgLoad().filter((b) => b.id !== id))
  try { fs.unlinkSync(path.join(bgDir(), id + '.jpg')) } catch (_) {}
  toSpoon('__ediBgList', { photos: bgView(), shots: shotView() })
})
ipcMain.on('bcast:bg-apply', async (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents || !m) return
  const done = (r) => toSpoon('__ediLiveDone', { ...r, key: 'bg', photos: bgView(), shots: shotView() })
  try {
    const id = String(m.id || ''); const list = bgLoad(); const it = list.find((b) => b.id === id)
    if (!it) return done({ error: '없는 사진이에요' })
    let buf; try { buf = fs.readFileSync(path.join(bgDir(), id + '.jpg')) } catch (_) { return done({ error: '사진 파일이 없어요 — 다시 넣어 주세요' }) }
    const tok = await spoonToken(); if (!tok) return done({ error: '방송 창에 스푼 로그인이 안 돼 있어요' })
    const { live, lv } = await liveMine(tok)
    const urls = spFirst(await spGetJ(tok, '/commons/live/url/'))
    const up = urls.image || urls.img || null
    if (!up || !up.url || !up.key) return done({ error: '스푼이 사진 올릴 자리를 안 줬어요' })
    const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 30000)
    const put = await net.fetch(up.url, { method: 'PUT', headers: { 'Content-Type': up.content_type || 'image/jpeg' }, body: buf, signal: ac.signal }); clearTimeout(to)
    if (!put.ok) return done({ error: `사진 올리기 실패 (${put.status})` })
    await livePut(tok, live, lv, { img_key: up.key })
    list.forEach((b) => { b.cur = b.id === id }); bgSave(list)
    done({ ok: true, msg: `방송 배경을 [${it.name}] (으)로 바꿨어요`, photos: bgView(), shots: shotView() })
  } catch (err) { done({ error: err.message || String(err) }) }
})

ipcMain.on('bcast:capture', async (e, r) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  const wc = bcastWin.webContents
  const done = (res) => wc.executeJavaScript(`window.__ediCaptured && window.__ediCaptured(${JSON.stringify(res)})`).catch(() => {})
  try {
    const z = wc.getZoomFactor() || 1
    const num = (v) => Math.max(0, Math.round((Number(v) || 0) * z))
    const rect = r && r.w > 20 && r.h > 20 ? { x: num(r.x), y: num(r.y), width: num(r.w), height: num(r.h) } : undefined
    let img = await wc.capturePage(rect)
    if (img.isEmpty()) throw new Error('화면을 못 찍었어요')
    // 📐 캡처 비율을 골랐으면 (⚙️ 설정 탭) 가로 1080 으로 맞춰서 저장 — 비율은 방송 창에서 잘라서 보내줘요
    const outW = Math.floor(Number(r && r.outW) || 0)
    if (outW >= 200 && outW <= 4000) { const sz = img.getSize(); if (sz.width && sz.width !== outW) img = img.resize({ width: outW, height: Math.round(sz.height * outW / sz.width), quality: 'best' }) }
    fs.mkdirSync(captureDir(), { recursive: true })
    const d = new Date(), p2 = (n) => String(n).padStart(2, '0')
    const file = path.join(captureDir(), `에디냥_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}_${String(d.getMilliseconds()).padStart(3, '0')}.png`)
    fs.writeFileSync(file, img.toPNG())
    { const d2 = new Date(); shotAdd(img, `스샷 ${d2.getMonth() + 1}/${d2.getDate()} ${p2(d2.getHours())}:${p2(d2.getMinutes())}`) }
    try { clipboard.writeImage(img) } catch (_) {}
    done({ ok: true, file: path.basename(file) })
  } catch (err) { done({ ok: false, error: (err && err.message) || String(err) }) }
})
ipcMain.on('bcast:capture-folder', (e) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  try { fs.mkdirSync(captureDir(), { recursive: true }); shell.openPath(captureDir()) } catch (_) {}
})
const menuWins = new Map() // 메뉴 이름 -> 팝업 창
ipcMain.on('bcast:open-menu', async (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  const panel = String((m && m.p) || ''), label = String((m && m.l) || panel).slice(0, 40)
  if (!/^[a-z0-9_-]{1,40}$/i.test(panel)) return
  const old = menuWins.get(panel)
  if (alive(old)) { if (old.isMinimized()) old.restore(); old.show(); old.focus(); return }
  // "자동 로그인 유지"를 안 켜서 에디냥 창에만 로그인 정보가 있는 경우를 위해 같이 넘겨준다
  let auth = {}
  try { if (alive(appWin)) auth = await appWin.webContents.executeJavaScript("({ t: typeof djToken !== 'undefined' ? djToken : '', id: typeof djId !== 'undefined' ? djId : '' })", true) || {} } catch (_) {}
  const { screen } = require('electron')
  const wa = screen.getPrimaryDisplay().workArea
  const b = alive(bcastWin) ? bcastWin.getBounds() : { x: wa.x + 40, y: wa.y, width: 520 }
  const width = Math.min(760, wa.width), height = Math.min(860, wa.height)
  const n = menuWins.size
  const mb = lockedBounds('menu:' + panel, { // 📌 창 크기 고정 — 메뉴마다 따로 기억
    width, height,
    x: Math.round(Math.max(wa.x, Math.min(wa.x + wa.width - width, b.x + 140 + n * 28))),
    y: Math.round(Math.max(wa.y, Math.min(wa.y + wa.height - height, b.y + 70 + n * 28))),
  })
  const w = new BrowserWindow({
    width: mb.width, height: mb.height, x: mb.x, y: mb.y,
    title: `🐱 ${label}`,
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-menu.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      additionalArguments: ['--edi-auth=' + Buffer.from(JSON.stringify({ t: String(auth.t || ''), id: String(auth.id || '') })).toString('base64')],
    },
  })
  menuWins.set(panel, w)
  trackWin('menu:' + panel, w)
  w.on('page-title-updated', (ev) => { ev.preventDefault() })
  w.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
  w.on('closed', () => { if (menuWins.get(panel) === w) menuWins.delete(panel) })
  w.loadURL(SERVER + '/?menu=' + encodeURIComponent(panel))
})
// 팝업 창이 로그인 정보를 물어볼 때 ("자동 로그인 유지"를 안 켜서 에디냥 창에만 있는 경우)
ipcMain.handle('app:token', async (e) => {
  const fromPanel = alive(panelWin) && e.sender === panelWin.webContents
  const fromDock = dockView && !dockView.webContents.isDestroyed() && e.sender === dockView.webContents
  if ((!fromPanel && !fromDock) || !alive(appWin)) return ''
  try { return await appWin.webContents.executeJavaScript("typeof djToken !== 'undefined' ? djToken : ''", true) } catch (_) { return '' }
})

// 🤖 봇으로 쓸 계정 — "내 DJ 계정"이면 방 접속은 에디냥 봇이 하고, 봇이 하는 말만 이 방송 창이 DJ 계정으로 대신 보낸다
//    (DJ가 방송 중인 방에 같은 DJ 계정으로 서버가 또 접속하면 스푼이 안 받아줘서 → 말하기만 여기서)
//    · 방송 창이 살아 있고 스푼 로그인이 돼 있으면 20초마다 서버에 "대신 보낼 수 있어요" 신호
//    · 서버가 보낼 말을 주면(에디냥 창 SSE → bcast:relay-chat) 방송 창 세션으로 스푼 채팅 API 호출 → 결과를 서버에 알려줌
//      (실패하면 서버가 6초 뒤 원래대로 봇 계정으로 보냄)
let botAcctMode = 'edinyang', relayTimer = null, relayLive = { auth: '', stream: '', at: 0 }
async function appDjToken() {
  if (!alive(appWin)) return ''
  try { return await appWin.webContents.executeJavaScript("typeof djToken !== 'undefined' ? djToken : ''", true) } catch (_) { return '' }
}
async function spoonToken() {
  try { const c = (await session.fromPartition(SPOON_PARTITION).cookies.get({ name: 'spoon_at_kr' })).find((x) => x.value); return c ? c.value : '' } catch (_) { return '' }
}
// 🔒 "내 DJ 계정" — 방송 창 스푼 로그인을 서버에도 올려둬요 (20분마다 · 로그인이 바뀌면 바로)
//    서버가 플랜·팬 방송의 방 이름을 DJ 계정으로 알아내고, PC 가 못 보낸 봇 말을 DJ 계정으로 직접 보낼 수 있게
let pcUploadAt = 0, pcUploadTok = ''
async function uploadPcSession(token) {
  const tok = await spoonToken(); if (!tok) return
  if (tok === pcUploadTok && Date.now() - pcUploadAt < 20 * 60e3) return
  try {
    const list = await session.fromPartition(SPOON_PARTITION).cookies.get({ domain: 'spooncast.net' })
    const cookies = list.filter((c) => c && c.name && c.value).map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path || '/', expires: c.expirationDate || -1, httpOnly: !!c.httpOnly, secure: !!c.secure, sameSite: c.sameSite === 'strict' ? 'Strict' : c.sameSite === 'lax' ? 'Lax' : 'None' }))
    const r = await net.fetch(SERVER + '/session/upload-pc', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ cookies }) })
    const j = await r.json().catch(() => ({}))
    if (j.success) { pcUploadAt = Date.now(); pcUploadTok = tok } else console.log('[방송 창 세션 업로드] 실패', j.error || r.status)
  } catch (e) { console.log('[방송 창 세션 업로드] 오류', e && e.message) }
}
async function relayPing() {
  const token = await appDjToken(); if (!token) return { ok: false, error: '에디냥 로그인이 필요해요' }
  const on = botAcctMode === 'dj' && alive(bcastWin) && !!(await spoonToken())
  if (on) uploadPcSession(token).catch(() => {})
  try {
    const r = await net.fetch(SERVER + '/session/pc-relay/ping', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ on }) })
    const j = await r.json()
    if (!j.success) return { ok: false, error: j.error || '실패' }
    return on ? { ok: true } : { ok: false, error: alive(bcastWin) ? '방송 창에서 DJ 계정으로 스푼 로그인을 먼저 해주세요' : '📻 방송 창을 열고 DJ 계정으로 로그인해 주세요' }
  } catch (e) { return { ok: false, error: '서버 연결 실패' } }
}
function setBotAcctMode(mode) {
  botAcctMode = mode === 'dj' ? 'dj' : 'edinyang'
  clearInterval(relayTimer); relayTimer = null
  if (botAcctMode === 'dj') relayTimer = setInterval(() => { relayPing().catch(() => {}) }, 20000)
}
// 방송 창(스푼 웹)이 보내는 요청에서 방송 입장권(x-live-authorization)과 방송 이름을 기억 — 채팅을 대신 보낼 때 같이 씀
app.whenReady().then(() => {
  try {
    session.fromPartition(SPOON_PARTITION).webRequest.onBeforeSendHeaders({ urls: ['https://kr-gw.spooncast.net/*', 'https://kr-api.spooncast.net/*'] }, (d, cb) => {
      try {
        const h = d.requestHeaders || {}
        const la = h['x-live-authorization'] || h['X-Live-Authorization']
        if (la) {
          relayLive.auth = la; relayLive.at = Date.now()
          const m = String(d.url).match(/\/lives\/([^/?#]+)\//)
          if (m && !/^(popular|donations|subscribed)$/.test(m[1])) relayLive.stream = m[1]
        }
      } catch (_) {}
      cb({ requestHeaders: d.requestHeaders })
    })
  } catch (_) {}
})
const fromAppOrDock = (e) => (alive(appWin) && e.sender === appWin.webContents) || (dockView && !dockView.webContents.isDestroyed() && e.sender === dockView.webContents) || (alive(panelWin) && e.sender === panelWin.webContents)
ipcMain.handle('bcast:bot-account', async (e, mode) => {
  if (!fromAppOrDock(e)) return { ok: false }
  setBotAcctMode(mode)
  const r = await relayPing()
  return botAcctMode === 'dj' ? r : { ok: true }
})
// 서버가 "이 말을 DJ 계정으로 보내줘" → 스푼 채팅 API (방송 창 로그인으로)
ipcMain.on('bcast:relay-chat', async (e, m) => {
  if (!(alive(appWin) && e.sender === appWin.webContents)) return
  if (botAcctMode !== 'dj' || !m || !m.id) return
  let ok = false
  try {
    const tok = await spoonToken()
    const stream = String(m.stream || relayLive.stream || '')
    if (tok && stream && alive(bcastWin)) {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, Origin: 'https://www.spooncast.net', Referer: 'https://www.spooncast.net/' }
      if (relayLive.auth) headers['x-live-authorization'] = relayLive.auth
      const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 5000)
      const r = await session.fromPartition(SPOON_PARTITION).fetch(`https://kr-gw.spooncast.net/lives/${encodeURIComponent(stream)}/chat/message`, { method: 'POST', headers, body: JSON.stringify({ message: String(m.message || ''), messageType: 'GENERAL_MESSAGE' }), signal: ac.signal })
      clearTimeout(to)
      ok = r.ok
      if (!ok) console.log('[대신 보내기] 스푼 응답', r.status, (await r.text().catch(() => '')).slice(0, 200))
    }
  } catch (err) { console.log('[대신 보내기] 실패', err && err.message) }
  try {
    const token = await appDjToken()
    if (token) await net.fetch(SERVER + '/session/pc-relay/result', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ id: m.id, ok }) })
  } catch (_) {}
})
// ⚡ 퀵 메시지 — 방송 창 컨텐츠 › 퀵 메시지에서 누르면 DJ 계정으로 채팅 (스푼 퀵 메시지 3개 제한 없이)
async function quickSend(m) {
  const done = (r) => toSpoon('__ediQuickSent', r)
  const message = String((m && m.message) || '').slice(0, 200)
  if (!message.trim()) return done({ error: '보낼 내용이 없어요' })
  try {
    const tok = await spoonToken(); if (!tok) return done({ error: '방송 창에 스푼 로그인이 안 돼 있어요' })
    const stream = relayLive.stream
    if (!stream || !relayLive.auth) return done({ error: '방송 중일 때만 보낼 수 있어요 (방송을 켠 뒤 잠깐 기다려 주세요)' })
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, Origin: 'https://www.spooncast.net', Referer: 'https://www.spooncast.net/', 'x-live-authorization': relayLive.auth }
    const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 5000)
    const r = await session.fromPartition(SPOON_PARTITION).fetch(`https://kr-gw.spooncast.net/lives/${encodeURIComponent(stream)}/chat/message`, { method: 'POST', headers, body: JSON.stringify({ message, messageType: 'GENERAL_MESSAGE' }), signal: ac.signal })
    clearTimeout(to)
    done(r.ok ? { ok: true, title: (m && m.title) || '' } : { error: `스푼이 거절했어요 (${r.status})` })
  } catch (err) { done({ error: err.message || String(err) }) }
}
ipcMain.on('bcast:quick-send', (e, m) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents || !m) return
  quickSend(m)
})

// ⌨️ 방송 창 단축키 (퀵 메시지 + 방송하기 화면 켜기/끄기)
//   · 방송 창(스푼 화면 · 왼쪽 방송하기 화면)이 앞에 있을 때 키를 가로채서 처리 — 어느 칸을 보고 있어도 동작
//   · 켜기/끄기 단축키는 이 PC에 저장 (edinyang_hotkeys.json) · 퀵 메시지 단축키는 방송 창이 알려줌
const hkFile = () => path.join(app.getPath('userData'), 'edinyang_hotkeys.json')
let hkToggles = []
try { const j = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'edinyang_hotkeys.json'), 'utf-8')); if (Array.isArray(j.toggles)) hkToggles = j.toggles } catch (_) {}
let hkQuick = [], hkCapturing = false
const hkTyping = new Map() // 화면별로 지금 글자 입력칸에 있는지 (그땐 숫자 하나짜리 단축키는 안 가로채요 — 채팅에 숫자 칠 수 있게)
const hkSave = () => { try { fs.writeFileSync(hkFile(), JSON.stringify({ toggles: hkToggles }), 'utf-8') } catch (_) {} }
const hkTarget = () => (dockView && !dockView.webContents.isDestroyed() ? dockView.webContents : alive(appWin) ? appWin.webContents : alive(panelWin) ? panelWin.webContents : null)
const hkSendList = () => { toSpoon('__ediHkList', { toggles: hkToggles, quick: hkQuick }); sendToApp('bcast:hk-changed', hkToggles) }
function hkSetToggle(b) {
  if (!b || typeof b.sel !== 'string' || !b.sel) return hkToggles
  const key = String(b.key || '').slice(0, 30)
  hkToggles = hkToggles.filter((x) => x.sel !== b.sel && (!key || x.key !== key))
  if (key) {
    hkToggles.push({ sel: b.sel, label: String(b.label || '').slice(0, 30), key })
    if (hkQuick.some((q) => q.key === key)) toSpoon('__ediQuickClearKey', key) // 같은 키를 쓰던 퀵 메시지는 단축키를 지워요
  }
  hkSave(); hkSendList()
  return hkToggles
}
async function hkRunToggle(t) {
  const wc = hkTarget(); if (!wc) return toSpoon('__ediHkToast', { error: '방송하기 화면이 안 열려 있어요' })
  try {
    const r = await wc.executeJavaScript(`window.__ediHkRun ? window.__ediHkRun(${JSON.stringify(t.sel)}) : null`, true)
    toSpoon('__ediHkToast', r && r.ok ? { ok: true, label: r.label || t.label, checked: r.checked } : { error: `"${t.label}" 스위치를 못 찾았어요` })
  } catch (_) { toSpoon('__ediHkToast', { error: '방송하기 화면이 응답하지 않아요' }) }
}
function hkComboOf(input) {
  const c = String(input.code || '')
  const k = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^Numpad\d$/.test(c) ? 'Num' + c.slice(6) : /^F\d{1,2}$/.test(c) ? c : null
  if (!k) return null
  // 숫자 하나 · F1~F12 · Ctrl/Alt+숫자·영문
  if (!(input.control || input.alt || /^F\d/.test(k) || (!input.shift && /^(\d|Num\d)$/.test(k)))) return null
  return (input.control ? 'Ctrl+' : '') + (input.alt ? 'Alt+' : '') + (input.shift ? 'Shift+' : '') + k
}
function hkAttach(wc) {
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat || hkCapturing) return
    const combo = hkComboOf(input); if (!combo) return
    if (!input.control && !input.alt && !/F\d/.test(combo) && hkTyping.get(wc.id)) return
    const t = hkToggles.find((x) => x.key === combo)
    const q = !t && hkQuick.find((x) => x.key === combo)
    if (!t && !q) return
    e.preventDefault()
    if (t) hkRunToggle(t); else quickSend({ title: q.title, message: q.text })
  })
}
ipcMain.handle('bcast:hk-toggles', () => hkToggles)
ipcMain.handle('bcast:hk-set-toggle', (_e, b) => hkSetToggle(b))
ipcMain.on('bcast:hk-capture', (_e, on) => { hkCapturing = !!on })
ipcMain.on('bcast:hk-typing', (e, on) => { hkTyping.set(e.sender.id, !!on) })
// 방송 창(오른쪽 단축키 목록)에서
ipcMain.on('bcast:quick-keys', (e, l) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  hkQuick = (Array.isArray(l) ? l : []).filter((q) => q && q.key && q.text).map((q) => ({ key: String(q.key).slice(0, 30), title: String(q.title || '').slice(0, 10), text: String(q.text).slice(0, 200) }))
  hkToggles = hkToggles.filter((t) => !hkQuick.some((q) => q.key === t.key)) // 퀵 메시지에 새로 준 키가 겹치면 그쪽이 이겨요
  hkSave(); hkSendList()
})
ipcMain.on('bcast:hk-list', (e) => { if (alive(bcastWin) && e.sender === bcastWin.webContents) hkSendList() })
ipcMain.on('bcast:hk-set', (e, b) => { if (alive(bcastWin) && e.sender === bcastWin.webContents) hkSetToggle(b) })
ipcMain.on('bcast:hk-run', (e, b) => { if (alive(bcastWin) && e.sender === bcastWin.webContents && b) { const t = hkToggles.find((x) => x.sel === b.sel); if (t) hkRunToggle(t) } })
ipcMain.on('bcast:hk-all', async (e) => {
  if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return
  const wc = hkTarget(); let l = []
  try { if (wc) l = (await wc.executeJavaScript('window.__ediHkAll ? window.__ediHkAll() : []', true)) || [] } catch (_) {}
  toSpoon('__ediHkAllToggles', l)
})

ipcMain.on('bcast:rec', (e, m) => {
  try {
    if (!alive(bcastWin) || e.sender !== bcastWin.webContents) return // 방송 창에서 온 것만
    if (!m || !m.id) return
    if (m.op === 'start') {
      fs.mkdirSync(recDir(), { recursive: true })
      const d = new Date(m.id)
      const file = path.join(recDir(), `방송녹음_${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}.webm`)
      recFiles.set(m.id, { fd: fs.openSync(file, 'a'), file })
      sendToApp('bcast:rec-state', { on: true, file })
    } else if (m.op === 'chunk') {
      const r = recFiles.get(m.id); if (!r || !m.buf) return
      fs.writeSync(r.fd, Buffer.from(m.buf))
    } else if (m.op === 'end') {
      const r = recFiles.get(m.id); if (!r) return
      try { fs.closeSync(r.fd) } catch (_) {}
      recFiles.delete(m.id)
      sendToApp('bcast:rec-state', { on: false, file: r.file, saved: true })
    }
  } catch (err) { console.warn('[방송녹음] 실패:', err.message) }
})
ipcMain.handle('bcast:rec-folder', () => { try { fs.mkdirSync(recDir(), { recursive: true }); shell.openPath(recDir()); return { ok: true } } catch (e) { return { ok: false, error: e.message } } })

// ⌨️ 방송 단축키 — 다른 창을 보고 있어도 동작 (F1~F8 효과음 · F9 마이크 끄기 · F10 음악 부드럽게 끄기/켜기)
let hkKeys = []
const hkClear = () => { hkKeys.forEach((k) => { try { globalShortcut.unregister(k) } catch (_) {} }); hkKeys = [] }
ipcMain.handle('bcast:hotkeys', (_e, mode) => {
  hkClear()
  if (mode !== 'f' && mode !== 'ctrl' && mode !== 'num') return { ok: true, keys: [] }
  // F1~F10 · Ctrl+Shift+숫자 · 오른쪽 숫자 키패드(Num Lock 켜고 1~8 효과음 · 9 마이크 · 0 음악 페이드)
  const key = (n) => (mode === 'f' ? `F${n === 0 ? 10 : n}` : mode === 'num' ? `num${n}` : `CommandOrControl+Shift+${n}`)
  const map = []
  for (let i = 1; i <= 8; i++) map.push([key(i), `pad${i}`])
  map.push([key(9), 'mute'])
  map.push([key(0), 'fade'])
  const failed = []
  for (const [acc, act] of map) {
    try { if (globalShortcut.register(acc, () => sendToApp('bcast:hotkey', act))) hkKeys.push(acc); else failed.push(acc) } catch (_) { failed.push(acc) }
  }
  return { ok: true, keys: hkKeys, failed }
})

// ─────────────────────────────────────────────
// 🐱 에디냥 창 (웹 그대로)
// ─────────────────────────────────────────────
const isServerUrl = (url) => { try { return new URL(url).origin === new URL(SERVER).origin } catch (_) { return false } }

function createAppWin() {
  const ab = lockedBounds('app', { width: 1320, height: 880 }) // 📌 창 크기 고정이 켜져 있으면 고정한 크기·위치로
  appWin = new BrowserWindow({
    ...ab, minWidth: 900, minHeight: 600,
    title: '에디냥 PC',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload-app.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // 창을 내려놔도 효과음/알림이 밀리지 않게
    },
  })
  appWin.setMenuBarVisibility(false)
  trackWin('app', appWin)
  appWin.loadURL(SERVER)
  // 에디냥 안의 팝업(선물 캡처 등)은 앱 안에서, 다른 사이트 링크는 기본 브라우저로
  appWin.webContents.setWindowOpenHandler(({ url }) => {
    if (isServerUrl(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(__dirname, 'build', 'icon.png') } }
    shell.openExternal(url); return { action: 'deny' }
  })
  appWin.webContents.on('will-navigate', (e, url) => { if (!isServerUrl(url)) { e.preventDefault(); shell.openExternal(url) } })
  appWin.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return // -3 = 사용자가 취소
    appWin.webContents.executeJavaScript(`document.body.innerHTML='<div style="font-family:sans-serif;padding:40px;text-align:center"><h2>에디냥 서버에 연결하지 못했어요</h2><p style="color:#666">인터넷 연결을 확인하고 다시 시도해주세요. (${String(desc).replace(/[<>'"]/g, '')})</p><button onclick="location.href=${JSON.stringify(SERVER)}" style="padding:10px 20px;font-size:15px;cursor:pointer">다시 시도</button></div>'`).catch(() => {})
  })
  appWin.on('close', (e) => {
    if (app.__quitting) return
    if (alive(bcastWin)) {
      // 방송 창이 열려 있으면 같이 닫을지 물어본다 (방송 중이면 경고)
      e.preventDefault()
      bcastWin.webContents.executeJavaScript('window.__ediAudio ? window.__ediAudio.status() : null', true).catch(() => null).then(async (st) => {
        const onAir = st && st.active
        const { response } = await dialog.showMessageBox(appWin, { type: onAir ? 'warning' : 'question', buttons: ['취소', '모두 닫기'], defaultId: 0, cancelId: 0, message: onAir ? '방송 중이에요. 에디냥 PC를 닫으면 방송 창도 닫혀서 방송 소리가 끊겨요.' : '방송 창도 같이 닫을까요?', noLink: true })
        if (response === 1) { app.__quitting = true; app.quit() }
      })
    }
  })
  appWin.on('closed', () => { appWin = null })
}

// ─────────────────────────────────────────────
// 🪟 켤 때 업데이트 — 새 버전이 있으면 창 뜨기 전에 안내 창(공식 에디냥과 같은 모양)을 띄우고
//    받기 → 설치 → 다시 켜기 까지 진행률로 보여줘요. (확인이 8초 넘게 걸리거나 실패하면 그냥 켜요)
// ─────────────────────────────────────────────
// 🪟 업데이트 안내 창 — set(제목, 설명, 진행률%)
function updatePopup(fromVer, toVer) {
  try {
    const w = new BrowserWindow({
      width: 440, height: 300, frame: false, transparent: true, resizable: false, alwaysOnTop: true, center: true, title: '에디냥 PC 업데이트',
      backgroundColor: '#00000000', hasShadow: false, show: true, icon: path.join(__dirname, 'build', 'icon.png'), skipTaskbar: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    let logo = '';
    try { logo = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'build', 'icon.png')).toString('base64'); } catch (_) {}
    // ❄️ 공식 에디냥 업데이트 창과 같은 모양 (겨울 색감 · 고양이 로고 · 단계 표시(받기 → 설치 → 다시 켜기) · 진행률 숫자
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box}html,body{margin:0;height:100%;background:transparent;font-family:'Malgun Gothic','맑은 고딕','Apple SD Gothic Neo',sans-serif;user-select:none;-webkit-app-region:drag}
      .card{position:absolute;inset:12px;border-radius:22px;overflow:hidden;background:#fff;box-shadow:0 14px 34px rgba(20,50,90,.28),0 0 0 1px rgba(120,160,210,.25)}
      .top{position:relative;height:104px;background:linear-gradient(140deg,#1b3a5c,#2c6fbf 70%,#5aa6ec);overflow:hidden}
      .top canvas{position:absolute;inset:0;width:100%;height:100%}
      .logo{position:absolute;left:50%;top:58px;transform:translateX(-50%);width:66px;height:66px;border-radius:20px;background:#fff;padding:4px;box-shadow:0 8px 20px rgba(20,50,90,.3);z-index:2}
      .logo img{width:100%;height:100%;border-radius:16px;display:block;object-fit:cover}
      .logo .spin{position:absolute;right:-6px;bottom:-6px;width:26px;height:26px;border-radius:50%;background:linear-gradient(135deg,#5aa6ec,#2a68b6);color:#fff;font-size:14px;display:flex;align-items:center;justify-content:center;border:3px solid #fff;animation:sp 1.4s linear infinite}
      @keyframes sp{to{transform:rotate(360deg)}}
      .body{padding:30px 26px 0;text-align:center;color:#13263b}
      .t{font-size:16.5px;font-weight:800;letter-spacing:-.3px}
      .v{display:inline-flex;align-items:center;gap:6px;margin-top:6px;font-size:11.5px;font-weight:700;color:#56708c}
      .v b{background:#eef4fb;border-radius:99px;padding:2px 9px}.v b.n{background:linear-gradient(135deg,#5aa6ec,#2a68b6);color:#fff}
      .d{margin-top:9px;font-size:12px;color:#6a7d92;line-height:1.55;min-height:19px}.d b{color:#2a68b6}
      .row{display:flex;align-items:center;gap:10px;margin:12px 4px 0}
      .bar{flex:1;height:9px;background:#e7eef7;border-radius:99px;overflow:hidden;position:relative}
      .bar i{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:99px;background:linear-gradient(90deg,#7cc0ff,#2a68b6);transition:width .25s}
      .bar i::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);animation:sh 1.3s linear infinite}
      @keyframes sh{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
      .pct{width:38px;text-align:right;font-size:12px;font-weight:800;color:#2a68b6;font-variant-numeric:tabular-nums}
      .steps{display:flex;justify-content:center;gap:6px;margin-top:12px;font-size:10.5px;font-weight:700;color:#a3b3c4}
      .steps span{padding:3px 9px;border-radius:99px;background:#f3f7fb}.steps span.on{background:#e0efff;color:#2a68b6}.steps span.ok{color:#3e9a6e;background:#e6f6ee}
    </style></head><body><div class="card">
      <div class="top"><canvas id="sn"></canvas></div>
      <div class="logo">${logo ? `<img src="${logo}" alt="">` : ''}<span class="spin">⟳</span></div>
      <div class="body">
        <div class="t" id="t">업데이트 중이에요</div>
        <div class="v"><b>v${fromVer}</b>→<b class="n">v${toVer}</b></div>
        <div class="d" id="d">새 버전을 받는 중이에요. 잠시만 기다려주세요.</div>
        <div class="row"><div class="bar"><i id="p"></i></div><div class="pct" id="pc"></div></div>
        <div class="steps"><span id="s1" class="on">① 받기</span><span id="s2">② 설치</span><span id="s3">③ 다시 켜기</span></div>
      </div></div>
      <script>
        // 위쪽 파란 띠에 작은 눈 결정이 내려요
        const c=document.getElementById('sn'),g=c.getContext('2d');let W,H;const fl=[];
        function rs(){W=c.width=c.offsetWidth*2;H=c.height=c.offsetHeight*2;}rs();
        for(let i=0;i<26;i++)fl.push({x:Math.random()*W,y:Math.random()*H,r:3+Math.random()*7,v:.4+Math.random()*.9,a:Math.random()*6,s:(Math.random()-.5)*.03});
        function fk(x,y,r,a){g.save();g.translate(x,y);g.rotate(a);g.strokeStyle='rgba(255,255,255,.85)';g.lineWidth=1.4;g.lineCap='round';for(let k=0;k<6;k++){g.rotate(Math.PI/3);g.beginPath();g.moveTo(0,0);g.lineTo(0,-r);g.moveTo(0,-r*.55);g.lineTo(-r*.25,-r*.8);g.moveTo(0,-r*.55);g.lineTo(r*.25,-r*.8);g.stroke();}g.restore();}
        (function t(){g.clearRect(0,0,W,H);for(const f of fl){f.y+=f.v;f.a+=f.s;if(f.y>H+10){f.y=-10;f.x=Math.random()*W;}fk(f.x,f.y,f.r,f.a);}requestAnimationFrame(t);})();
      </script></body></html>`;
    w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const set = (title, desc, pct) => {
      if (w.isDestroyed()) return;
      const js = [];
      if (title != null) {
        js.push(`document.getElementById('t').textContent=${JSON.stringify(title)};`);
        if (/설치/.test(title)) js.push("document.getElementById('s1').className='ok';document.getElementById('s2').className='on';"); // 단계 표시
        if (/다시 켜/.test(title)) js.push("document.getElementById('s1').className='ok';document.getElementById('s2').className='ok';document.getElementById('s3').className='on';");
      }
      if (desc != null) js.push(`document.getElementById('d').innerHTML=${JSON.stringify(String(desc).replace(/\s*\(\d+%\)/, ''))};`); // 퍼센트는 오른쪽 숫자로
      if (pct != null) { const v = Math.max(0, Math.min(100, pct)); js.push(`document.getElementById('p').style.width='${v}%';document.getElementById('pc').textContent='${v}%';`); }
      w.webContents.executeJavaScript(`(()=>{${js.join('')}})()`).catch(() => {});
    };
    return { set, close: () => { try { if (!w.isDestroyed()) w.destroy(); } catch (_) {} } };
  } catch (_) { return { set: () => {}, close: () => {} }; }
}
const verNewer = (a, b) => {
  const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number)
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false }
  return false
}
let launchPop = null // 업데이트가 실패하면 본 창을 띄운 다음에 닫아요 (먼저 닫으면 창이 하나도 없어서 프로그램이 꺼져요)
async function launchUpdate() {
  if (!app.isPackaged) return false
  let autoUpdater
  try { autoUpdater = require('electron-updater').autoUpdater } catch (_) { return false }
  try {
    autoUpdater.on('error', (e) => console.warn('[업데이트] 켤 때 오류:', e && e.message)) // ('error' 를 듣는 곳이 없으면 프로그램이 죽을 수 있어요)
    autoUpdater.autoDownload = false
    const r = await Promise.race([autoUpdater.checkForUpdates(), new Promise((res) => setTimeout(() => res(null), 8000))])
    const v = r && r.updateInfo && r.updateInfo.version
    if (!v || !verNewer(v, app.getVersion())) return false
    console.log('[업데이트] 켤 때 새 버전 ' + app.getVersion() + ' → ' + v)
    launchPop = updatePopup(app.getVersion(), v)
    const onPct = (p) => { if (launchPop) launchPop.set(null, '새 버전을 받는 중이에요. 잠시만 기다려주세요.', Math.floor((p && p.percent) || 0)) }
    autoUpdater.on('download-progress', onPct)
    await autoUpdater.downloadUpdate()
    autoUpdater.removeListener('download-progress', onPct)
    launchPop.set('설치 중이에요', '프로그램이 잠시 꺼졌다가 <b>자동으로 다시 켜져요.</b><br>1분이 지나도 안 켜지면 다시 실행해주세요.', 100)
    await new Promise((res) => setTimeout(res, 1200))
    launchPop.set('다시 켜는 중이에요', null, 100)
    app.__quitting = true
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
    return true
  } catch (e) {
    console.warn('[업데이트] 켤 때 확인 실패 — 그냥 켜요', e && e.message)
    return false
  }
}

// ─────────────────────────────────────────────
// 🔄 자동 업데이트 — GitHub 릴리즈(1328218g-cyber/spoon-game)에 새 버전이 올라오면 뒤에서 받아두고,
// 다 받으면 "지금 재시작할까요?"를 물어본다. 방송 중이면 묻지 않고, 프로그램을 끌 때 자동으로 설치된다.
// (설치 파일로 깔린 경우에만 동작 — npm start 개발 실행에서는 건너뜀)
// ─────────────────────────────────────────────
async function isOnAir() {
  if (!alive(bcastWin)) return false
  try { const st = await bcastWin.webContents.executeJavaScript('window.__ediAudio ? window.__ediAudio.status() : null', true); return !!(st && st.active) } catch (_) { return false }
}
function setupAutoUpdate() {
  if (!app.isPackaged) return
  let autoUpdater
  try { autoUpdater = require('electron-updater').autoUpdater } catch (e) { console.warn('[업데이트] electron-updater 없음:', e.message); return }
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true // 지금 재시작 안 해도, 다음에 끌 때 설치된다
  let asked = false
  const askRestart = async (info) => {
    if (asked || !alive(appWin)) return
    if (await isOnAir()) { setTimeout(() => askRestart(info), 10 * 60 * 1000); return } // 방송 중엔 10분 뒤 다시
    asked = true
    const { response } = await dialog.showMessageBox(appWin, {
      type: 'info', buttons: ['나중에 (끌 때 설치)', '지금 재시작'], defaultId: 1, cancelId: 0, noLink: true,
      message: `에디냥 PC 새 버전(${info && info.version ? 'v' + info.version : ''})이 준비됐어요.`,
      detail: '지금 재시작하면 바로 적용돼요. 나중에를 누르면 프로그램을 끌 때 자동으로 설치돼요.',
    })
    if (response === 1) { app.__quitting = true; setImmediate(() => autoUpdater.quitAndInstall()) }
  }
  autoUpdater.on('update-downloaded', askRestart)
  autoUpdater.on('error', (e) => console.warn('[업데이트] 확인 실패:', e && e.message))
  const check = () => autoUpdater.checkForUpdates().catch((e) => console.warn('[업데이트] 확인 실패:', e && e.message))
  setTimeout(check, 5000)
  setInterval(check, 3 * 60 * 60 * 1000) // 켜둔 채로 오래 써도 3시간마다 확인
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  try { engineCode = fs.readFileSync(path.join(__dirname, 'broadcast_inject.js'), 'utf-8') } catch (e) { console.warn('[방송하기] 엔진 파일 없음:', e.message) }
  try { buttonCode = fs.readFileSync(path.join(__dirname, 'spoon_button.js'), 'utf-8') } catch (e) { console.warn('[방송하기] 버튼 파일 없음:', e.message) }
  if (await launchUpdate()) return // 🪟 새 버전이면 안내 창 띄우고 설치 후 다시 켜요
  await startLocalServer()
  try { setupFileScheme() } catch (e) { console.warn('[방송하기] 음악 주소 준비 실패:', e.message) }
  createAppWin()
  if (launchPop) { launchPop.close(); launchPop = null } // (켤 때 업데이트가 실패했으면 안내 창 닫기)
  setupAutoUpdate()
})

app.on('before-quit', () => { app.__quitting = true })
app.on('will-quit', hkClear)
app.on('window-all-closed', () => { app.quit() })
