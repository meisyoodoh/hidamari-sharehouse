(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgMap = api;
})(typeof window === 'object' ? window : null, function () {
  'use strict';
  function translate(text,key,fallback,vars={}) { try { if (typeof text === 'function') return String(text(key,fallback,vars)); } catch (_) {} return fallback.replace(/\{\{([\w.-]+)\}\}/g,(m,k)=>Object.prototype.hasOwnProperty.call(vars,k)?String(vars[k]):m); }
  function build(model, state = {}) {
    model = model || {}; const routes = Array.isArray(model.routes) ? model.routes : [];
    const lines = new Map((Array.isArray(state.lines) ? state.lines : []).filter(x=>x && x.id != null).map(x=>[String(x.id),x]));
    const read = new Set(Array.isArray(state.readIds) || (state.readIds && typeof state.readIds.forEach === 'function') ? Array.from(state.readIds,String) : []);
    const options = model._choices && typeof model._choices.get === 'function' ? model._choices : new Map();
    let seen = {}; try { if (state.meta && typeof state.meta.endingsSeen === 'function') seen = state.meta.endingsSeen() || {}; } catch (_) {}
    const routeOptions = options.get(model.routeChoiceId) || [];
    return {routes:routes.map((route,index)=>{
      // analyze の lineRoute は各選択肢の開始先と人物の対応にも使える。
      const start = routeOptions.find(o => model._lineRoute && model._lineRoute[String(o.next)] === route.character) || routeOptions[index];
      const queue = start ? [String(start.next)] : [], visited = new Set(), chapters = new Map();
      for (let i=0;i<queue.length;i++) {
        const id=queue[i]; if (!id || visited.has(id)) continue; const line=lines.get(id); if (!line) continue; visited.add(id);
        const scene=String(line.scene || ''); if (!chapters.has(scene)) chapters.set(scene,{scene,total:0,read:0,current:false});
        const chapter=chapters.get(scene); chapter.total++; if (read.has(id)) chapter.read++; if (id===String(state.currentLineId || '')) chapter.current=true;
        if (line.type==='end') continue;
        if (line.type==='choice') { for (const o of options.get(id) || []) if (o.next) queue.push(String(o.next)); }
        else { if (line.next) queue.push(String(line.next)); if (line.type==='check' && line.else_next) queue.push(String(line.else_next)); }
      }
      const questions=(route.questions || []).map(q=>({lineId:q.lineId,chosen:(q.options || []).filter(o=>{ try { return state.meta && state.meta.timesChosen(q.lineId,o.index)>0; } catch (_) { return false; } }).map(o=>o.index), options:(q.options || []).map(o=>o.index),current:String(state.currentLineId||'')===String(q.lineId)}));
      const endings=(model.endings || []).filter(e=>e.character===route.character).map(e=>({id:e.id,kind:e.kind,seen:!!seen[e.id],current:String(state.currentLineId||'')===String(e.id)}));
      return {character:route.character,name:route.name,chapters:Array.from(chapters.values()),questions,endings,current:visited.has(String(state.currentLineId||''))};
    })};
  }
  // 場面名の先頭に付いている内部の人物 id（『c1・第1章』の『c1・』）を、人物の行の中では省く。取り除けない形はそのまま返す。
  function displayScene(scene, characterId) {
    const prefix=String(characterId || ''), value=String(scene || '');
    return prefix && value.startsWith(prefix) && /^[・:：]/.test(value.slice(prefix.length)) ? value.slice(prefix.length+1).trim() : value;
  }
  function mount({container,model,getState,text,spoiler}={}) {
    if (!container || !container.ownerDocument) return; const doc=container.ownerDocument, t=(k,f,v)=>translate(text,k,f,v);
    let state={}; try { state=typeof getState==='function' ? getState() || {} : {}; } catch (_) {}
    const level=spoiler == null ? Number(state.spoiler ?? 1) : Number(spoiler), result=build(model,state), wrap=doc.createElement('div'); wrap.className='pg-map';
    const el=(tag,cls,value)=>{const x=doc.createElement(tag);x.className=cls;x.textContent=value;return x;};
    const linesById=new Map((Array.isArray(state.lines)?state.lines:[]).filter(x=>x && x.id!=null).map(x=>[String(x.id),x]));
    const currentLine=linesById.get(String(state.currentLineId || ''));
    result.routes.forEach(r=>{ const row=el('section','pg-map-route'+(r.current?' pg-map-current-route':''),''), heading=el('h4','pg-map-name',r.name); row.appendChild(heading); const flow=el('div','pg-map-flow','');
      const source=(model.routes || []).find(x=>x.character===r.character) || {};
      const auxiliaryIds=[...(r.questions || []).map(q=>q.lineId),source.checkId,...(r.endings || []).map(e=>e.id)];
      const auxiliaryScenes=new Set(auxiliaryIds.map(id=>linesById.get(String(id))).filter(Boolean).map(line=>String(line.scene || '')));
      const chapters=r.chapters.filter(c=>!auxiliaryScenes.has(c.scene));
      const total=r.chapters.reduce((n,c)=>n+c.total,0), read=r.chapters.reduce((n,c)=>n+c.read,0);
      if (!read && total) flow.appendChild(el('div','pg-map-unread',t('map.not_started','まだ読んでいません（全 {{total}} 行）',{total})));
      else (chapters.length ? chapters : r.chapters).forEach(c=>{
        const name=displayScene(c.scene, r.character);
        const box=el('div','pg-map-chapter'+(c.current?' pg-map-current':''), (level<2 && !c.read ? t('map.hidden','？') : name) + ' ' + t('map.count','{{read}}/{{total}}',{read:c.read,total:c.total}) + (c.current ? ' '+t('map.current','現在地') : '')); box.style.setProperty('--pg-map-progress',String(c.total ? c.read/c.total*100 : 0)+'%'); flow.appendChild(box);
      });
      r.questions.forEach((q,i)=>{
        const heading=t('map.question','質問{{number}}',{number:i+1});
        const sourceQuestion=(source.questions || []).find(x=>String(x.lineId)===String(q.lineId));
        const description=q.options.map(n=>t(q.chosen.includes(n)?'map.option_seen':'map.option_unseen',q.chosen.includes(n)?'選択肢{{number}} は選んだことがあります':'選択肢{{number}} はまだです',{number:n+1})).join('。');
        const labels=level===2 && sourceQuestion ? (sourceQuestion.options || []).map(o=>t('map.option_label','選択肢{{number}}：{{label}}',{number:o.index+1,label:String(o.label || '')})).join('。') : '';
        const questionLine=linesById.get(String(q.lineId)); const here=q.current || !!(r.current && currentLine && questionLine && currentLine.scene && currentLine.scene===questionLine.scene);
        const question=el('div','pg-map-question'+(here?' pg-map-current':''),'');
        question.setAttribute('aria-label',heading+'：'+description);
        question.setAttribute('title',heading+'：'+description+(labels?'。'+labels:''));
        question.appendChild(el('div','pg-map-question-title',heading+(here?' '+t('map.current','現在地'):'')));
        question.appendChild(el('div','pg-map-question-marks',q.options.map(n=>t(q.chosen.includes(n)?'map.mark_seen':'map.mark_unseen',q.chosen.includes(n)?'{{number}} ✓':'{{number}} －',{number:n+1})).join(' ・ ')));
        flow.appendChild(question);
      });
      r.endings.forEach(e=>{ const endLine=linesById.get(String(e.id)); const current=e.current || !!(currentLine && endLine && currentLine.scene && currentLine.scene===endLine.scene); flow.appendChild(el('div','pg-map-ending'+(current?' pg-map-current':''),t(e.kind==='high'?'map.high':'map.low',e.kind==='high'?'恋人':'友情')+' '+t(e.seen?'map.seen':'map.unseen',e.seen?'済':'未')+(current?' '+t('map.current','現在地'):''))); }); row.appendChild(flow); wrap.appendChild(row); });
    wrap.appendChild(el('p','pg-map-legend',t('map.legend','塗り＝読んだ割合　○＝質問　印＝選んだ選択肢　済／未')));
    container.replaceChildren(wrap);
  }
  return {build,mount,displayScene};
});
