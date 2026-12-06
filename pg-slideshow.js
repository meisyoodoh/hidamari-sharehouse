(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgSlideshow = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  function translate(text,key,fallback,vars={}) { try { if (typeof text === 'function') return String(text(key,fallback,vars)); } catch (_) {} return fallback.replace(/\{\{([\w.-]+)\}\}/g,(m,k)=>Object.prototype.hasOwnProperty.call(vars,k)?String(vars[k]):m); }
  function create({game,images=[],text,onOpen,onClose,canContinue}={}) {
    const doc=game && game.ownerDocument || root && root.document, list=Array.isArray(images) ? images.filter(x=>x && typeof x.src==='string' && x.src.trim()) : [];
    const t=(k,f,v)=>translate(text,k,f,v); let overlay=null, focusReturn=null, index=0, timer=null, auto=false, failures=new Set(), token=0, img, caption, status, autoButton, buttons=[];
    const call=fn=>{try { if (typeof fn==='function') fn(); } catch (_) {}};
    function stopTimer() { if (timer !== null) { clearInterval(timer); timer=null; } }
    function seconds() { let value=4; try { if (root && root.PgSystem && typeof root.PgSystem.get==='function') value=Number(root.PgSystem.get('slideshow_seconds',4)); } catch (_) {} return Number.isFinite(value) ? Math.max(2,Math.min(30,value)) : 4; }
    function allowed() { try { return !!overlay && !doc.hidden && (typeof canContinue !== 'function' || canContinue()); } catch (_) { return false; } }
    function visibility() { if (doc.hidden) setAuto(false); }
    function setAuto(value) { auto=!!value && allowed() && list.length>1; stopTimer(); if (auto && failures.size<list.length) timer=setInterval(()=>{ if (!allowed()) { setAuto(false); return; } move(1); },seconds()*1000); else if (failures.size===list.length || !list.length) auto=false; if (autoButton) { autoButton.textContent=auto?t('slideshow.auto_running','自動送り：動作中'):t('slideshow.auto_paused','自動送り：停止中'); autoButton.setAttribute('aria-pressed',String(auto)); } }
    function show(direction=1) {
      if (!overlay) return; if (!list.length || failures.size===list.length) { img.hidden=true; caption.textContent=''; if (!list.length) status.textContent=t('slideshow.empty','まだ見たイベント画がありません'); else status.textContent=t('slideshow.all_failed','画像を読み込めませんでした'); setAuto(false); return; }
      let attempts=0; while (failures.has(index) && attempts++<list.length) index=(index+direction+list.length)%list.length;
      const item=list[index], current=++token; img.hidden=false; img.onload=()=>{ if (current===token && overlay) { img.hidden=false; } }; img.onerror=()=>{ if (current!==token || !overlay) return; failures.add(index); status.textContent=t('slideshow.failed','画像を読み込めないため飛ばしました'); index=(index+direction+list.length)%list.length; show(direction); };
      img.alt=String(item.title || item.scene || ''); caption.textContent=t('slideshow.caption','{{title}}　{{current}} / {{total}}',{title:String(item.title || item.scene || ''),current:index+1,total:list.length});
      // ローカルの相対パス以外を読み込まず、外部通信を起こさない。
      const src=item.src.trim();
      if (/^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(src) || /[\x00-\x1f\x7f?#\\%]/.test(src) || src.split('/').some(part=>part==='..')) { img.onerror(); return; }
      img.src=src;
    }
    function move(direction) { if (!list.length || failures.size===list.length) return; index=(index+direction+list.length)%list.length; show(direction); }
    function close() { if (!overlay) return; ++token; stopTimer(); auto=false; doc.removeEventListener('keydown',key,true); doc.removeEventListener('visibilitychange',visibility); const old=overlay; overlay=null; old.remove(); call(onClose); if (focusReturn && typeof focusReturn.focus==='function') { try { focusReturn.focus(); } catch (_) {} } }
    function key(event) { if (!overlay) return; if (event.key==='Escape') {event.preventDefault();event.stopPropagation();close();} else if (event.key==='ArrowLeft' || event.key==='ArrowRight') {event.preventDefault();event.stopPropagation();move(event.key==='ArrowLeft'?-1:1);} else if (event.key===' ' || event.key==='Spacebar') {event.preventDefault();event.stopPropagation();setAuto(!auto);} else if (event.key==='Tab') { const available=buttons.filter(b=>!b.disabled && !b.hidden); if (!available.length) {event.preventDefault();return;} const current=available.indexOf(doc.activeElement), next=event.shiftKey ? (current<=0?available.length-1:current-1) : (current<0 || current===available.length-1?0:current+1); event.preventDefault(); available[next].focus(); } }
    function open(startIndex=0) {
      if (overlay || !doc || !game || typeof game.appendChild!=='function') return; focusReturn=doc.activeElement; failures=new Set(); index=list.length ? Math.max(0,Math.min(list.length-1,Number.isFinite(Number(startIndex)) ? Math.floor(Number(startIndex)) : 0)) : 0;
      const el=(tag,cls)=>{const e=doc.createElement(tag);e.className=cls;return e;}, button=(label,action)=>{const b=el('button','');b.type='button';b.textContent=label;b.addEventListener('click',action);buttons.push(b);return b;};
      overlay=el('div','pg-slideshow'); overlay.setAttribute('role','dialog'); overlay.setAttribute('aria-modal','true'); overlay.setAttribute('aria-label',t('slideshow.label','イベント画の鑑賞')); buttons=[];
      img=el('img','pg-slideshow-image'); img.addEventListener('click',event=>{event.stopPropagation();const rect=img.getBoundingClientRect();move(event.clientX < rect.left+rect.width/2 ? -1 : 1);});
      caption=el('p','pg-slideshow-caption'); status=el('p','pg-slideshow-status'); status.setAttribute('role','status');
      const controls=el('div','pg-slideshow-controls'); const prev=button(t('slideshow.previous','前へ'),()=>move(-1)), next=button(t('slideshow.next','次へ'),()=>move(1)); autoButton=button(t('slideshow.auto_paused','自動送り：停止中'),()=>setAuto(!auto)); autoButton.setAttribute('aria-pressed','false'); const closeButton=button(t('slideshow.close','閉じる'),close); prev.disabled=next.disabled=autoButton.disabled=!list.length; controls.append(prev,next,autoButton,closeButton);
      overlay.append(img,caption,status,controls); overlay.addEventListener('click',event=>{ if (event.target===overlay || event.target===caption || event.target===status) close(); }); game.appendChild(overlay); doc.addEventListener('keydown',key,true); doc.addEventListener('visibilitychange',visibility); show(); closeButton.focus(); call(onOpen);
    }
    return {open,close,isOpen:()=>!!overlay};
  }
  // 題の組み立て：題に場面名が既に含まれていれば重ねない。内部の人物 id（『c1・』）は人物名に置き換える。
  function caption({title, scene, characters} = {}) {
    const names = new Map((Array.isArray(characters) ? characters : []).map(c => [String(c && c.id), String((c && c.name) || '')]));
    const person = value => { const m = String(value || '').trim().match(/^([^・:：]+)[・:：](.+)$/); return m && names.get(m[1]) ? names.get(m[1]) + '：' + m[2].trim() : String(value || '').trim(); };
    const sceneText = person(scene), titleText = person(title);
    if (!sceneText) return titleText;
    if (!titleText || titleText === sceneText || titleText.includes(sceneText)) return titleText || sceneText;
    return sceneText + '：' + titleText;
  }
  return {create, caption};
});
