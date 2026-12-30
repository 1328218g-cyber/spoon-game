// spoon_button.js — 📻 방송 창(스푼 웹)에 띄우는 "🎙️ 방송하기" 버튼.
//  · 누르면 방송 창 옆에 방송하기 팝업 창이 바로 열린다 (main.js 'bcast:show-panel' → 서버 /bcpanel).
//  · 버튼을 끌면 원하는 곳으로 옮길 수 있고, 옮긴 위치는 이 PC에 기억된다 (다음에 켜도 그 자리).
//  · 기본 위치는 화면 위쪽 오른편(스푼 방송 화면 상단 프로필 근처).
//  · 스푼 방송 화면 왼쪽 "오디오 설정" 칸의 내용을 감추고, 그 자리에 에디냥 방송하기 화면을 고정으로 넣는다.
//    (그 칸의 위치·크기를 main.js 에 알려주면 main.js 가 그 자리에 방송하기 화면(서버 /bcpanel)을 겹쳐 띄운다)
//    그 칸을 못 찾는 화면(방송 시작 전 등)에서는 🎙️ 버튼이 보이고, 누르면 방송하기 창이 따로 열린다.
(function () {
  if (window.__ediBcastBtn) return
  window.__ediBcastBtn = true
  const KEY = 'edinyang_bcbtn_pos'
  let ipc = null
  try { ipc = window.require ? window.require('electron').ipcRenderer : null } catch (_) { ipc = null }

  // 방송 창 왼쪽 아래 "🎙️ 에디냥 사운드 적용 중" 알림(엔진 배지)은 감춘다 — 상태는 방송하기 화면에서 보인다
  function hideBadge() {
    if (document.getElementById('__ediHideBadgeCss')) return
    const root = document.head || document.documentElement
    if (!root) return
    const s = document.createElement('style')
    s.id = '__ediHideBadgeCss'
    s.textContent = '#__ediAudioBadge{display:none!important}'
    root.appendChild(s)
  }
  hideBadge()

  // 🩺 스푼 화면이 하얗게 멈추면 (스푼 화면 오류로 내용이 다 사라짐) — 원인을 보여주고 다시 불러오기 버튼
  ;(function blankGuard() {
    const errs = []
    window.addEventListener('error', (e) => { errs.push(String((e && (e.error && e.error.stack || e.message)) || e).slice(0, 600)); if (errs.length > 5) errs.shift() }, true)
    window.addEventListener('unhandledrejection', (e) => { const r = e && e.reason; errs.push(String((r && (r.stack || r.message)) || r).slice(0, 600)); if (errs.length > 5) errs.shift() })
    let seen = false, blankSince = 0
    setInterval(() => {
      if (!document.body || document.getElementById('__ediBlank')) return
      let len = 0
      for (const el of document.body.children) { if (el.id && el.id.startsWith('__edi')) continue; len += (el.innerText || '').trim().length; if (len > 40) break }
      if (len > 40) { seen = true; blankSince = 0; return }
      if (!seen) return
      if (!blankSince) { blankSince = Date.now(); return }
      if (Date.now() - blankSince < 3000) return
      const d = document.createElement('div'); d.id = '__ediBlank'
      d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:#fff;font:14px/1.6 "Segoe UI","Malgun Gothic",sans-serif;color:#111'
      d.innerHTML = '<div style="max-width:560px;padding:20px;text-align:center"><div style="font-size:18px;font-weight:800">스푼 화면이 멈췄어요</div><div style="color:#64748b;margin-top:6px">다시 불러오면 돌아와요. 아래 내용을 캡처해서 보내주시면 원인을 고칠게요.</div><button id="__ediBlankGo" style="margin-top:14px;padding:10px 22px;border-radius:10px;border:none;background:#db2777;color:#fff;font:inherit;font-weight:800;cursor:pointer">다시 불러오기</button><pre id="__ediBlankErr" style="text-align:left;white-space:pre-wrap;word-break:break-all;font-size:11px;background:#f8fafc;border-radius:8px;padding:8px;margin-top:14px;max-height:40vh;overflow:auto"></pre></div>'
      document.body.appendChild(d)
      d.querySelector('#__ediBlankErr').textContent = errs.length ? errs.join('\n\n') : '(오류 내용이 안 잡혔어요 — 다운로드 › 에디냥_방송창_오류.txt 를 보내주세요)'
      d.querySelector('#__ediBlankGo').onclick = () => location.reload()
    }, 1000)
  })()

  // 🗑️ 떠 있는 보라색 "🎙️ 방송하기" 버튼은 없앰 (방송하기는 왼쪽 고정 화면 · 위쪽 메뉴 바로가기 · 에디냥 창에서 열어요)
  const SHOW_FLOAT_BTN = false
  function mount() {
    hideBadge()
    if (!SHOW_FLOAT_BTN) return
    if (!document.body) return setTimeout(mount, 300)
    if (document.getElementById('__ediBcastBtn')) return
    const b = document.createElement('div')
    b.id = '__ediBcastBtn'
    b.textContent = '🎙️ 방송하기'
    b.title = '누르면 방송하기 창이 열려요 · 끌어서 위치를 옮길 수 있어요'
    b.style.cssText = [
      'position:fixed', 'z-index:2147483646', 'padding:8px 14px', 'border-radius:999px',
      'background:#7c3aed', 'color:#fff', 'font:800 13px/1 "Segoe UI",sans-serif', 'cursor:grab',
      'box-shadow:0 4px 14px rgba(0,0,0,.35)', 'user-select:none', 'touch-action:none', 'white-space:nowrap',
    ].join(';')
    document.body.appendChild(b)

    // 위치 — 저장된 곳, 없으면 위쪽 오른편
    const clamp = (x, y) => {
      const w = b.offsetWidth || 110, h = b.offsetHeight || 32
      return [Math.max(0, Math.min(window.innerWidth - w, x)), Math.max(0, Math.min(window.innerHeight - h, y))]
    }
    const place = (x, y) => { const [cx, cy] = clamp(x, y); b.style.left = cx + 'px'; b.style.top = cy + 'px'; b.style.right = 'auto' }
    let saved = null
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null') } catch (_) {}
    if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') place(saved.x, saved.y)
    else place(window.innerWidth - (b.offsetWidth || 110) - 16, 12)
    window.addEventListener('resize', () => { const r = b.getBoundingClientRect(); place(r.left, r.top) })

    // 끌기 / 누르기 구분 (4px 넘게 움직이면 끌기)
    let drag = null
    b.addEventListener('pointerdown', (e) => {
      const r = b.getBoundingClientRect()
      drag = { sx: e.clientX, sy: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false }
      try { b.setPointerCapture(e.pointerId) } catch (_) {}
      b.style.cursor = 'grabbing'
      e.preventDefault()
    })
    b.addEventListener('pointermove', (e) => {
      if (!drag) return
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4) return
      drag.moved = true
      place(e.clientX - drag.dx, e.clientY - drag.dy)
    })
    b.addEventListener('pointerup', () => {
      if (!drag) return
      const wasDrag = drag.moved
      drag = null
      b.style.cursor = 'grab'
      if (wasDrag) {
        const r = b.getBoundingClientRect()
        try { localStorage.setItem(KEY, JSON.stringify({ x: Math.round(r.left), y: Math.round(r.top) })) } catch (_) {}
      } else if (ipc) {
        ipc.send('bcast:show-panel')
      }
    })
  }
  mount()

  // 🙈 스푼 방송 화면 왼쪽 "오디오 설정" 칸 → 내용만 감추고 자리는 남겨서 방송하기 화면 자리로 쓴다.
  // 스푼 화면 코드(클래스 이름)는 수시로 바뀔 수 있어서, "오디오 설정" 제목을 찾아 그 칸 전체(가운데 방송 화면·
  // 오른쪽 청취자 칸과 나란히 있는 칸)를 찾는다. 엉뚱한 곳을 건드리지 않게 크기·내용을 확인한다.
  let slotEl = null
  function hideAudioPanel() {
    if (slotEl && slotEl.isConnected) return
    if (!document.body) return
    const heads = Array.from(document.querySelectorAll('h1,h2,h3,h4,p,span,div,strong'))
      .filter((el) => el.childElementCount === 0 && (el.textContent || '').trim() === '오디오 설정')
    for (const h of heads) {
      let col = h
      // 위로 올라가면서, 옆에 나란히 있는 칸(형제)이 2개 이상이고 그 중에 방송 화면/청취자 칸이 있는 지점을 찾는다
      while (col && col.parentElement && col.parentElement !== document.body) {
        const parent = col.parentElement
        const sibs = Array.from(parent.children).filter((c) => c !== col && c.offsetWidth > 0)
        const looksLikeRow = sibs.length >= 1 && sibs.some((c) => /청취자|대화를 입력|라이브 종료|Top\s*\d/.test(c.textContent || ''))
        if (looksLikeRow) break
        col = parent
      }
      if (!col || !col.parentElement || col.parentElement === document.body) continue
      const w = col.getBoundingClientRect().width
      const txt = col.textContent || ''
      // 안전장치: 화면 절반보다 넓거나, 채팅 입력·청취자 목록이 들어있으면 엉뚱한 칸이니 건드리지 않는다
      if (w > window.innerWidth * 0.5 || /청취자|대화를 입력/.test(txt)) continue
      col.style.visibility = 'hidden' // 자리는 그대로 두고 내용만 감춘다 (그 위에 방송하기 화면이 올라감)
      col.dataset.ediSlot = 'audio'
      slotEl = col
      return
    }
  }
  // 방송하기 화면 자리(위치·크기)를 main.js 에 알려준다 — 바뀌었을 때만
  let lastSlot = ''
  function reportSlot() {
    let rect = null
    if (slotEl && slotEl.isConnected) {
      const r = slotEl.getBoundingClientRect()
      if (r.width > 120 && r.height > 200) rect = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(Math.min(r.height, window.innerHeight - Math.max(0, r.top))) }
    } else slotEl = null
    const key = JSON.stringify(rect)
    const btn = document.getElementById('__ediBcastBtn')
    if (btn) btn.style.display = rect ? 'none' : '' // 왼쪽에 방송하기 화면이 고정으로 보이면 버튼은 필요 없음
    if (key === lastSlot) return
    lastSlot = key
    if (ipc) ipc.send('bcast:slot', rect)
  }
  // 🐱 방송 화면 위쪽(로고 ~ 라이브 종료 사이)에 에디냥 메뉴 바로가기 — 누르면 그 메뉴가 팝업 창으로 열린다
  //  ＋ 를 누르면 에디냥 메뉴 목록이 나오고, 체크한 메뉴가 바로가기로 추가된다 (이 PC에 기억)
  const MKEY = 'edinyang_menu_shortcuts'
  let shortcuts = []
  try { shortcuts = JSON.parse(localStorage.getItem(MKEY) || '[]').filter((x) => x && typeof x.p === 'string') } catch (_) { shortcuts = [] }
  const saveShortcuts = () => { try { localStorage.setItem(MKEY, JSON.stringify(shortcuts)) } catch (_) {} }
  let menus = null // 에디냥 창에서 받아온 메뉴 목록 [{p,l,ic,e}]
  function iconEl(m) {
    if (m.ic) {
      const img = document.createElement('img')
      img.alt = ''
      img.addEventListener('error', () => { const i = document.createElement('i'); i.textContent = m.e || '🔹'; img.replaceWith(i) })
      img.src = m.ic
      return img
    }
    const i = document.createElement('i'); i.textContent = m.e || '🔹'; return i
  }
  function menuCss() {
    if (document.getElementById('__ediMenuCss')) return
    const st = document.createElement('style')
    st.id = '__ediMenuCss'
    st.textContent = [
      '#__ediMenuBar{position:fixed;z-index:2147483645;display:none;align-items:center;gap:6px;font:700 12px/1 "Segoe UI",sans-serif;white-space:nowrap}',
      '#__ediMenuBar .lst{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;min-width:0;flex:0 1 auto}',
      '#__ediMenuBar .lst::-webkit-scrollbar{display:none}',
      '#__ediMenuBar button{all:unset;box-sizing:border-box;cursor:pointer;height:30px;padding:0 11px;border-radius:999px;background:#f3f0ff;color:#4c1d95;border:1px solid #ddd6fe;display:inline-flex;align-items:center;gap:5px;flex-shrink:0}',
      '#__ediMenuBar button:hover{background:#ede9fe}',
      '#__ediMenuBar img,#__ediMenuPick img{width:16px;height:16px;object-fit:contain}',
      '#__ediMenuBar i,#__ediMenuPick i{font-style:normal}',
      '#__ediMenuBar .add{width:30px;padding:0;justify-content:center;font-size:18px;font-weight:600;background:#7c3aed;color:#fff;border-color:#7c3aed}',
      '#__ediMenuBar .add:hover{background:#6d28d9}',
      '#__ediMenuBar .cap{width:auto;height:36px;padding:0 16px;gap:6px;font-size:15px;font-weight:800;background:linear-gradient(135deg,#7c3aed,#ec4899);color:#fff;border:none;box-shadow:0 4px 14px rgba(124,58,237,.35)}',
      '#__ediMenuBar .cap b{font-size:20px;line-height:1}',
      '#__ediMenuBar .cap:hover{filter:brightness(1.08)}',
      '#__ediMenuBar .lock{height:30px;padding:0 11px;background:#fff;color:#475569;border:1px solid #cbd5e1}',
      '#__ediMenuBar .lock:hover{background:#f1f5f9}',
      '#__ediMenuBar .lock.on{background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;border-color:transparent;box-shadow:0 3px 10px rgba(37,99,235,.3)}',
      '#__ediMenuPick{position:fixed;z-index:2147483647;width:280px;max-height:65vh;display:flex;flex-direction:column;background:#fff;color:#222;border:1px solid #e5e7eb;border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.25);font:500 13px/1.3 "Segoe UI",sans-serif;overflow:hidden}',
      '#__ediMenuPick .hd{padding:11px 12px 4px;font-weight:800}',
      '#__ediMenuPick .sub{padding:0 12px 6px;font-size:11.5px;color:#888}',
      '#__ediMenuPick input.q{margin:2px 10px 6px;padding:7px 10px;border:1px solid #ddd;border-radius:8px;font:inherit;outline:none;background:#fff;color:#222}',
      '#__ediMenuPick .items{overflow-y:auto;padding:2px 6px 8px}',
      '#__ediMenuPick label{display:flex;align-items:center;gap:8px;padding:7px 8px;border-radius:8px;cursor:pointer}',
      '#__ediMenuPick label:hover{background:#f5f3ff}',
      '#__ediMenuPick input[type=checkbox]{accent-color:#7c3aed;margin:0}',
      '#__ediMenuPick .empty{padding:16px 12px;color:#888;text-align:center}',
    ].join('')
    ;(document.head || document.documentElement).appendChild(st)
  }
  function menuBar() {
    let bar = document.getElementById('__ediMenuBar')
    if (bar || !document.body) return bar
    menuCss()
    bar = document.createElement('div')
    bar.id = '__ediMenuBar'
    const lst = document.createElement('div'); lst.className = 'lst'
    const add = document.createElement('button'); add.className = 'add'; add.textContent = '+'; add.title = '바로가기 메뉴 추가·빼기'
    add.addEventListener('click', (e) => { e.stopPropagation(); togglePicker() })
    // 📸 캡처 — 가운데 방송 화면 칸(선물 애니메이션 포함)을 사진으로 저장 + 복사
    const cap = document.createElement('button'); cap.className = 'add cap'; cap.innerHTML = '<b>📸</b>캡처'; cap.title = '방송 화면 캡처 (사진 › 에디냥 캡처 폴더에 저장 · 복사)'
    cap.addEventListener('click', (e) => { e.stopPropagation(); captureNow() })
    // 📌 창 크기 고정 — 켜두면 내렸다 올리거나 다른 모니터로 옮겨도, 프로그램을 다시 켜도 지금 크기 그대로 (에디냥 창 위쪽 버튼과 같은 설정)
    const lock = document.createElement('button'); lock.className = 'lock'
    lock.addEventListener('click', (e) => { e.stopPropagation(); if (ipc) ipc.send('win:lock-toggle') })
    bar.appendChild(lst); bar.appendChild(lock); bar.appendChild(cap); bar.appendChild(add)
    bar.addEventListener('mousedown', (e) => e.stopPropagation()) // ＋ 를 다시 누르면 닫히게 (바깥 클릭 닫기와 겹치지 않게)
    document.body.appendChild(bar)
    renderBar()
    paintLock()
    if (ipc) ipc.send('win:lock-ask')
    return bar
  }
  function renderBar() {
    const bar = document.getElementById('__ediMenuBar'); if (!bar) return
    const lst = bar.querySelector('.lst'); lst.innerHTML = ''
    shortcuts.forEach((m) => {
      const b = document.createElement('button')
      b.title = `${m.l} — 누르면 팝업 창으로 열려요`
      b.appendChild(iconEl(m))
      const t = document.createElement('span'); t.textContent = m.l; b.appendChild(t)
      b.addEventListener('click', () => { if (ipc) ipc.send('bcast:open-menu', { p: m.p, l: m.l }) })
      lst.appendChild(b)
    })
  }
  let winLocked = false
  function paintLock() {
    const b = document.querySelector('#__ediMenuBar .lock'); if (!b) return
    b.classList.toggle('on', winLocked)
    b.textContent = winLocked ? '📌 창 고정됨' : '📌 창 고정'
    b.title = winLocked ? '창 크기 고정 중 — 내렸다 올려도, 다른 모니터로 옮겨도 이 크기 그대로예요 (누르면 풀기)' : '누르면 지금 창 크기·위치를 고정해요 (더블 모니터 · 다시 켜도 기억)'
  }
  window.__ediWinLock = (on) => { winLocked = !!on; paintLock() }
  // ＋ 메뉴 고르기 창
  function closePicker() { const pk = document.getElementById('__ediMenuPick'); if (pk) pk.remove() }
  function togglePicker() {
    if (document.getElementById('__ediMenuPick')) return closePicker()
    menuCss()
    const pk = document.createElement('div')
    pk.id = '__ediMenuPick'
    pk.innerHTML = '<div class="hd">🐱 바로가기 메뉴</div><div class="sub">체크한 메뉴가 위쪽에 버튼으로 생겨요</div><input class="q" placeholder="메뉴 찾기"><div class="items"><div class="empty">메뉴 불러오는 중…</div></div>'
    pk.addEventListener('mousedown', (e) => e.stopPropagation())
    pk.querySelector('input.q').addEventListener('input', renderPicker)
    pk.querySelector('input.q').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') closePicker() })
    document.body.appendChild(pk)
    placePicker()
    renderPicker()
    if (ipc) ipc.send('bcast:menus')
  }
  function placePicker() {
    const pk = document.getElementById('__ediMenuPick'); const add = document.querySelector('#__ediMenuBar .add')
    if (!pk || !add) return
    const r = add.getBoundingClientRect()
    pk.style.top = Math.round(r.bottom + 8) + 'px'
    pk.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - pk.offsetWidth - 8, r.right - pk.offsetWidth))) + 'px'
  }
  function renderPicker() {
    const pk = document.getElementById('__ediMenuPick'); if (!pk) return
    const box = pk.querySelector('.items')
    if (menus === null) return
    if (!menus.length) { box.innerHTML = '<div class="empty">에디냥 창에서 먼저 로그인해 주세요</div>'; return }
    const q = (pk.querySelector('input.q').value || '').trim().toLowerCase()
    box.innerHTML = ''
    const on = new Set(shortcuts.map((x) => x.p))
    menus.filter((m) => !q || m.l.toLowerCase().includes(q)).forEach((m) => {
      const lb = document.createElement('label')
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = on.has(m.p)
      cb.addEventListener('change', () => {
        if (cb.checked) { if (!shortcuts.some((x) => x.p === m.p)) shortcuts.push({ p: m.p, l: m.l, ic: m.ic || '', e: m.e || '' }) }
        else shortcuts = shortcuts.filter((x) => x.p !== m.p)
        saveShortcuts(); renderBar()
      })
      const t = document.createElement('span'); t.textContent = m.l
      lb.appendChild(cb); lb.appendChild(iconEl(m)); lb.appendChild(t)
      box.appendChild(lb)
    })
    if (!box.children.length) box.innerHTML = '<div class="empty">찾는 메뉴가 없어요</div>'
  }
  // main.js 가 에디냥 창의 메뉴 목록을 넣어준다
  window.__ediMenus = (list) => {
    menus = Array.isArray(list) ? list.filter((m) => m && typeof m.p === 'string' && typeof m.l === 'string') : []
    // 이름·아이콘이 바뀐 메뉴는 바로가기에도 반영
    let changed = false
    shortcuts.forEach((s) => { const m = menus.find((x) => x.p === s.p); if (m && (m.l !== s.l || (m.ic || '') !== s.ic)) { s.l = m.l; s.ic = m.ic || ''; s.e = m.e || ''; changed = true } })
    if (changed) { saveShortcuts(); renderBar() }
    renderPicker()
  }
  document.addEventListener('mousedown', closePicker)
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker() })

  function findLiveEnd() {
    const el = Array.from(document.querySelectorAll('button,a,span,div,p')).find((x) => x.childElementCount === 0 && (x.textContent || '').trim() === '라이브 종료' && x.offsetWidth > 0)
    return el ? (el.closest('button') || el) : null
  }
  function placeMenuBar(onAir) {
    const bar = menuBar()
    if (!bar) return
    const end = onAir ? findLiveEnd() : null
    const r = end && end.getBoundingClientRect()
    if (!r || r.top > 120) { bar.style.display = 'none'; closePicker(); return } // 위쪽 막대에 "라이브 종료" 가 있는 방송 화면일 때만
    bar.style.display = 'flex'
    const LOGO = 120 // 왼쪽 로고 자리는 비워둔다
    const room = Math.max(40, r.left - 12 - LOGO)
    bar.style.maxWidth = room + 'px' // 바로가기가 많으면 옆으로 밀어서 본다
    const w = bar.offsetWidth, h = bar.offsetHeight
    const left = Math.max(LOGO, Math.min(r.left - 12 - w, (window.innerWidth - w) / 2))
    bar.style.left = Math.round(left) + 'px'
    bar.style.top = Math.max(4, Math.round(r.top + (r.height - h) / 2)) + 'px'
    placePicker()
  }

  // 🎁 선물 이펙트 — 스푼 모바일처럼 선물을 받으면 가운데 방송 화면 위에 선물 애니메이션을 크게 (main.js 가 넣어준다)
  //  · 스푼 원본 애니메이션(lottie)이 있으면 그걸로, 없으면 선물 그림을 크게 튀어나오게
  //  · 한 번에 하나씩 차례로 · 같은 사람이 같은 선물을 연달아 보내면 콤보 숫자만 올라간다
  const giftQ = []
  let giftCur = null
  function giftCss() {
    if (document.getElementById('__ediGiftCss')) return
    const st = document.createElement('style')
    st.id = '__ediGiftCss'
    st.textContent = [
      '#__ediGift{position:fixed;z-index:2147483640;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden}',
      '#__ediGift .anim{position:relative;display:flex;align-items:center;justify-content:center}',
      '#__ediGift .anim svg{width:100%!important;height:100%!important}',
      '#__ediGift .anim img{max-width:70%;max-height:70%;object-fit:contain;animation:__ediRise 3s cubic-bezier(.2,.8,.3,1) forwards;filter:drop-shadow(0 10px 30px rgba(0,0,0,.45))}',
      '#__ediGift .cap{position:absolute;left:4%;bottom:7%;display:flex;align-items:center;gap:10px;padding:7px 16px 7px 7px;border-radius:999px;background:linear-gradient(90deg,rgba(124,58,237,.92),rgba(236,72,153,.85));color:#fff;font:800 14px/1.3 "Segoe UI",sans-serif;max-width:88%;word-break:keep-all;box-shadow:0 8px 24px rgba(0,0,0,.4);animation:__ediCapUp .5s cubic-bezier(.2,.9,.3,1.2)}',
      '#__ediGift .cap .th{width:40px;height:40px;flex:none;border-radius:50%;background:rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center;font-size:22px;overflow:hidden}',
      '#__ediGift .cap .th img{width:34px;height:34px;object-fit:contain;animation:none;filter:none;max-width:none;max-height:none}',
      '#__ediGift .cap .tx{min-width:0}',
      '#__ediGift .cap .tx small{display:block;font-weight:600;font-size:12px;opacity:.85}',
      '#__ediGift.out .cap{animation:__ediCapAway .4s ease forwards}',
      '#__ediGift .cap b{color:#fde68a}',
      '#__ediGift .combo{display:inline-block;margin-left:8px;color:#fde047;font-size:22px;font-style:italic;text-shadow:0 2px 6px rgba(0,0,0,.4)}',
      '#__ediGift .combo.bump{animation:__ediBump .3s ease}',
      '#__ediGift.out .anim{animation:__ediOut .35s ease forwards}',
      '@keyframes __ediPop{0%{transform:scale(.2);opacity:0}14%{transform:scale(1.12);opacity:1}22%{transform:scale(.96)}30%{transform:scale(1)}85%{transform:scale(1) translateY(-4%);opacity:1}100%{transform:scale(1.05) translateY(-8%);opacity:0}}',
      '@keyframes __ediCapUp{from{transform:translateY(160%);opacity:0}to{transform:none;opacity:1}}',
      '@keyframes __ediCapAway{to{transform:translateY(-60%);opacity:0}}',
      '@keyframes __ediRise{0%{transform:translateY(60%) scale(.5);opacity:0}25%{transform:translateY(-6%) scale(1.08);opacity:1}35%{transform:translateY(0) scale(1)}80%{transform:translateY(-6%) scale(1);opacity:1}100%{transform:translateY(-30%) scale(1.02);opacity:0}}',
      '@keyframes __ediBump{0%{transform:scale(1)}50%{transform:scale(1.5)}100%{transform:scale(1)}}',
      '@keyframes __ediOut{to{opacity:0}}',
    ].join('')
    ;(document.head || document.documentElement).appendChild(st)
  }
  // 가운데 방송 화면 칸 (왼쪽 방송하기 칸 바로 옆) — 못 찾으면 창 가운데
  function giftArea() {
    try {
      if (slotEl && slotEl.isConnected && slotEl.parentElement) {
        const sibs = Array.from(slotEl.parentElement.children).filter((c) => c !== slotEl && c.offsetWidth > 120 && c.offsetHeight > 200)
        const mid = sibs.find((c) => c.getBoundingClientRect().left >= slotEl.getBoundingClientRect().right - 2 && !/청취자/.test((c.textContent || '').slice(0, 400))) || sibs[0]
        if (mid) {
          const r = mid.getBoundingClientRect()
          const right = sibs.find((c) => c !== mid && c.getBoundingClientRect().left >= r.right - 2) // 오른쪽 청취자 칸
          const rr = right ? right.getBoundingClientRect() : null
          return { x: r.left, y: Math.max(0, r.top), w: r.width, h: Math.min(r.height, window.innerHeight - Math.max(0, r.top)), el: mid,
            side: rr && rr.width > 120 ? { x: rr.left, y: Math.max(0, rr.top), w: rr.width, h: Math.min(rr.height, window.innerHeight - Math.max(0, rr.top)) } : null }
        }
      }
    } catch (_) {}
    const w = Math.min(window.innerWidth, 600), h = Math.min(window.innerHeight, 800)
    return { x: (window.innerWidth - w) / 2, y: (window.innerHeight - h) / 2, w, h }
  }
  // 💬 선물 애니메이션이 나오는 동안 방송 화면 칸의 내용(프로필·숫자·채팅·입력창)만 감춘다 — 배경은 그대로
  //  · 칸 안을 위에서부터 훑으면서, 칸의 30% 이상을 차지하는 큰 칸(배경·채팅 목록 같은 틀)은 남기고 그 안으로 들어가고,
  //    그보다 작은 것(프로필·숫자 알약·채팅 한 줄·버튼 등)은 통째로 잠깐 안 보이게 한다 → 끝나면 원래대로
  let chatHidden = null
  function hideChat(col) {
    if (chatHidden || !col) return
    try {
      if (!document.getElementById('__ediChatHideCss')) {
        const st = document.createElement('style'); st.id = '__ediChatHideCss'
        st.textContent = '.__ediHid{visibility:hidden!important}'
        ;(document.head || document.documentElement).appendChild(st)
      }
      const cr = col.getBoundingClientRect(), A = Math.max(1, cr.width * cr.height), list = []
      const walk = (el, depth) => {
        for (const c of Array.from(el.children)) {
          if (c.id && c.id.indexOf('__edi') === 0) continue
          const r = c.getBoundingClientRect(), area = r.width * r.height
          if (area <= 0) continue
          if (area >= A * 0.3 && depth < 12) walk(c, depth + 1) // 큰 틀(배경 등)은 남기고 안쪽만
          else if (!c.classList.contains('__ediHid')) { c.classList.add('__ediHid'); list.push(c) }
        }
      }
      walk(col, 0)
      chatHidden = list
    } catch (_) { chatHidden = null }
  }
  function showChat() {
    if (!chatHidden) return
    const list = chatHidden; chatHidden = null
    list.forEach((c) => { try { c.classList.remove('__ediHid') } catch (_) {} })
  }
  const giftKey = (g) => g.nick + '|' + g.sticker

  // 📸 선물이 나오는 동안 오른쪽 청취자 칸 가운데에 큰 캡처 버튼을 띄운다 (애니메이션이 끝나고 조금 뒤에 사라짐)
  let capBtnTimer = null
  function showCapBtn() {
    clearTimeout(capBtnTimer)
    let b = document.getElementById('__ediCapBtn')
    if (!b) {
      if (!document.getElementById('__ediCapBtnCss')) {
        const st = document.createElement('style'); st.id = '__ediCapBtnCss'
        st.textContent = '#__ediCapBtn{all:unset;position:fixed;z-index:2147483645;transform:translate(-50%,-50%);cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:6px;padding:18px 26px;border-radius:22px;background:linear-gradient(135deg,#7c3aed,#ec4899);color:#fff;font:800 16px/1.2 "Segoe UI",sans-serif;box-shadow:0 10px 30px rgba(124,58,237,.45);animation:__ediCapIn .3s ease,__ediCapPulse 1.4s ease-in-out .3s infinite}' +
          '#__ediCapBtn b{font-size:40px;line-height:1}#__ediCapBtn small{font-weight:600;font-size:11.5px;opacity:.9}#__ediCapBtn:hover{filter:brightness(1.08)}#__ediCapBtn:active{transform:translate(-50%,-50%) scale(.95)}' +
          '@keyframes __ediCapIn{from{opacity:0;transform:translate(-50%,-40%) scale(.8)}to{opacity:1;transform:translate(-50%,-50%)}}' +
          '@keyframes __ediCapPulse{0%,100%{box-shadow:0 10px 30px rgba(124,58,237,.45)}50%{box-shadow:0 10px 40px rgba(236,72,153,.75)}}'
        ;(document.head || document.documentElement).appendChild(st)
      }
      b = document.createElement('button'); b.id = '__ediCapBtn'
      b.innerHTML = '<b>📸</b><span>지금 캡처</span><small>선물 장면 저장 · 복사</small>'
      b.addEventListener('click', (e) => { e.stopPropagation(); captureNow() })
      document.body.appendChild(b)
    }
    const a = giftArea()
    const box = a.side || { x: a.x + a.w + 10, y: a.y, w: Math.max(160, window.innerWidth - (a.x + a.w) - 20), h: a.h }
    b.style.left = Math.round(box.x + box.w / 2) + 'px'
    b.style.top = Math.round(box.y + box.h / 2) + 'px'
  }
  function hideCapBtn(later) {
    clearTimeout(capBtnTimer)
    capBtnTimer = setTimeout(() => { const b = document.getElementById('__ediCapBtn'); if (b) b.remove() }, later || 0)
  }

  // 📐 배경 비율 (⚙️ 설정 탭 › 방송 배경 아래에서 고름 · 이 PC 에 기억 · 공식 에디냥 통합팩과 같은 비율들)
  //   9:16 엘디(기본) / 9:19.5 요즘 폰 … · 원본 = 지금 스푼 배경 사진 비율 그대로
  //   📸 캡처는 방송 화면 가운데를 그 비율로 잘라서 가로 1080 으로 저장 (9:16 → 1080×1920 · 9:19.5 → 1080×2340)
  const CAP_RATIOS = { '원본': null, '1:1': [1, 1], '3:4': [3, 4], '9:16': [9, 16], '2:3': [2, 3], '3:5': [3, 5], '4:5': [4, 5], '9:19.5': [9, 19.5] }
  const capRatio = () => { let v = '9:16'; try { v = localStorage.getItem('edinyang_cap_ratio') || '9:16' } catch (_) {} return v in CAP_RATIOS ? v : '9:16' }
  let bgWH = null, bgWHFor = '' // 원본: 스푼 배경 사진 가로·세로
  function bgSizeOf(u) { if (!u || bgWHFor === u) return; bgWHFor = u; const im = new Image(); im.referrerPolicy = 'no-referrer'; im.onload = () => { if (bgWHFor !== u) return; bgWH = [im.naturalWidth, im.naturalHeight]; const el = document.getElementById('__sCapSz'); if (el) el.textContent = capSizeText() }; im.src = u }
  const capWH = () => { const k = capRatio(); if (k !== '원본') return CAP_RATIOS[k]; return bgWH || [9, 16] }
  function capArea() {
    const a = giftArea(), R = capWH()
    const want = R[0] / R[1]
    let w = a.w, h = a.h
    if (w / h > want) w = h * want; else h = w / want
    return { x: a.x + (a.w - w) / 2, y: a.y + (a.h - h) / 2, w, h }
  }
  const capSizeText = () => { const R = capWH(); return `1080×${Math.round(1080 * R[1] / R[0])}` }
  // 📸 캡처 — main.js 가 방송 화면 칸만 찍어서 저장한다
  function captureNow() {
    if (!ipc) return
    const a = capArea()
    ipc.send('bcast:capture', { x: Math.round(a.x), y: Math.round(a.y), w: Math.round(a.w), h: Math.round(a.h), outW: 1080 })
  }
  window.__ediCaptured = (r) => {
    try {
      // 찰칵 — 화면 칸이 하얗게 번쩍
      const a = capArea(), f = document.createElement('div')
      f.style.cssText = `position:fixed;left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px;background:#fff;opacity:.7;z-index:2147483646;pointer-events:none;transition:opacity .35s ease`
      document.body.appendChild(f); requestAnimationFrame(() => { f.style.opacity = '0' }); setTimeout(() => f.remove(), 400)
      const t = document.createElement('div')
      t.textContent = r && r.ok ? '📸 캡처 저장 · 복사됨 — 사진 › 에디냥 캡처 (누르면 폴더 열기)' : '❌ 캡처 실패: ' + ((r && r.error) || '')
      t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;background:rgba(17,17,17,.88);color:#fff;font:700 13px/1.4 "Segoe UI",sans-serif;padding:9px 16px;border-radius:12px;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.35)'
      if (r && r.ok) t.addEventListener('click', () => { if (ipc) ipc.send('bcast:capture-folder') })
      document.body.appendChild(t); setTimeout(() => t.remove(), 3500)
    } catch (_) {}
  }
  window.__ediGiftFx = (g, anim) => {
    if (!g || !document.body) return
    g.anim = anim || null
    // 지금 보이는 것과 같은 사람·같은 선물이면 콤보만 올린다
    if (giftCur && giftKey(giftCur.g) === giftKey(g)) {
      giftCur.g.combo = Math.max(giftCur.g.combo, g.combo > 1 ? g.combo : giftCur.g.combo + 1)
      const c = giftCur.el.querySelector('.combo')
      if (c) { c.textContent = 'x' + giftCur.g.combo; c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump') }
      giftCur.extend()
      return
    }
    const q = giftQ.find((x) => giftKey(x) === giftKey(g))
    if (q) { q.combo = Math.max(q.combo, g.combo > 1 ? g.combo : q.combo + 1); return }
    giftQ.push(g)
    if (giftQ.length > 15) giftQ.splice(0, giftQ.length - 15) // 너무 많이 밀리면 오래된 것부터 건너뛴다
    if (!giftCur) giftNext()
  }
  function giftNext() {
    const g = giftQ.shift()
    if (!g) { giftCur = null; showChat(); hideCapBtn(3000); return }
    giftCss()
    const a = giftArea()
    hideChat(a.el)
    showCapBtn()
    const el = document.createElement('div')
    el.id = '__ediGift'
    el.style.left = a.x + 'px'; el.style.top = a.y + 'px'; el.style.width = a.w + 'px'; el.style.height = a.h + 'px'
    const size = Math.min(a.w, a.h * 0.85)
    // 스푼 애니메이션은 대부분 폰 화면(세로) 비율로 만들어져 있어서, 세로 애니메이션은 방송 화면 칸을 꽉 채운다 (폰에서 보는 것처럼)
    const aw = g.anim && +g.anim.w, ah = g.anim && +g.anim.h
    const tall = aw > 0 && ah > 0 && ah / aw > 1.15
    // 칸 비율이 애니메이션과 비슷하면 꽉 채우고(가장자리 조금 잘림), 많이 다르면 잘리지 않게 전체를 보여준다
    const fill = tall && Math.min(a.w / a.h, aw / ah) / Math.max(a.w / a.h, aw / ah) > 0.85
    const box = document.createElement('div'); box.className = 'anim'
    if (tall) { box.style.position = 'absolute'; box.style.inset = '0'; box.style.width = '100%'; box.style.height = '100%' }
    else { box.style.width = size + 'px'; box.style.height = size + 'px' }
    // 아래에서 쓱 올라오는 선물 카드 (선물 그림 · 보낸 사람 · 선물 이름 · 콤보)
    const cap = document.createElement('div'); cap.className = 'cap'
    const th = document.createElement('div'); th.className = 'th'
    if (g.image) { const ti = document.createElement('img'); ti.alt = ''; ti.addEventListener('error', () => { th.textContent = '🎁' }); ti.src = g.image; th.appendChild(ti) } else th.textContent = '🎁'
    const tx = document.createElement('div'); tx.className = 'tx'
    const nm = document.createElement('b'); nm.textContent = g.nick || '누군가'
    const sm = document.createElement('small'); sm.textContent = `${g.sticker || '선물'}${g.amount ? ` · ${g.amount}스푼` : ''} 보냈어요`
    tx.appendChild(nm); tx.appendChild(sm)
    const cb = document.createElement('span'); cb.className = 'combo'; cb.textContent = g.combo > 1 ? 'x' + g.combo : ''
    cap.appendChild(th); cap.appendChild(tx); cap.appendChild(cb)
    el.appendChild(box) // 아래 선물 카드(보낸 사람·선물 글씨)는 안 띄운다 — 애니메이션만
    document.getElementById('__ediGift') && document.getElementById('__ediGift').remove()
    document.body.appendChild(el)
    let player = null, timer = null, done = false
    const finish = () => {
      if (done) return; done = true
      clearTimeout(timer)
      el.classList.add('out')
      setTimeout(() => { try { if (player) player.destroy() } catch (_) {} el.remove(); giftNext() }, 350)
    }
    const cur = { g, el, extend: () => {
      // 콤보가 이어지면 조금 더 보여준다 (애니메이션은 다시 처음부터)
      clearTimeout(timer); timer = setTimeout(finish, player ? 9000 : 3000)
      try { if (player) player.goToAndPlay(0, true) } catch (_) {}
      const img = box.querySelector('img'); if (img) { img.style.animation = 'none'; void img.offsetWidth; img.style.animation = '' }
    } }
    giftCur = cur
    const L = window.__ediLottie
    if (g.anim && L && L.loadAnimation) {
      try {
        let base = ''
        try { base = g.lottieUrl ? g.lottieUrl.replace(/[^/]*$/, '') : '' } catch (_) {}
        player = L.loadAnimation({ container: box, renderer: 'svg', loop: false, autoplay: true, animationData: g.anim, assetsPath: base || undefined, rendererSettings: { preserveAspectRatio: tall && fill ? 'xMidYMid slice' : 'xMidYMid meet' } })
        player.addEventListener('complete', finish)
        player.addEventListener('data_failed', finish)
        timer = setTimeout(finish, 9000) // 너무 긴 애니메이션은 9초에서 끊기
        return
      } catch (_) { player = null; box.innerHTML = '' }
    }
    if (g.image) {
      const img = document.createElement('img'); img.alt = ''
      img.addEventListener('error', () => { img.remove(); const t = document.createElement('div'); t.textContent = '🎁'; t.style.cssText = 'font-size:' + Math.round(size * 0.4) + 'px;animation:__ediRise 3s cubic-bezier(.2,.8,.3,1) forwards'; box.appendChild(t) })
      img.src = g.image
      box.appendChild(img)
    } else {
      const t = document.createElement('div'); t.textContent = '🎁'; t.style.cssText = 'font-size:' + Math.round(size * 0.4) + 'px;animation:__ediRise 3s cubic-bezier(.2,.8,.3,1) forwards'; box.appendChild(t)
    }
    timer = setTimeout(finish, 3000)
  }

  // 📦 컨텐츠 — 오른쪽 "실시간 랭킹" 탭을 "컨텐츠"로 바꾸고, 누르면 그 아래 칸에 📊 투표함 · ✉️ 편지함 · ⚡ 퀵 메시지
  //  (스푼 PC 웹에는 없는 모바일 기능 · 진행 중인 투표/편지함은 방송 창 DJ 로그인으로 스푼에 직접 물어봐요 — 공식 에디냥과 같은 방식)
  let playTimer = null, playKind = 'poll', contentsTab = null
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  function patchItemTab() { // (이름은 예전 그대로 — 화면이 다시 그려질 때마다 불림)
    const tabs = [...document.querySelectorAll('button,[role=tab],li,a,div,span')].filter((el) => !el.closest('#__ediContents') && el.children.length <= 2 && /^(실시간 랭킹|컨텐츠)$/.test((el.textContent || '').trim()))
    for (const el of tabs) {
      let tab = el
      while (tab.parentElement && /^(실시간 랭킹|컨텐츠)$/.test((tab.parentElement.textContent || '').trim())) tab = tab.parentElement
      // 위쪽 큰 탭만 (청취자 탭 안의 '실시간 랭킹' 버튼은 제외) — 같은 줄에 '받은 아이템'·'보관함' 탭이 있는 것
      const row = tab.parentElement; if (!row || !/받은 아이템/.test(row.textContent || '') || !/보관함/.test(row.textContent || '')) continue
      if (tab.dataset.ediContents) continue
      tab.dataset.ediContents = '1'; contentsTab = tab
      // 글자(텍스트)만 바꿔요 — 감싸고 있는 칸을 지우면 스푼의 가운데 정렬이 깨져서 글씨가 위로 붙어요
      const tw = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT)
      for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (n.nodeValue.trim() === '실시간 랭킹') { n.nodeValue = n.nodeValue.replace('실시간 랭킹', '컨텐츠'); break } }
      tab.addEventListener('click', () => setTimeout(openContents, 60), true) // 스푼이 탭을 바꾼 뒤 그 아래 칸을 덮어요
      // 다른 탭을 누르면 닫기
      ;[...row.children].forEach((sib) => { if (sib !== tab && !sib.dataset.ediOther) { sib.dataset.ediOther = '1'; sib.addEventListener('click', closeContents, true) } })
    }
    patchSetTab()
    placeContents(); placeSettings()
  }
  // ⚙️ '설정' 탭 — 스푼 '보관함' 탭은 그대로 두고, 그 옆에 '설정' 탭을 하나 더 붙여요
  //   (보관함 탭을 복사해서 글자만 '설정'으로 · 누르면 🖼️ 배경 사진 · 📐 배경 비율 · 📸 선물 스샷 · ✏️ 방제 · 📢 라이브 공지)
  let setTab = null
  function setTabOn(on) { if (setTab) setTab.style.boxShadow = on ? 'inset 0 -2px 0 #ff5a00' : '' }
  function patchSetTab() {
    if (!contentsTab || !contentsTab.isConnected) return
    const row = contentsTab.parentElement; if (!row) return
    if (setTab && setTab.isConnected && setTab.parentElement === row) return
    const keep = [...row.children].find((c) => c !== contentsTab && !c.dataset.ediSetClone && /^보관함$/.test((c.textContent || '').trim()))
    if (!keep) return
    // 다른 탭(받은 아이템)의 모양을 빌려와서 '눌리지 않은 탭' 모양으로
    const plain = [...row.children].find((c) => c !== contentsTab && c !== keep && !c.dataset.ediSetClone && /받은 아이템/.test(c.textContent || '')) || keep
    const t = keep.cloneNode(true)
    t.className = plain.className
    t.removeAttribute('id'); t.removeAttribute('aria-selected'); t.removeAttribute('href')
    t.dataset.ediSetClone = '1'; delete t.dataset.ediOther; delete t.dataset.ediSetOther
    const tw = document.createTreeWalker(t, NodeFilter.SHOW_TEXT)
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (n.nodeValue.trim() === '보관함') { n.nodeValue = n.nodeValue.replace('보관함', '설정'); break } }
    t.style.cursor = 'pointer'
    t.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); closeContents(); setTabOn(true); setTimeout(openSettings, 60) }, true)
    keep.after(t); setTab = t
    // 스푼 탭들(컨텐츠·받은 아이템·보관함)을 누르면 설정 닫기
    ;[...row.children].forEach((sib) => { if (sib !== t && !sib.dataset.ediSetOther) { sib.dataset.ediSetOther = '1'; sib.addEventListener('click', () => { closeSettings() }, true) } })
  }
  function contentsRect() {
    if (!contentsTab || !contentsTab.isConnected) return null
    const row = contentsTab.parentElement, rr = row.getBoundingClientRect()
    // 탭 줄 아래 ~ 오른쪽 칸 끝까지 (탭 줄을 감싼 칸 기준)
    let col = row; for (let i = 0; i < 4 && col.parentElement; i++) { const r = col.parentElement.getBoundingClientRect(); if (r.height > rr.height * 4) { col = col.parentElement; break } col = col.parentElement }
    const cr = col.getBoundingClientRect()
    return { col, x: rr.left, y: rr.bottom, w: rr.width, h: Math.max(200, Math.min(cr.bottom, window.innerHeight) - rr.bottom) }
  }
  function placeContents() {
    const box = document.getElementById('__ediContents'); if (!box) return
    const r = contentsRect(); if (!r) return closeContents()
    Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' })
    // 칸에 transform이 걸려 있으면 fixed 기준이 바뀌어요 — 실제 위치를 재서 맞춰요
    const b = box.getBoundingClientRect(), dx = b.left - r.x, dy = b.top - r.y
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) Object.assign(box.style, { left: (r.x - dx) + 'px', top: (r.y - dy) + 'px' })
  }
  function closeContents() { const b = document.getElementById('__ediContents'); if (b) b.remove(); clearInterval(playTimer); playTimer = null }
  function openContents() {
    if (document.getElementById('__ediContents')) return
    const r = contentsRect(); if (!r) return
    const box = document.createElement('div'); box.id = '__ediContents'
    // 오른쪽 칸 안에 넣고 z-index도 낮게 — 스푼의 투표 결과 같은 팝업이 위에 보이도록 (예전엔 맨 위에 떠서 팝업을 가렸어요)
    box.style.cssText = `position:fixed;z-index:5;background:#fff;color:#111;overflow:hidden;display:flex;flex-direction:column;font:13px/1.5 "Segoe UI","Malgun Gothic",sans-serif`
    const chip = 'padding:7px 14px;border-radius:999px;border:1px solid #d1d5db;font-size:13px;cursor:pointer;background:#fff;white-space:nowrap'
    box.innerHTML = `<div style="display:flex;gap:8px;align-items:center;padding:14px 16px;border-bottom:1px solid #f3f4f6;flex-wrap:wrap">${[['poll', '📊 투표함'], ['mailbox', '✉️ 편지함'], ['quick', '⚡ 퀵 메시지']].map(([k, l]) => `<span data-k="${k}" style="${chip}">${l}</span>`).join('')}<span id="__ctRef" title="새로고침" style="margin-left:auto;font-size:18px;cursor:pointer">↻</span></div><div id="__ediPlayOut" style="padding:12px 16px 18px;flex:1 1 auto;min-height:0;overflow:auto"></div><div id="__ediHkBox" style="flex:0 1 auto;max-height:48%;overflow:auto;border-top:1px solid #e5e7eb;background:#fafafa;padding:10px 16px 14px"></div>`
    ;(r.col && r.col !== document.documentElement ? r.col : document.body).appendChild(box); placeContents()
    box.querySelectorAll('[data-k]').forEach((c) => { c.onclick = () => playOpen(c.dataset.k) })
    box.querySelector('#__ctRef').onclick = () => playOpen(playKind)
    playOpen(playKind)
    hkDraw(); if (ipc) ipc.send('bcast:hk-list') // ⌨️ 아래쪽 단축키 목록은 항상 보여요
  }
  function playOpen(kind) {
    playKind = kind
    const box = document.getElementById('__ediContents'), out = document.getElementById('__ediPlayOut'); if (!box || !out) return
    box.querySelectorAll('[data-k]').forEach((c) => { const on = c.dataset.k === kind; c.style.background = on ? '#111' : '#fff'; c.style.color = on ? '#fff' : '#374151'; c.style.borderColor = on ? '#111' : '#d1d5db' })
    clearInterval(playTimer); playTimer = null
    if (kind === 'quick') return quickDraw(false)
    out.innerHTML = '<div style="color:#64748b">⏳ 불러오는 중…</div>'
    const ch = kind === 'poll' ? 'bcast:poll' : 'bcast:mailbox'
    const load = () => { if (ipc) ipc.send(ch, {}) }
    load(); playTimer = setInterval(load, kind === 'poll' ? 5000 : 8000)
  }
  const inp = 'width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #e5e7eb;border-radius:9px;font:inherit;margin-top:6px'
  const bigBtn = (bg) => `width:100%;margin-top:8px;padding:10px;border-radius:10px;border:none;background:${bg};color:#fff;font-weight:800;cursor:pointer;font:inherit;font-weight:800`
  const resBox = '<div id="__ctRes" style="margin-top:8px;font-size:12px"></div>'
  // 만들기/종료 결과 (스푼이 거절하면 이유를 그대로 보여줘요 — 그걸 보고 보낼 값을 맞춰요)
  window.__ediPlayCreated = (r) => {
    const el = document.getElementById('__ctRes'); if (!el) return
    if (r && r.ok) { el.style.color = '#16a34a'; el.textContent = '✅ ' + (r.msg || '완료'); setTimeout(() => playOpen(playKind), 1200) }
    else { el.style.color = '#dc2626'; el.innerHTML = '❌ ' + esc((r && r.error) || '실패') + (r && r.body ? `<pre style="white-space:pre-wrap;word-break:break-all;font-size:10px;background:#fef2f2;border-radius:6px;padding:6px;margin:4px 0 0;max-height:120px;overflow:auto">${esc(r.body)}</pre>` : '') }
  }
  const sendPlay = (msg) => { const el = document.getElementById('__ctRes'); if (el) { el.style.color = '#64748b'; el.textContent = '⏳ 스푼에 보내는 중…' } clearInterval(playTimer); playTimer = null; if (ipc) ipc.send('bcast:play-act', msg) }
  // 📊 투표 — 진행 중이면 선택지·총 투표 수 + 종료, 없으면 만들기
  window.__ediPoll = (r) => {
    const out = document.getElementById('__ediPlayOut'); if (!out || playKind !== 'poll') return
    if (document.activeElement && out.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return // 입력 중엔 다시 그리지 않음
    if (!r || (r.error && !r.poll)) { out.innerHTML = `<div style="color:#dc2626">❌ ${esc((r && r.error) || '실패')}</div>`; return }
    if (!r.poll || !r.poll.id || /END|CLOSE|FINISH|DONE/i.test(r.poll.command || '')) {
      out.innerHTML = `<div style="font-weight:700">○ 진행 중인 투표 없음</div>
        <input id="__pT" placeholder="투표 제목" maxlength="40" style="${inp}">
        <div id="__pOpts">${[1, 2].map((i) => `<input class="__pO" placeholder="선택지 ${i}" maxlength="20" style="${inp}">`).join('')}</div>
        <div id="__pAdd" style="margin-top:6px;color:#7c3aed;font-size:12px;cursor:pointer">＋ 선택지 추가 (최대 5개)</div>
        <button id="__pGo" style="${bigBtn('#db2777')}">투표 시작</button>${resBox}`
      out.querySelector('#__pAdd').onclick = () => { const w = out.querySelector('#__pOpts'); const n = w.querySelectorAll('.__pO').length; if (n >= 5) return; w.insertAdjacentHTML('beforeend', `<input class="__pO" placeholder="선택지 ${n + 1}" maxlength="20" style="${inp}">`) }
      out.querySelector('#__pGo').onclick = () => {
        const title = out.querySelector('#__pT').value.trim(), items = [...out.querySelectorAll('.__pO')].map((x) => x.value.trim()).filter(Boolean)
        if (!title || items.length < 2) return window.__ediPlayCreated({ error: '제목과 선택지 2개 이상을 적어주세요' })
        if (new Set(items).size !== items.length) return window.__ediPlayCreated({ error: '같은 선택지가 있어요 — 선택지는 서로 다르게 적어주세요' })
        sendPlay({ act: 'poll-create', title, items })
      }
      return
    }
    const d = r.detail || {}
    const raw = (d.items || d.options || r.poll.options || []).slice().sort((a, b) => (Number(a && a.item_order) || 0) - (Number(b && b.item_order) || 0))
    const total = Math.max(Number(r.poll.total) || 0, Number(d.poll_count) || 0)
    out.innerHTML = `<div style="font-weight:700">● ${esc(d.title || r.poll.title || '투표')} <span style="color:#db2777">${total}표</span></div>` +
      (raw.length ? raw.map((o, i) => `<div style="padding:8px 10px;margin:6px 0;border:1px solid #f1f5f9;border-radius:10px;background:#fafafa"><b style="color:#db2777;margin-right:6px">${i + 1}</b>${esc((o && (o.name || o.title)) || o)}${o && o.count != null ? ` <span style="color:#64748b;float:right">${Number(o.count)}표</span>` : ''}</div>`).join('') : '') +
      `<button id="__pEnd" style="${bigBtn('#475569')}">투표 종료</button>${resBox}`
    out.querySelector('#__pEnd').onclick = () => sendPlay({ act: 'poll-end', id: r.poll.id })
  }
  const ago = (t) => { const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000); return s < 60 ? '방금' : s < 3600 ? Math.floor(s / 60) + '분 전' : Math.floor(s / 3600) + '시간 전' }
  // ✉️ 편지함 — 진행 중이면 사연 목록 + 닫기, 없으면 열기
  window.__ediMailbox = (r) => {
    const out = document.getElementById('__ediPlayOut'); if (!out || playKind !== 'mailbox') return
    if (document.activeElement && out.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return
    if (!r || (r.error && !r.mailbox)) { out.innerHTML = `<div style="color:#dc2626">❌ ${esc((r && r.error) || '실패')}</div>`; return }
    if (!r.mailbox || !r.mailbox.id || /END|CLOSE|FINISH|DONE/i.test(r.mailbox.command || '')) {
      out.innerHTML = `<div style="font-weight:700">○ 진행 중인 편지함 없음</div>
        <input id="__mT" placeholder="편지함 제목 (예: 신청곡 접수 받아요)" maxlength="40" style="${inp}">
        <button id="__mGo" style="${bigBtn('#db2777')}">편지함 열기</button>${resBox}`
      out.querySelector('#__mGo').onclick = () => { const title = out.querySelector('#__mT').value.trim(); if (!title) return window.__ediPlayCreated({ error: '편지함 제목을 적어주세요' }); sendPlay({ act: 'mailbox-create', title }) }
      return
    }
    const list = (r.messages || []).slice().sort((a, b) => new Date(b.created) - new Date(a.created))
    out.innerHTML = `<div style="font-weight:700">● ${esc(r.mailbox.title || '편지함')} <span style="color:#db2777">${list.length || r.mailbox.count || 0}개</span></div>` +
      `<button id="__mEnd" style="${bigBtn('#475569')}">편지함 닫기</button>${resBox}` +
      (r.error ? `<div style="color:#dc2626;font-size:12px;margin-top:6px">❌ ${esc(r.error)}</div>` : '') +
      `<div style="margin-top:8px">${list.length ? list.map((m) => `<div style="display:flex;gap:8px;padding:8px 0;border-top:1px solid #f1f5f9">${m.is_anonymous || !m.profile_url ? '<div style="width:32px;height:32px;border-radius:50%;background:#e5e7eb;flex-shrink:0;display:flex;align-items:center;justify-content:center">✉️</div>' : `<img src="${esc(m.profile_url)}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;flex-shrink:0">`}<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:12px">${m.is_anonymous ? '익명' : esc(m.nickname || '?')} <span style="color:#94a3b8;font-weight:400">${esc(ago(m.created))}</span></div><div style="white-space:pre-wrap;word-break:break-all">${esc(m.message)}</div></div><div style="align-self:center;flex-shrink:0;display:flex;flex-direction:column;gap:4px">${r.currentId != null && String(r.currentId) === String(m.id) ? '<span style="padding:5px 9px;border-radius:8px;background:#fce7f3;color:#db2777;font-size:11px;font-weight:800;text-align:center">공개 중</span>' : `<button data-mid="${esc(m.id)}" style="padding:5px 9px;border-radius:8px;border:1px solid #f9a8d4;background:#fff;color:#db2777;font:inherit;font-size:11px;font-weight:800;cursor:pointer">공개</button>`}<button data-del="${esc(m.id)}" style="padding:5px 9px;border-radius:8px;border:1px solid #e5e7eb;background:#fff;color:#64748b;font:inherit;font-size:11px;font-weight:800;cursor:pointer">삭제</button></div></div>`).join('') : '<div style="color:#64748b">아직 받은 사연이 없어요</div>'}</div>`
    out.querySelector('#__mEnd').onclick = () => sendPlay({ act: 'mailbox-end', id: r.mailbox.id })
    // 사연 공개 — 시청자 화면에 이 사연이 떠요 (모바일 DJ의 "공개"와 같은 기능)
    out.querySelectorAll('button[data-mid]').forEach((b) => { b.onclick = () => { const n = Number(b.dataset.mid); sendPlay({ act: 'mailbox-show', id: r.mailbox.id, msgId: Number.isFinite(n) ? n : b.dataset.mid }) } })
    // 사연 하나 삭제 — 한 번 누르면 "정말 삭제?"로 바뀌고, 3초 안에 한 번 더 누르면 삭제 (확인 창은 안 띄워요)
    out.querySelectorAll('button[data-del]').forEach((b) => { b.onclick = () => { if (!b.dataset.ok) { b.dataset.ok = '1'; b.textContent = '정말 삭제?'; b.style.background = '#fee2e2'; b.style.color = '#dc2626'; b.style.borderColor = '#fca5a5'; setTimeout(() => { if (b.isConnected) { delete b.dataset.ok; b.textContent = '삭제'; b.style.background = '#fff'; b.style.color = '#64748b'; b.style.borderColor = '#e5e7eb' } }, 3000); return } const n = Number(b.dataset.del); sendPlay({ act: 'mailbox-remove', id: r.mailbox.id, msgId: Number.isFinite(n) ? n : b.dataset.del }) } })
  }
  // ⚙️ 방송 설정 패널 — 공식 에디냥 '사진변경'과 같은 기능 (방송 창 DJ 로그인으로 지금 방송을 바로 바꿔요)
  const SKEY = { title: 'edinyang_saved_titles', welcome_message: 'edinyang_saved_notices' }
  const sLoad = (k) => { try { const a = JSON.parse(localStorage.getItem(SKEY[k]) || '[]'); return Array.isArray(a) ? a : [] } catch (_) { return [] } }
  const sSave = (k, a) => { try { localStorage.setItem(SKEY[k], JSON.stringify(a.slice(0, k === 'title' ? 30 : 20))) } catch (_) {} }
  let setInfo = { photos: [], shots: [] }, setBusy = '', setBusyKey = 'bg'
  function closeSettings() { const b = document.getElementById('__ediSettings'); if (b) b.remove(); setTabOn(false) }
  function placeSettings() {
    const box = document.getElementById('__ediSettings'); if (!box) return
    const r = contentsRect(); if (!r) return closeSettings()
    Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' })
    const b = box.getBoundingClientRect(), dx = b.left - r.x, dy = b.top - r.y
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) Object.assign(box.style, { left: (r.x - dx) + 'px', top: (r.y - dy) + 'px' })
  }
  function openSettings() {
    if (document.getElementById('__ediSettings')) return
    const r = contentsRect(); if (!r) return
    const box = document.createElement('div'); box.id = '__ediSettings'
    box.style.cssText = 'position:fixed;z-index:5;background:#fff;color:#111;overflow:auto;font:13px/1.5 "Segoe UI","Malgun Gothic",sans-serif'
    ;(r.col && r.col !== document.documentElement ? r.col : document.body).appendChild(box); placeSettings()
    setDraw(true)
    if (ipc) ipc.send('bcast:live-info', {})
  }
  const secH = (t, sub) => `<div style="display:flex;align-items:baseline;gap:6px;margin:16px 0 6px"><div style="font-weight:800;font-size:14px">${t}</div>${sub ? `<div style="color:#94a3b8;font-size:11.5px">${sub}</div>` : ''}</div>`
  const setBtn = (bg, fg, bd) => `padding:7px 12px;border-radius:9px;border:1px solid ${bd || bg};background:${bg};color:${fg};font:inherit;font-weight:800;font-size:12px;cursor:pointer;white-space:nowrap`
  function setDraw(loading, keep) {
    const box = document.getElementById('__ediSettings'); if (!box) return
    const kept = keep && box.querySelector('#__sTitle') ? { t: box.querySelector('#__sTitle').value, n: box.querySelector('#__sNotice').value } : null
    if (document.activeElement && box.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName) && !loading) { drawPhotos(); return }
    const I = setInfo
    const chips = (k) => sLoad(k).map((t, i) => `<span data-pick="${k}" data-i="${i}" title="${esc(t)}" style="display:inline-flex;align-items:center;gap:4px;max-width:100%;padding:5px 6px 5px 10px;margin:4px 4px 0 0;border-radius:999px;border:1px solid #e5e7eb;background:#f8fafc;font-size:12px;cursor:pointer"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px">${esc(t.replace(/\n/g, ' '))}</span><b data-unsave="${k}" data-i="${i}" title="저장 목록에서 빼기" style="color:#94a3b8;padding:0 4px">×</b></span>`).join('')
    box.innerHTML = `<div style="display:flex;align-items:center;gap:8px;padding:14px 16px;border-bottom:1px solid #f3f4f6;position:sticky;top:0;background:#fff;z-index:1"><div style="font-weight:800;font-size:15px">⚙️ 방송 설정</div><div style="color:#94a3b8;font-size:11.5px">지금 방송을 바로 바꿔요</div><span id="__sRef" title="새로고침" style="margin-left:auto;font-size:18px;cursor:pointer">↻</span></div>
      <div style="padding:0 16px 18px">
        ${loading ? '<div style="color:#64748b;margin-top:12px">⏳ 불러오는 중…</div>' : I.error ? `<div style="margin-top:12px;padding:9px 11px;border-radius:10px;background:#fef2f2;color:#dc2626;font-size:12.5px">❌ ${esc(I.error)}</div>` : ''}
        ${secH('🖼️ 방송 배경', '사진을 누르면 바로 바뀌어요')}
        <div style="display:flex;gap:10px;align-items:center"><div style="width:74px;height:74px;border-radius:12px;background:#f1f5f9 center/cover no-repeat;${I.bg ? `background-image:url('${esc(I.bg)}');` : ''}flex-shrink:0;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:11px">${I.bg ? '' : '없음'}</div><div style="flex:1;min-width:0"><div style="font-size:12px;color:#64748b">지금 배경</div><label style="${setBtn('#db2777', '#fff')};display:inline-block;margin-top:6px">＋ 사진 넣기<input id="__sFile" type="file" accept="image/*" multiple style="display:none"></label></div></div>
        <div id="__sPhotos" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px;margin-top:10px"></div>
        <div id="__sRes_bg" style="font-size:12px;margin-top:6px"></div>
        ${secH('📐 배경 비율', '📸 캡처 그림')}
        <div style="display:flex;flex-wrap:wrap;gap:6px">${Object.keys(CAP_RATIOS).map((k) => `<button data-ratio="${k}" title="${k === '원본' ? '지금 스푼 배경 사진 비율 그대로' : k === '9:16' ? '엘디 720×1280' : k === '9:19.5' ? '요즘 폰 화면' : ''}" style="${capRatio() === k ? setBtn('#111', '#fff') : setBtn('#fff', '#374151', '#d1d5db')}">${k}${k === '9:16' ? ' · 엘디' : ''}</button>`).join('')}</div>
        <div style="color:#64748b;font-size:12px;margin-top:6px">📸 캡처 크기: <b id="__sCapSz">${esc(capSizeText())}</b>${capRatio() === '원본' ? ' · 지금 스푼 배경 사진 비율 그대로' : ''}</div>
        ${secH(`📸 선물 스샷 <span style="color:#94a3b8;font-weight:600;font-size:12px">${(I.shots || []).length}/10</span>`, '누르면 바로 바뀌어요')}
        <div id="__sShots" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px"></div>
        <div style="color:#94a3b8;font-size:11.5px;margin-top:6px">최대 10장 · 넘으면 오래된 것부터 이 목록에서만 빠져요 (사진 › 에디냥 캡처 폴더 파일은 그대로)</div>
        <div id="__sRes_shot" style="font-size:12px;margin-top:6px"></div>
        ${secH('✏️ 방제', '60자')}
        <input id="__sTitle" maxlength="60" value="${esc(I.title || '')}" placeholder="방송 제목" style="${inp}">
        <div style="display:flex;gap:6px;margin-top:8px"><button id="__sTitleGo" style="${setBtn('#db2777', '#fff')};flex:1">방제 바꾸기</button><button data-save="title" style="${setBtn('#fff', '#475569', '#d1d5db')}">☆ 저장</button></div>
        <div>${chips('title')}</div>
        <div id="__sRes_title" style="font-size:12px;margin-top:6px"></div>
        ${secH('📢 라이브 공지', '1000자')}
        <textarea id="__sNotice" maxlength="1000" rows="5" placeholder="라이브 공지" style="${inp};resize:vertical">${esc(I.notice || '')}</textarea>
        <div style="display:flex;gap:6px;margin-top:8px"><button id="__sNoticeGo" style="${setBtn('#db2777', '#fff')};flex:1">공지 바꾸기</button><button data-save="welcome_message" style="${setBtn('#fff', '#475569', '#d1d5db')}">☆ 저장</button></div>
        <div>${chips('welcome_message')}</div>
        <div id="__sRes_welcome_message" style="font-size:12px;margin-top:6px"></div>
      </div>`
    if (kept) { box.querySelector('#__sTitle').value = kept.t; box.querySelector('#__sNotice').value = kept.n }
    drawPhotos()
    box.querySelector('#__sRef').onclick = () => { setDraw(true); if (ipc) ipc.send('bcast:live-info', {}) }
    box.querySelectorAll('[data-ratio]').forEach((b) => { b.onclick = () => { try { localStorage.setItem('edinyang_cap_ratio', b.dataset.ratio) } catch (_) {} setDraw(false, true) } })
    box.querySelector('#__sFile').onchange = (ev) => {
      const files = [...(ev.target.files || [])].slice(0, 10); ev.target.value = ''
      files.forEach((f) => { if (f.size > 15 * 1024 * 1024) return setRes('bg', { error: `${f.name} — 사진이 너무 커요` }); const rd = new FileReader(); rd.onload = () => { if (ipc) ipc.send('bcast:bg-add', { name: f.name, data: rd.result }) }; rd.readAsDataURL(f) })
    }
    const go = (k, el) => { const v = el.value; if (!v.trim()) return setRes(k, { error: k === 'title' ? '방제를 적어주세요' : '공지를 적어주세요' }); setRes(k, { busy: true }); if (ipc) ipc.send('bcast:live-field', { key: k, value: v }) }
    box.querySelector('#__sTitleGo').onclick = () => go('title', box.querySelector('#__sTitle'))
    box.querySelector('#__sNoticeGo').onclick = () => go('welcome_message', box.querySelector('#__sNotice'))
    box.querySelectorAll('[data-save]').forEach((b) => { b.onclick = () => { const k = b.dataset.save, v = (k === 'title' ? box.querySelector('#__sTitle') : box.querySelector('#__sNotice')).value.trim(); if (!v) return; const a = sLoad(k).filter((x) => x !== v); a.unshift(v); sSave(k, a); setDraw(false, true); setRes(k, { ok: true, msg: '저장했어요 — 아래 목록을 누르면 칸에 들어가요' }) } })
    box.querySelectorAll('[data-pick]').forEach((c) => { c.onclick = (ev) => { if (ev.target.dataset.unsave) return; const k = c.dataset.pick, v = sLoad(k)[Number(c.dataset.i)]; if (v == null) return; const el = k === 'title' ? box.querySelector('#__sTitle') : box.querySelector('#__sNotice'); el.value = v; el.focus() } })
    box.querySelectorAll('[data-unsave]').forEach((x) => { x.onclick = (ev) => { ev.stopPropagation(); const k = x.dataset.unsave, a = sLoad(k); a.splice(Number(x.dataset.i), 1); sSave(k, a); setDraw(false, true) } })
  }
  function drawPhotos() { drawGrid('__sPhotos', setInfo.photos || [], 'bg', '＋ 사진 넣기로 배경 사진을 넣어두면 여기서 바로 바꿀 수 있어요'); drawGrid('__sShots', setInfo.shots || [], 'shot', '방송 창 위쪽 📸 캡처를 누르면 여기에 들어와요') }
  function drawGrid(gid, ps, rk, empty) {
    const w = document.getElementById(gid); if (!w) return
    w.innerHTML = ps.length ? ps.map((p) => `<div data-ph="${esc(p.id)}" title="${esc(p.name)} — 누르면 방송 배경으로" style="position:relative;cursor:pointer;border-radius:10px;overflow:hidden;border:2px solid ${p.cur ? '#db2777' : '#e5e7eb'};aspect-ratio:1/1;background:#f1f5f9 url('${esc(p.thumb)}') center/cover no-repeat">${setBusy === p.id ? '<div style="position:absolute;inset:0;background:rgba(255,255,255,.7);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800">바꾸는 중…</div>' : ''}${p.cur ? '<div style="position:absolute;left:4px;top:4px;padding:1px 6px;border-radius:6px;background:#db2777;color:#fff;font-size:10px;font-weight:800">적용</div>' : ''}<b data-phdel="${esc(p.id)}" title="지우기" style="position:absolute;right:3px;top:3px;width:20px;height:20px;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-size:12px;line-height:20px;text-align:center">×</b><div style="position:absolute;left:0;right:0;bottom:0;padding:2px 5px;background:linear-gradient(transparent,rgba(0,0,0,.6));color:#fff;font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.name)}</div></div>`).join('') : `<div style="grid-column:1/-1;color:#94a3b8;font-size:12px">${empty}</div>`
    w.querySelectorAll('[data-ph]').forEach((d) => { d.onclick = (ev) => {
      if (ev.target.dataset.phdel) {
        ev.stopPropagation(); const b = ev.target
        if (!b.dataset.ok) { b.dataset.ok = '1'; b.style.background = '#dc2626'; b.textContent = '?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.ok; b.style.background = 'rgba(0,0,0,.55)'; b.textContent = '×' } }, 3000); return }
        if (ipc) ipc.send('bcast:bg-del', { id: d.dataset.ph }); return
      }
      if (setBusy) return
      setBusy = d.dataset.ph; setBusyKey = rk; drawPhotos(); setRes(rk, { busy: true })
      if (ipc) ipc.send('bcast:bg-apply', { id: d.dataset.ph })
    } })
  }
  function setRes(k, r) {
    const el = document.getElementById('__sRes_' + k); if (!el) return
    if (r.busy) { el.style.color = '#64748b'; el.textContent = '⏳ 스푼에 보내는 중…'; return }
    el.style.color = r.ok ? '#16a34a' : '#dc2626'; el.textContent = (r.ok ? '✅ ' : '❌ ') + (r.msg || r.error || (r.ok ? '완료' : '실패'))
  }
  window.__ediLiveInfo = (r) => { setInfo = r || { photos: [] }; bgSizeOf(setInfo.bg); setDraw(false) }
  window.__ediBgList = (r) => {
    setInfo.photos = (r && r.photos) || []; if (r && r.shots) setInfo.shots = r.shots
    const box = document.getElementById('__ediSettings'), n = box && box.querySelector('#__sShots')
    if (n && n.previousElementSibling && r && r.shots) { const c = n.previousElementSibling.querySelector('span'); if (c) c.textContent = `${r.shots.length}/10` }
    drawPhotos(); if (r && r.error) setRes('bg', { error: r.error })
  }
  window.__ediLiveDone = (r) => {
    if (!r) return
    if (r.key === 'bg') { setBusy = ''; if (r.photos) setInfo.photos = r.photos; if (r.shots) setInfo.shots = r.shots; drawPhotos(); setRes(setBusyKey, r); if (r.ok && ipc) setTimeout(() => ipc.send('bcast:live-info', {}), 1500); return }
    setRes(r.key, r)
    if (r.ok) { if (r.key === 'title') setInfo.title = document.getElementById('__sTitle') ? document.getElementById('__sTitle').value : setInfo.title; else setInfo.notice = document.getElementById('__sNotice') ? document.getElementById('__sNotice').value : setInfo.notice }
  }
  // ⚡ 퀵 메시지 — 스푼 퀵 메시지(3개)와 따로, 개수 제한 없이 만들어 두고 누르면 DJ 계정으로 채팅
  //    (이 PC에 저장 · 제목 10자 · 내용 200자 — 스푼 퀵 메시지와 같은 길이)
  const QKEY = 'edinyang_quick_msgs'
  const qLoad = () => { try { const a = JSON.parse(localStorage.getItem(QKEY) || '[]'); return Array.isArray(a) ? a : [] } catch (_) { return [] } }
  const qSave = (a) => { try { localStorage.setItem(QKEY, JSON.stringify(a)) } catch (_) {} qReport(a) }
  const qReport = (a) => { if (ipc) ipc.send('bcast:quick-keys', (a || qLoad()).filter((q) => q.key && q.text)) } // 단축키는 PC판(main)이 받아서 처리
  setTimeout(() => qReport(), 1500)
  function quickDraw(edit) {
    const out = document.getElementById('__ediPlayOut'); if (!out || playKind !== 'quick') return
    const list = qLoad()
    if (!edit) {
      out.innerHTML = `<div style="display:flex;align-items:center"><div style="font-weight:700;flex:1">⚡ 퀵 메시지 <span style="color:#94a3b8;font-weight:400;font-size:12px">누르면 바로 채팅으로 나가요</span></div><span id="__qEdit" style="cursor:pointer;color:#7c3aed;font-size:12px;font-weight:700">✏️ 편집</span></div>` +
        (list.length ? `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">${list.map((q, i) => `<button data-q="${i}" title="${esc(q.text)}" style="padding:8px 14px;border-radius:999px;border:1px solid #d1d5db;background:#fff;color:#111;font:inherit;font-weight:700;cursor:pointer">${esc(q.title || q.text.slice(0, 10))}${q.key ? ` <span style="color:#94a3b8;font-weight:400;font-size:11px">${esc(q.key)}</span>` : ''}</button>`).join('')}</div>` : '<div style="color:#64748b;margin-top:10px">아직 없어요 — ✏️ 편집에서 만들어 주세요</div>') + resBox
      out.querySelector('#__qEdit').onclick = () => quickDraw(true)
      out.querySelectorAll('button[data-q]').forEach((b) => { b.onclick = () => qSend(list[Number(b.dataset.q)]) })
      return
    }
    const row = (q, i) => `<div class="__qRow" style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-top:8px;background:#fafafa"><div style="display:flex;align-items:center;font-size:12px;font-weight:700">${i + 1}. 제목<span class="__qDel" style="margin-left:auto;color:#dc2626;cursor:pointer">삭제</span></div><input class="__qT" maxlength="10" placeholder="제목 (10자)" value="${esc(q.title)}" style="${inp}"><div style="font-size:12px;font-weight:700;margin-top:8px">내용</div><textarea class="__qX" maxlength="200" rows="2" placeholder="퀵 메시지 (200자)" style="${inp};resize:vertical">${esc(q.text)}</textarea><div style="font-size:12px;font-weight:700;margin-top:8px">단축키 <span style="color:#94a3b8;font-weight:400">(칸을 누르고 키를 누르세요 · 지우기는 Backspace)</span></div><input class="__qK" readonly placeholder="예: Ctrl+1, Alt+Q, F2" value="${esc(q.key || '')}" style="${inp};cursor:pointer"></div>`
    out.innerHTML = `<div style="font-weight:700">✏️ 퀵 메시지 편집</div><div id="__qRows">${(list.length ? list : [{ title: '', text: '' }]).map(row).join('')}</div>` +
      `<div id="__qAdd" style="margin-top:8px;color:#7c3aed;font-size:12px;cursor:pointer;font-weight:700">＋ 퀵 메시지 추가</div>` +
      `<button id="__qSave" style="${bigBtn('#db2777')}">저장</button><button id="__qCancel" style="${bigBtn('#94a3b8')}">취소</button>`
    const wrap = out.querySelector('#__qRows')
    const renum = () => [...wrap.querySelectorAll('.__qRow')].forEach((r, i) => { r.firstChild.firstChild.nodeValue = `${i + 1}. 제목` })
    const bindDel = () => {
      wrap.querySelectorAll('.__qDel').forEach((d) => { d.onclick = () => { d.closest('.__qRow').remove(); renum() } })
      wrap.querySelectorAll('.__qK').forEach((k) => {
        k.onfocus = () => { if (ipc) ipc.send('bcast:hk-capture', true) }
        k.onblur = () => { if (ipc) ipc.send('bcast:hk-capture', false) }
        k.onkeydown = (e) => {
          e.preventDefault(); e.stopPropagation()
          if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Escape') { k.value = ''; return }
          const c = keyCombo(e); if (!c) return
          if (!c.ok) { k.value = ''; k.placeholder = '숫자 · F1~F12 · Ctrl/Alt+숫자·영문만 돼요'; return }
          wrap.querySelectorAll('.__qK').forEach((o) => { if (o !== k && o.value === c.name) o.value = '' }) // 같은 단축키는 하나만
          k.value = c.name
        }
      })
    }
    bindDel()
    out.querySelector('#__qAdd').onclick = () => { wrap.insertAdjacentHTML('beforeend', row({ title: '', text: '' }, wrap.querySelectorAll('.__qRow').length)); bindDel() }
    out.querySelector('#__qCancel').onclick = () => quickDraw(false)
    out.querySelector('#__qSave').onclick = () => {
      const a = [...wrap.querySelectorAll('.__qRow')].map((r) => ({ title: r.querySelector('.__qT').value.trim().slice(0, 10), text: r.querySelector('.__qX').value.trim().slice(0, 200), key: r.querySelector('.__qK').value || '' })).filter((q) => q.text)
      qSave(a); quickDraw(false)
    }
  }
  // ⌨️ 단축키 — Ctrl/Alt 를 같이 누르거나 F1~F12 (그냥 글자 키는 채팅 칠 때 겹쳐서 안 받아요) · 방송 창이 앞에 있을 때만 동작
  function keyCombo(e) {
    if (/^(Control|Alt|Shift|Meta)$/.test(e.key)) return null
    const c = e.code || ''
    const k = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^Numpad\d$/.test(c) ? 'Num' + c.slice(6) : /^F\d{1,2}$/.test(c) ? c : null
    if (!k) return null
    const name = (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + k
    return { name, ok: e.ctrlKey || e.altKey || /^F\d/.test(k) || (!e.shiftKey && /^(\d|Num\d)$/.test(k)) } // 숫자 하나 · F1~F12 · Ctrl/Alt+숫자·영문
  }
  function qSend(q) {
    if (!q || !ipc) return
    const el = document.getElementById('__ctRes')
    if (el && playKind === 'quick') { el.style.color = '#64748b'; el.textContent = '⏳ 보내는 중…' }
    ipc.send('bcast:quick-send', { title: q.title, message: q.text })
  }
  // (단축키는 PC판(main)이 방송 창 전체에서 받아서 처리해요 — 왼쪽 방송하기 화면을 보고 있어도 동작)
  // 글자 입력칸(채팅 등)에 있을 땐 숫자 하나짜리 단축키는 안 써요 — main 에 알려줘요
  const isTyping = (el) => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|color|file)$/i.test(el.type || '')));
  document.addEventListener('focusin', (e) => { if (ipc) ipc.send('bcast:hk-typing', isTyping(e.target)) }, true)
  document.addEventListener('focusout', () => { setTimeout(() => { if (ipc) ipc.send('bcast:hk-typing', isTyping(document.activeElement)) }, 0) }, true)
  function qToast(t, bad) {
    let d = document.getElementById('__ediQToast')
    if (!d) { d = document.createElement('div'); d.id = '__ediQToast'; document.body.appendChild(d) }
    d.style.cssText = `position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;background:${bad ? 'rgba(185,28,28,.92)' : 'rgba(17,17,17,.88)'};color:#fff;font:700 13px/1.4 "Segoe UI","Malgun Gothic",sans-serif;padding:9px 16px;border-radius:12px;pointer-events:none`
    d.textContent = t; clearTimeout(d._t); d._t = setTimeout(() => d.remove(), 1800)
  }
  window.__ediQuickSent = (r) => {
    const msg = r && r.ok ? '✅ 보냈어요' + (r.title ? ` (${r.title})` : '') : '❌ ' + ((r && r.error) || '실패')
    const el = document.getElementById('__ctRes')
    if (el && playKind === 'quick' && document.getElementById('__ediContents')) { el.style.color = r && r.ok ? '#16a34a' : '#dc2626'; el.textContent = msg }
    else qToast('⚡ ' + msg, !(r && r.ok)) // 컨텐츠 칸이 닫혀 있으면 아래쪽에 잠깐 알림
  }
  // ⌨️ 단축키 목록 (컨텐츠 칸 아래 · 항상 보임) — 퀵 메시지 + 방송하기 화면 켜기/끄기
  //   · 키 칸을 누르고 새 키를 누르면 바꾸기 · Backspace 지우기 · ▶ 바로 실행 · ＋ 추가에서 새로 지정
  let hkData = { toggles: [], quick: [] }, hkAdding = null
  const kbd = 'display:inline-block;min-width:54px;text-align:center;padding:2px 8px;border-radius:7px;border:1px solid #c4b5fd;background:#f3f0ff;color:#5b21b6;font-size:11px;font-weight:800;cursor:pointer;outline:none'
  const smallBtn = 'all:unset;cursor:pointer;padding:2px 7px;border-radius:7px;border:1px solid #e5e7eb;background:#fff;font-size:11px;font-weight:700'
  function hkCaptureEl(el, onKey) {
    el.tabIndex = 0
    el.onclick = () => { el.focus() }
    el.onfocus = () => { el.dataset.old = el.textContent; el.textContent = '키 누르기…'; el.style.background = '#fef3c7'; if (ipc) ipc.send('bcast:hk-capture', true) }
    el.onblur = () => { if (el.textContent === '키 누르기…' || el.textContent === '이 키는 안 돼요') el.textContent = el.dataset.old || '지정'; el.style.background = ''; if (ipc) ipc.send('bcast:hk-capture', false) }
    el.onkeydown = (e) => {
      e.preventDefault(); e.stopPropagation()
      if (e.key === 'Escape') return el.blur()
      if (e.key === 'Backspace' || e.key === 'Delete') { el.dataset.old = '지정'; el.blur(); return onKey('') }
      const c = keyCombo(e); if (!c) return
      if (!c.ok) { el.textContent = '이 키는 안 돼요'; return }
      el.dataset.old = c.name; el.blur(); onKey(c.name)
    }
  }
  function qSetKey(idx, key) {
    const a = qLoad(); if (!a[idx]) return
    if (key) a.forEach((q, i) => { if (i !== idx && q.key === key) q.key = '' })
    a[idx].key = key; qSave(a)
    if (playKind === 'quick' && document.getElementById('__ediContents')) quickDraw(false)
  }
  function hkDraw() {
    const box = document.getElementById('__ediHkBox'); if (!box) return
    const ae = document.activeElement; if (ae && box.contains(ae) && ae.matches && ae.matches('.__hkKey,#__hkNewKey')) return // 키 입력 중엔 그대로
    const ql = qLoad()
    const rows = [
      ...hkData.toggles.map((t) => ({ kind: 't', key: t.key, label: '🎚️ ' + t.label, sel: t.sel })),
      ...ql.map((q, i) => ({ kind: 'q', key: q.key, label: '⚡ ' + (q.title || q.text.slice(0, 10)), idx: i })).filter((r) => r.key),
    ].sort((a, b) => a.key.localeCompare(b.key))
    let add = ''
    if (hkAdding) {
      const opts = [...(hkAdding.toggles || []).map((t, i) => `<option value="t${i}">🎚️ ${esc(t.label)}${t.checked ? ' (켜짐)' : ''}</option>`), ...ql.map((q, i) => `<option value="q${i}">⚡ ${esc(q.title || q.text.slice(0, 10))}</option>`)]
      add = `<div style="display:flex;gap:6px;align-items:center;margin-top:8px"><select id="__hkPick" style="flex:1;min-width:0;padding:5px;border:1px solid #e5e7eb;border-radius:8px;font:inherit;font-size:12px">${opts.length ? opts.join('') : '<option value="">(지정할 게 없어요)</option>'}</select><span id="__hkNewKey" style="${kbd}">지정</span><button id="__hkAddX" style="${smallBtn}">취소</button></div><div style="color:#94a3b8;font-size:11px;margin-top:3px">고르고 → "지정" 누르고 → 키 누르기 (숫자 · F1~F12 · Ctrl/Alt+숫자·영문)</div>`
    }
    box.innerHTML = `<div style="display:flex;align-items:center"><b style="flex:1">⌨️ 단축키</b>${hkAdding ? '' : `<button id="__hkAdd" style="${smallBtn};color:#7c3aed">＋ 추가</button>`}</div>` +
      (rows.length ? rows.map((r, n) => `<div style="display:flex;gap:6px;align-items:center;padding:5px 0;border-top:${n ? '1px solid #f1f5f9' : '0'}"><span class="__hkKey" data-n="${n}" style="${kbd}">${esc(r.key)}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.label)}</span><button class="__hkGo" data-n="${n}" title="지금 실행" style="${smallBtn}">▶</button><button class="__hkDel" data-n="${n}" title="단축키 지우기" style="${smallBtn};color:#dc2626">✕</button></div>`).join('')
        : '<div style="color:#64748b;font-size:12px;margin-top:4px">지정된 단축키가 없어요 — ＋ 추가 또는 왼쪽 방송하기 화면 스위치 옆 ⌨ 로 지정해요</div>') + add
    const setKey = (r, key) => { if (r.kind === 't') { if (ipc) ipc.send('bcast:hk-set', { sel: r.sel, label: r.label.replace(/^🎚️ /, ''), key }) } else qSetKey(r.idx, key) }
    box.querySelectorAll('.__hkKey').forEach((el) => { const r = rows[Number(el.dataset.n)]; hkCaptureEl(el, (key) => { if (key && key !== r.key) { /* 다른 항목이 같은 키를 쓰면 그쪽은 지워져요 */ } setKey(r, key) }) })
    box.querySelectorAll('.__hkGo').forEach((b) => { b.onclick = () => { const r = rows[Number(b.dataset.n)]; if (r.kind === 't') { if (ipc) ipc.send('bcast:hk-run', { sel: r.sel }) } else qSend(ql[r.idx]) } })
    box.querySelectorAll('.__hkDel').forEach((b) => { b.onclick = () => setKey(rows[Number(b.dataset.n)], '') })
    const addB = box.querySelector('#__hkAdd'); if (addB) addB.onclick = () => { hkAdding = { toggles: [] }; hkDraw(); if (ipc) ipc.send('bcast:hk-all') }
    const ax = box.querySelector('#__hkAddX'); if (ax) ax.onclick = () => { hkAdding = null; hkDraw() }
    const nk = box.querySelector('#__hkNewKey')
    if (nk) hkCaptureEl(nk, (key) => {
      const v = (box.querySelector('#__hkPick') || {}).value || ''
      if (!key || !v) return hkDraw()
      const all = hkAdding.toggles || []
      hkAdding = null
      if (v[0] === 't') { const t = all[Number(v.slice(1))]; if (t && ipc) ipc.send('bcast:hk-set', { sel: t.sel, label: t.label, key }) }
      else qSetKey(Number(v.slice(1)), key)
      hkDraw()
    })
  }
  window.__ediHkList = (d) => { hkData = { toggles: (d && d.toggles) || [], quick: (d && d.quick) || [] }; hkDraw() }
  window.__ediHkAllToggles = (l) => { if (!hkAdding) return; hkAdding.toggles = Array.isArray(l) ? l : []; hkDraw() }
  window.__ediQuickClearKey = (key) => { const a = qLoad(); let ch = false; a.forEach((q) => { if (q.key === key) { q.key = ''; ch = true } }); if (ch) { qSave(a); if (playKind === 'quick' && document.getElementById('__ediContents')) quickDraw(false) } }
  window.__ediHkToast = (r) => qToast(r && r.ok ? `🎚️ ${r.label} ${r.checked ? '켜짐' : '꺼짐'}` : '❌ ' + ((r && r.error) || '실패'), !(r && r.ok))
  window.addEventListener('resize', placeContents)

  // 🎁 청취자 목록에서 시청자를 누르면 복권 · 룰렛권을 바로 지급 (에디냥 "실시간 지급"과 같은 기능)
  //  · 메뉴 맨 아래 "스푼 프로필 보기"를 누르면 원래 스푼 동작(프로필 창)으로 넘어가요
  let grantBypass = false
  function listenerRow(t) {
    if (!t || !t.closest || t.closest('#__ediGrant,#__ediPlay,#__ediMenuBar,#__ediContents')) return null
    // 버튼(✕ 닫기 등)·입력칸을 누른 건 청취자 클릭이 아니에요 (퀵 메시지 창 ✕ 누르면 지급 창이 뜨던 문제)
    //  (청취자 줄 자체가 버튼일 수도 있어서 — 작은 버튼(아이콘)만 빼요)
    if (t.closest('input,textarea,select,[role=dialog]')) return null
    const sb = t.closest('button,[role=button]'); if (sb) { const b = sb.getBoundingClientRect(); if (b.width <= 48 && b.height <= 48) return null }
    // 위로 올라가면서 "아바타 이미지 + 짧은 글자"를 가진 줄을 찾고, 그 줄이 "누적 N명/애칭온도"가 있는 청취자 목록 안인지 확인
    let row = null
    for (let el = t, i = 0; el && el !== document.body && i < 8; el = el.parentElement, i++) {
      const r = el.getBoundingClientRect()
      // 아바타 = 28px 이상 정사각형 그림 (✕ 같은 작은 아이콘은 빼요)
      const av = [...el.querySelectorAll('img')].find((im) => { const b = im.getBoundingClientRect(); return b.width >= 28 && Math.abs(b.width - b.height) <= 4 })
      if (r.height >= 36 && r.height <= 120 && av && (el.textContent || '').trim().length <= 60) { row = el; break }
    }
    if (!row || /퀵\s*메시지/.test(row.textContent || '')) return null
    let inList = false
    for (let el = row.parentElement, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++) {
      if (/누적\s*\d+\s*명|애칭온도|현재\s*\d+\s*명/.test((el.textContent || '').slice(0, 300))) { inList = true; break }
    }
    if (!inList) return null
    const lines = (row.innerText || '').split('\n').map((x) => x.trim()).filter((x) => x && !/°C|^\d+$|^(DJ|매니저|팬)$/.test(x))
    return lines[0] ? { row, nick: lines[0] } : null
  }
  // 마우스를 청취자 위에 올리면 접속자 목록을 미리 받아둬요 (누르는 순간 바로 뜨게)
  let prefetchAt = 0
  document.addEventListener('pointerover', (e) => {
    if (!ipc || Date.now() - prefetchAt < 20000) return
    if (!listenerRow(e.target)) return
    prefetchAt = Date.now(); ipc.send('bcast:grant-prefetch')
  }, true)
  document.addEventListener('click', (e) => {
    if (grantBypass || !ipc) return
    const hit = listenerRow(e.target)
    if (!hit) return
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation()
    openGrant(hit)
  }, true)
  function openGrant(hit) {
    let box = document.getElementById('__ediGrant'); if (box) box.remove()
    box = document.createElement('div'); box.id = '__ediGrant'
    const r = hit.row.getBoundingClientRect(), w = Math.min(300, window.innerWidth - 16)
    box.style.cssText = `position:fixed;z-index:2147483646;top:${Math.round(Math.min(r.bottom + 4, window.innerHeight - 300))}px;left:${Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left)))}px;width:${w}px;background:#fff;color:#111;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.25);font:13px/1.5 "Segoe UI","Malgun Gothic",sans-serif;padding:12px`
    box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;font-weight:800">🎁 <span style="flex:1;margin-left:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(hit.nick)}</span><span id="__ediGrantX" style="cursor:pointer;padding:0 4px">✕</span></div><div id="__ediGrantBody" style="margin-top:8px;color:#64748b">⏳ 불러오는 중…</div>`
    document.body.appendChild(box)
    box.querySelector('#__ediGrantX').onclick = () => box.remove()
    box._row = hit.row
    ipc.send('bcast:grant-menu', { nick: hit.nick })
  }
  window.__ediGrantMenu = (m) => {
    const box = document.getElementById('__ediGrant'), body = document.getElementById('__ediGrantBody'); if (!box || !body) return
    const prof = `<div style="margin-top:10px;text-align:right"><span id="__ediGrantProf" style="cursor:pointer;color:#7c3aed;font-size:12px">스푼 프로필 보기 ›</span></div>`
    const bindProf = () => { const p = document.getElementById('__ediGrantProf'); if (p) p.onclick = () => { const row = box._row; box.remove(); grantBypass = true; try { row && row.click() } finally { grantBypass = false } } }
    if (!m || m.error) { body.innerHTML = `<div style="color:#dc2626">❌ ${esc((m && m.error) || '실패')}</div>` + prof; bindProf(); return }
    const btn = 'padding:7px 10px;border-radius:9px;border:1px solid #e5e7eb;background:#f8fafc;font-weight:700;cursor:pointer'
    const num = 'width:52px;padding:6px;border:1px solid #e5e7eb;border-radius:8px;text-align:center'
    body.innerHTML = `<div id="__gTag" style="color:#94a3b8;font-size:11px">${m.tag ? '@' + esc(m.tag) : '⏳ 고유닉 확인 중…'}</div>
      <div style="display:flex;align-items:center;gap:6px;margin-top:8px"><b style="flex:1">🎫 복권</b><input id="__gL" type="number" min="1" value="1" style="${num}"><button data-g="lotto" style="${btn}">지급</button></div>
      ${(m.roulettes || []).length ? `<div style="display:flex;align-items:center;gap:6px;margin-top:8px"><select id="__gRi" style="flex:1;min-width:0;padding:6px;border:1px solid #e5e7eb;border-radius:8px">${m.roulettes.map((n, i) => `<option value="${i + 1}">🎡 룰렛${i + 1}${n ? ' ' + esc(n) : ''}</option>`).join('')}</select><input id="__gR" type="number" min="1" value="1" style="${num}"><button data-g="roulette" style="${btn}">지급</button></div>` : '<div style="margin-top:8px;color:#94a3b8;font-size:12px">🎡 등록된 룰렛이 없어요</div>'}
      <div id="__gOut" style="margin-top:8px;font-size:12px;color:#16a34a"></div>` + prof
    bindProf()
    box._tag = m.tag || ''; box._nick = m.nick
    const setBtns = () => body.querySelectorAll('button[data-g]').forEach((b) => { b.disabled = !box._tag; b.style.opacity = box._tag ? '1' : '.5' })
    box._setTag = (t) => { box._tag = t; const el = document.getElementById('__gTag'); if (el) el.textContent = '@' + t; setBtns() }
    setBtns()
    body.querySelectorAll('button[data-g]').forEach((b) => {
      b.onclick = () => {
        if (!box._tag) return
        const kind = b.dataset.g
        const amount = Math.max(1, Math.floor(Number(document.getElementById(kind === 'lotto' ? '__gL' : '__gR').value) || 1))
        const idx = kind === 'roulette' ? Number(document.getElementById('__gRi').value) : 0
        document.getElementById('__gOut').style.color = '#64748b'; document.getElementById('__gOut').textContent = '⏳ 지급 중…'
        ipc.send('bcast:grant', { kind, tag: box._tag, nick: m.nick, idx, amount })
      }
    })
  }
  // 고유닉이 나중에 확인되면 버튼을 켜요 (못 찾으면 안내)
  window.__ediGrantTag = (r) => {
    const box = document.getElementById('__ediGrant'); if (!box || !box._setTag) return
    if (r && r.tag) return box._setTag(r.tag)
    const el = document.getElementById('__gTag'); if (!el) return
    el.style.color = '#dc2626'
    el.innerHTML = '❌ ' + esc((r && r.error) || '고유닉을 못 찾았어요') + ' <span id="__gRetry" style="cursor:pointer;color:#7c3aed;margin-left:4px">다시 시도</span>'
    const rt = document.getElementById('__gRetry')
    if (rt) rt.onclick = () => { el.style.color = '#94a3b8'; el.textContent = '⏳ 고유닉 확인 중…'; ipc.send('bcast:grant-menu', { nick: box._nick, retryOnly: true }) }
  }
  window.__ediGrantDone = (r) => {
    const out = document.getElementById('__gOut'); if (!out) return
    out.style.color = r && r.ok ? '#16a34a' : '#dc2626'
    out.textContent = r && r.ok ? '✅ ' + r.msg : '❌ ' + ((r && r.error) || '실패')
    // 지급되면 잠깐 결과만 보여주고 저절로 닫혀요
    if (r && r.ok) { const box = document.getElementById('__ediGrant'); setTimeout(() => { if (box && box.isConnected && document.getElementById('__gOut') === out) box.remove() }, 1200) }
  }

  setInterval(() => { try { reportSlot() } catch (_) {} try { placeMenuBar(lastSlot && lastSlot !== 'null') } catch (_) {} try { placeContents() } catch (_) {} }, 500)
  window.addEventListener('resize', () => { try { reportSlot() } catch (_) {} try { placeMenuBar(lastSlot && lastSlot !== 'null') } catch (_) {} })
  let hideTimer = null
  // 📊 스푼 투표 창 아래의 "투표 종료 · 투표하기" 버튼 줄은 통째로 감춰요
  //    (스푼 쪽 투표 종료로 끝내면 방송 창이 하얗게 멈춰서 — 투표는 오른쪽 컨텐츠 › 투표 종료로만 끝내요)
  function hideSpoonPollEnd() {
    const norm = (el) => (el.textContent || '').replace(/\s+/g, '')
    for (const el of document.querySelectorAll('button,[role=button],div,span,a')) {
      if (el.children.length > 2 || el.dataset.ediPollEnd || el.closest('[id^="__edi"]')) continue
      const t = norm(el); if (t !== '투표종료' && t !== '투표하기') continue
      let btn = el; while (btn.parentElement && norm(btn.parentElement) === t) btn = btn.parentElement
      const row = btn.parentElement
      const target = row && /^(투표종료투표하기|투표하기투표종료)$/.test(norm(row)) ? row : btn
      target.dataset.ediPollEnd = '1'; el.dataset.ediPollEnd = '1'
      target.style.setProperty('display', 'none', 'important')
    }
  }
  const scheduleHide = () => { if (hideTimer) return; hideTimer = setTimeout(() => { hideTimer = null; try { hideAudioPanel() } catch (_) {} try { mount() } catch (_) {} try { patchItemTab() } catch (_) {} try { hideSpoonPollEnd() } catch (_) {} }, 300) } // 화면이 다시 그려지면서 버튼이 지워졌으면 다시 띄운다
  const startObserver = () => {
    if (!document.body) return setTimeout(startObserver, 300)
    hideAudioPanel()
    new MutationObserver(scheduleHide).observe(document.body, { childList: true, subtree: true })
  }
  startObserver()
})()
