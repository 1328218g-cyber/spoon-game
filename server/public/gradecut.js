// 🎖️ 내 초이스 등급컷 카드 (1·2·3번 같은 모양) — d.grade 는 choicecut.js 가 계산
function lrGradeCard(d,cls){
  const g=d&&d.grade; if(!g) return '';
  const N=n=>n==null?'-':Number(n).toLocaleString('ko-KR');
  const C={top:'#8b5cf6',red:'#ef4444',yel:'#eab308',none:'#64748b'}, T={top:'#8b5cf6',red:'#ef4444',yel:'#ca8a04',none:'#64748b'};
  const box=(title,color,big,sub,one)=>`<div style="flex:1 1 ${one?'100%':'220px'};min-width:0;background:rgba(128,145,165,.12);border-radius:12px;padding:13px 16px"><div style="font-size:13px;font-weight:700">${title}</div><div style="font-size:36px;line-height:1.2;font-weight:900;letter-spacing:-1px;color:${color}">${big}</div><div style="font-size:12.5px;color:var(--muted)">${sub}</div></div>`;
  let bx='';
  if(g.up) bx+=box(`${g.up.icon} ${g.up.name}컷까지`,T[g.up.key],g.up.pct==null?'-':g.up.pct+'%',g.up.pct==null?`${g.up.rank}위 점수를 아직 못 받았어요`:`<b>${N(g.up.need)}점</b> 부족해요 · ${g.up.rank}위 ${N(g.up.cut)}점`,!g.keep);
  if(g.keep) bx+=box(`🛟 ${g.keep.name} 유지 여유`,'#16a34a',g.keep.pct==null?'-':'+'+g.keep.pct+'%',g.keep.pct==null?`${g.keep.rank}위 점수를 아직 못 받았어요`:`${g.keep.name}컷보다 <b>${N(g.keep.over)}점</b> 높아요 · ${g.keep.rank}위 ${N(g.keep.cut)}점`,!g.up);
  // 막대: 등급 밖 | 노초 | 빨초 | 탑초 (칸 안에서는 점수 비율)
  let bar='';
  const s=g.cuts.map(c=>c.score);
  if(g.score!=null&&s.every(v=>v!=null)){
    const ed=[0,s[2],s[1],s[0],g.best], i={none:0,yel:1,red:2,top:3}[g.key], span=ed[i+1]-ed[i];
    const fr=Math.max(.03,Math.min(1,span>0?(g.score-ed[i])/span:1)), pos=(i+fr)*25;
    const seg=['none','yel','red','top'].map((k,x)=>`<span style="flex:1;height:12px;overflow:hidden;background:rgba(128,145,165,.25);border-radius:${x===0?'99px 0 0 99px':x===3?'0 99px 99px 0':'0'}"><span style="display:block;height:100%;width:${x<i?100:x===i?fr*100:0}%;background:${C[k]}"></span></span>`).join('');
    const lb=[['등급 밖',`${g.cuts[2].rank+1}위~`],['노초',N(s[2])+'~'],['빨초',N(s[1])+'~'],['탑초',N(s[0])+'~']].map(x=>`<span style="flex:1;min-width:0;text-align:center"><b style="display:block">${x[0]}</b><span style="color:var(--muted)">${x[1]}</span></span>`).join('');
    bar=`<div style="position:relative;padding-top:32px;margin-top:16px"><span style="position:absolute;top:0;left:clamp(44px,${pos}%,calc(100% - 44px));transform:translateX(-50%);font-size:12px;font-weight:800;color:#fff;background:#0369a1;border-radius:8px;padding:2px 9px;white-space:nowrap">나 ${N(g.score)}</span><div style="display:flex;gap:3px">${seg}</div><div style="display:flex;gap:3px;margin-top:6px;font-size:11.5px;line-height:1.45">${lb}</div></div>`;
  }
  return `<div class="${cls||'card'}" style="padding:18px 20px;border:2px solid ${C[g.key]}">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px"><b style="flex:1;font-size:15px;white-space:nowrap">🎖️ 내 초이스 등급컷</b><span style="font-size:12px;font-weight:800;border-radius:99px;padding:3px 11px;white-space:nowrap;background:${C[g.key]};color:${g.key==='yel'?'#422006':'#fff'}">현재 ${g.name}</span><b style="white-space:nowrap">${g.rank}위</b></div>
    <div style="display:flex;gap:12px;flex-wrap:wrap">${bx}</div>${bar}
    <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:12.5px;color:var(--muted)">💬 방송 채팅에 <b>!등급컷</b> 을 치면 이 내용을 봇이 알려줘요 (DJ만)</div></div>`;
}
