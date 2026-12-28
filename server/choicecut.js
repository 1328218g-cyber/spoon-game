// choicecut.js — 🎖️ 초이스 등급컷 (월간 디제이) · 1·2·3번 봇이 똑같이 써요
//  탑초 1~11위 · 빨초 12~110위 · 노초 111~410위 (컷 등수가 바뀌면 아래 to 숫자만 고치면 돼요)
//  위 등급컷까지 % = 내 점수 ÷ 컷 점수 · 지금 등급 여유 % = (내 점수 − 지금 등급컷) ÷ 지금 등급컷
'use strict';

const GRADES = [
  { key: 'top', name: '탑초', icon: '👑', to: 11 },
  { key: 'red', name: '빨초', icon: '🔴', to: 110 },
  { key: 'yel', name: '노초', icon: '🟡', to: 410 },
];
const NONE = { key: 'none', name: '등급 밖', icon: '⚪' };
const CHECKPOINTS = [1, ...GRADES.map((g) => g.to)]; // 🏁 주요 컷
const num = (n) => Number(n).toLocaleString('ko-KR');
const floor1 = (v) => Math.floor(v * 10 + 1e-9) / 10; // 반올림하면 아직 모자란데 100% 로 보여서 내림

// list: 초이스 월간 랭킹 목록 · rank: 내 순위 · scoreOf: 목록 한 칸 → 점수
function calc(list, rank, scoreOf) {
  const at = (r) => { const v = list[r - 1] ? scoreOf(list[r - 1]) : null; return v == null ? null : Number(v); };
  const my = at(rank);
  let i = GRADES.findIndex((g) => rank <= g.to); if (i < 0) i = GRADES.length;
  const g = GRADES[i] || NONE;
  const out = { key: g.key, name: g.name, icon: g.icon, rank, score: my, up: null, keep: null,
    cuts: GRADES.map((x) => ({ key: x.key, name: x.name, rank: x.to, score: at(x.to) })), best: at(1) };
  if (i > 0) {
    const u = GRADES[i - 1], c = at(u.to), ok = my != null && c > 0;
    out.up = { key: u.key, name: u.name, icon: u.icon, rank: u.to, cut: c, need: ok ? Math.max(0, c - my) : null, pct: ok ? Math.min(99.9, floor1(my / c * 100)) : null };
  }
  if (i < GRADES.length) {
    const c = at(g.to), ok = my != null && c > 0;
    out.keep = { name: g.name, rank: g.to, cut: c, over: ok ? my - c : null, pct: ok ? floor1((my - c) / c * 100) : null };
  }
  return out;
}
// 💬 !등급컷 답장
function text(nickname, g) {
  const L = [`${g.icon} ${String(nickname || 'DJ').trim()}님 현재 ${g.name} ${g.rank}위`];
  if (g.up) L.push(g.up.pct == null ? `${g.up.icon} ${g.up.name}컷 점수를 아직 못 받았어요` : `${g.up.icon} ${g.up.name}컷까지 ${g.up.pct}% (${num(g.up.need)}점 부족)`);
  if (g.keep && g.keep.pct != null) L.push(`🛟 ${g.keep.name} 여유 +${g.keep.pct}%`);
  return L.join('\n');
}
module.exports = { GRADES, CHECKPOINTS, calc, text };
