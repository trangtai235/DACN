import {showContext} from '../../core/context-options.js?v=56abe01d4a2a';
import {T,esc,icon} from '../../core/ui.js?v=56abe01d4a2a';
import {commentCard} from '../annotation/comment-card.js?v=56abe01d4a2a';
import {suggestionStatus} from './review-status.js?v=56abe01d4a2a';
import {explanation} from './progress.js?v=56abe01d4a2a';

const button=(text,action,extra='',style='')=>`<button type="button" class="btn ${style}" data-action="collaboration:${action}" ${extra}>${text}</button>`;
const color=l=>/^#[0-9a-f]{6}$/i.test(l?.color||'')?l.color:'#6d85a4';
const name=(labels,key)=>labels.find(l=>l.key===key)?.name||key;
const chip=(labels,key)=>`<strong class="hitl-label-chip" style="--label-color:${color(labels.find(l=>l.key===key))}"><span class="schema-dot"></span>${esc(name(labels,key))}</strong>`;

export function translationView(value){
 const complete=value?.status==='complete',running=value?.status==='running';
 return `<div id="hitl-translation" class="comment-translation" aria-live="polite">${complete?`<details open><summary>${T('Bản dịch tiếng Việt','Vietnamese translation')}</summary><p class="comment-translation-text">${esc(value.translated_text)}</p><small>${T('Dịch máy','Machine translation')} · ${esc(value.provider)} · ${esc(value.model)}. ${T('Gán nhãn và cụm từ vẫn dựa trên bản gốc.','Labels and spans still apply to the original text.')}</small></details>`:`${button(running?T('Đang dịch…','Translating…'):value?.error?T('Thử dịch lại','Retry translation'):T('Dịch sang tiếng Việt','Translate to Vietnamese'), 'translate', `${running?'disabled':''} title="${T('Dùng API của dự án','Uses project API')}"`,'sm')}${value?.error?`<p class="form-error" role="alert">${esc(value.error)}</p>`:''}`}</div>`;
}

export const waitingForLLM=c=>Boolean(c.run_options?.llm_first&&['queued','running'].includes(c.prediction_status?.api?.state));

export function suggestion(c,labels,locked,canManage=false){
 const statuses=c.prediction_status||{};
 const states=Object.fromEntries(Object.entries(statuses).map(([k,v])=>[k,v.state]));
 const ready=['local','api'].filter(k=>states[k]==='complete');
 const [,summary]=suggestionStatus({...c,branch_states:states});
 const waiting=['pending','queued'].includes(c.state);
 const canResume=canManage&&!locked&&!['stale','incompatible'].includes(c.state)&&Object.values(statuses).some(s=>s.can_resume);
 const consensus=c.state==='agreement'&&c.revealed&&c.local&&c.api&&c.local.label===c.api.label;
 const single=c.revealed&&!waiting&&ready.length===1&&!['stale','incompatible'].includes(c.state)&&c[ready[0]];
 const branchState={not_needed:T('Local đã đạt ngưỡng, không cần gọi LLM.','Local met the threshold, no LLM needed.'),queued:T('Chờ chạy','Queued'),running:T('Đang chạy','Running'),interrupted:T('Đã dừng','Stopped'),paused:T('Chưa chạy','Paused'),missing:T('Không dùng trong lượt này','Not used in this run'),incompatible:T('Không tương thích với bộ nhãn','Incompatible labels'),complete:T('Đã có gợi ý','Ready')};
 const prediction=key=>{
  const p=c.revealed&&states[key]==='complete'?c[key]:null,local=key==='local';
  const status=states[key]==='error'?explanation(statuses[key].reason):branchState[states[key]];
  return `<article class="hitl-prediction"><b>${local?'Local':'LLM API'}</b>
   ${p?`${chip(c.schema.labels,p.label)}
    ${!single&&!consensus?button(T('Chọn nhãn','Use label'),local?'useLocal':'useApi',!labels.some(l=>l.enabled&&l.key===p.label)||locked?'disabled':'','sm'):''}
    <small>${esc(p.model)} · Prediction #${p.id}${Number.isFinite(p.latency_ms)?' · '+Math.round(p.latency_ms)+' ms':''}</small>`:
    `<small>${esc(status||T('Chưa có gợi ý','No suggestion yet'))}</small>`}</article>`;
 };
 const resume=canResume?button(T('Thử lại phần còn thiếu','Retry missing suggestions'),'resumePredictions','','sm'):'';
 const running=['local','api'].filter(k=>states[k]==='running').map(k=>k==='api'?'LLM':'Local').join(T(' và ',' and '));
 const messages={
  stale:T('Gợi ý cũ. Hãy kiểm tra lại bộ nhãn trước khi duyệt.','Outdated suggestion. Check the label set before reviewing.'),
  pending:running&&!ready.length?T(`${running} đang chạy. Gợi ý sẽ tự cập nhật.`,`${running} running. Suggestions refresh automatically.`):summary,
  queued:summary,partial_error:summary,
  interrupted:T('Lượt tạo gợi ý đã dừng. ','Suggestion generation stopped. ')+summary,
  incompatible:T('Mô hình Local chưa hỗ trợ bộ nhãn này.','The local model does not support these labels.'),
  disagreement:T('Bạn quyết định nhãn cuối.','Decide the final label.')
 };
 let body='';
 if(single){
  const local=ready[0]==='local',model=local?'Local':'LLM';
  const usable=labels.some(l=>l.enabled&&l.key===single.label)&&!locked;
  body=`<div class="hitl-suggestion-line llm-first"><span>${icon('spark',16)}${esc(summary)}</span>${chip(c.schema.labels,single.label)}
   ${button(T(`Giữ nhãn ${model}`,`Keep ${model} label`)+' <kbd>Space</kbd>',local?'useLocal':'useApi',usable?'':'disabled','primary sm')}
   ${resume}</div>`;
 }else if(consensus){
  const label=labels.find(l=>l.key===c.local.label&&l.enabled);
  body=`<div class="hitl-suggestion-line hitl-consensus" data-consensus="${esc(c.local.label)}"><span>${icon('spark',16)}${T('Hai mô hình đồng thuận','Models agree')}</span>${chip(labels,c.local.label)}${button(`${T('Dùng gợi ý','Accept suggestion')}<kbd class="kbd-on-solid">Space</kbd>`,'useConsensus',!label||locked?'disabled':'','sm')}</div>`;
 }else if(c.requires_preliminary){
  body=`<div class="hitl-suggestion-line">${icon('eye',16)}<span>${T('Hai mô hình bất đồng. Chọn nhãn độc lập trước khi xem gợi ý.','Models disagree. Choose an independent label before viewing suggestions.')}</span></div>`;
 }else{
  const disagreement=c.state==='disagreement';
  body=`<div class="hitl-suggestion-line ${disagreement?'hitl-disagreement':''}" role="status">
   ${icon('info',16)}<span>${disagreement?`<b>${T('Hai mô hình không đồng thuận.','Models disagree.')}</b> `:''}${esc(messages[c.state]||summary)}</span>
   ${disagreement&&c.revealed&&!locked?button(T('Cần thêm ngữ cảnh','Needs context'),'needsContext','','sm'):''}
   ${resume}
   ${waiting?button(T('Tải gợi ý','Refresh suggestions'),'refreshSuggestions','','sm'):!c.revealed&&ready.length&&!locked&&!['stale','incompatible'].includes(c.state)?button(T('Xem gợi ý','Reveal suggestions'),'expose','','sm'):''}</div>`;
 }
 if(c.revealed){
  if(Number.isFinite(c.local?.confidence)){
   const bio=c.local.confidence_kind==='bio_word';
   body+=`<div class="local-confidence">${bio?T('Điểm Local theo từ','Local word score'):T('Điểm cho nhãn Local','Local class score')}
    <b>${(100*c.local.confidence).toFixed(1)}%</b>
    ${c.run_options?.confidence_threshold?T(' · Ngưỡng ',' · Threshold ')+Math.round(100*c.run_options.confidence_threshold)+'%':''}
    ${bio?`<small>${T('Với câu độc hại, lấy điểm cao nhất trong các từ bị đánh dấu. Với câu còn lại, lấy điểm an toàn thấp nhất.','Uses the strongest flagged word for toxic comments and the lowest non-toxic score otherwise.')}</small>`:''}</div>`;
  }
  body+=showContext(c);
 }
 if(!c.requires_preliminary&&(c.revealed||Object.keys(statuses).length)){
  body+=`<details class="hitl-model-detail" ${c.revealed&&c.state==='disagreement'?'open':''}>
   <summary>${T('Chi tiết mô hình','Model details')}</summary>
   ${c.revealed&&c.api?`<p>LLM · ${c.api.use_context?T('Có ngữ cảnh YouTube','With YouTube context'):T('Không dùng ngữ cảnh','No context')}</p>`:''}
   <div class="hitl-model-results">${prediction('local')}${prediction('api')}</div>
   ${c.revealed?`<details class="hitl-trace"><summary>${T('Thông tin dự đoán','Prediction trace')}</summary><pre>${esc(JSON.stringify({local:c.local,api:c.api,branches:c.branches},null,2))}</pre></details>`:''}
  </details>`;
 }
 return `<section class="hitl-suggestions" aria-label="${T('Gợi ý từ mô hình','Model suggestions')}">${body}</section>`;
}

function tokens(c,draft,labels){
 const chars=Array.from(c.text),picked=new Set(draft.picked||[]);let cursor=0;
 return (c.tokens||[]).map((t,i)=>{
  const gap=esc(chars.slice(cursor,t.start).join(''));cursor=t.end;
  const span=draft.spans.find(s=>s.start<=t.start&&s.end>=t.end);
  return gap+`<button type="button" class="word-token ${picked.has(i)?'picked':''} ${span?'marked':''}" style="--span-color:${color(labels.find(l=>l.key===span?.label))}" data-action="collaboration:token" data-index="${i}" aria-pressed="${picked.has(i)}">${esc(t.text)}</button>`;
 }).join('')+esc(chars.slice(cursor).join(''));
}

function tools(c,draft,labels,active){
 const actions=c.requires_preliminary?[['preliminary',T('Lưu nhãn độc lập','Save independent label')]]:[['confirm',T('Xác nhận nhãn đã chọn','Confirm selected label')]];
 actions.push(['skip',T('Bỏ qua','Skip')],['needs_context',T('Cần thêm ngữ cảnh','Needs more context')],['undecidable',T('Không thể quyết định','Undecidable')],['escalate',T('Chuyển phân xử','Escalate for adjudication')]);
 return `<details class="annotation-extra hitl-tools" ${draft.tools_open||draft.note||draft.picked.length||draft.spans.length||!['confirm','preliminary'].includes(draft.action)?'open':''}>
 <summary>${icon('edit',14)}${T('Công cụ bổ sung','Additional tools')}${draft.note||draft.spans.length?`<span class="hitl-tool-indicator">${T('Có ghi chú / cụm từ','Has note / spans')}</span>`:''}</summary>
 <details class="annotation-extra" ${draft.note?'open':''}><summary>${T('Thêm ghi chú','Add a note')}</summary><label for="hitl-note">${T('Lý do / thông tin còn thiếu','Reason / missing information')}</label><textarea id="hitl-note" name="note" class="workspace-note">${esc(draft.note)}</textarea></details>
 <details class="annotation-extra" ${draft.picked.length||draft.spans.length?'open':''}><summary>${T('Gán nhãn từ / cụm từ (tùy chọn)','Word / phrase labels (optional)')}</summary>
 <div class="text-editor">${tokens(c,draft,labels)}</div><div class="span-toolbar"><span>${draft.picked.length} ${T('từ đã chọn','words selected')}</span><select id="hitl-span-label" aria-label="${T('Nhãn cụm từ','Span label')}">${active.map(l=>`<option value="${esc(l.key)}">${esc(l.name)}</option>`).join('')}</select>${button(T('Gán cụm từ','Label span'),'addSpan',!draft.picked.length?'disabled':'','sm')}${button(T('Bỏ chọn','Clear'),'clearPick','','sm')}</div><p class="annotation-hint">${T('Bấm từng từ; giữ Shift để chọn một dải.','Click words; hold Shift to select a range.')}</p>
 <div class="span-list">${draft.spans.map((s,i)=>`<div class="span-chip" style="--span-color:${color(labels.find(l=>l.key===s.label))}"><span>“${esc(Array.from(c.text).slice(s.start,s.end).join(''))}”</span><b>${esc(name(labels,s.label))}</b>${button('×','removeSpan',`data-index="${i}" aria-label="${T('Xóa cụm từ','Remove span')} ${i+1}"`,'icon-btn')}</div>`).join('')||`<p class="muted">${T('Chưa đánh dấu cụm từ nào.','No spans marked.')}</p>`}</div></details>
 <div class="hitl-action-row"><label for="hitl-decision-action">${T('Xử lý khác','Other action')}</label><select id="hitl-decision-action" name="action">${actions.map(([key,text])=>`<option value="${key}" ${key===draft.action?'selected':''}>${text}</option>`).join('')}</select><button class="btn sm" type="submit" data-intent="next">${T('Áp dụng & tiếp tục','Apply & next')}</button><button class="btn sm" type="submit" data-intent="stay">${T('Lưu tại đây','Save here')}</button></div>
 <details class="hitl-timing"><summary>${T('Lịch sử và thời gian','History & timing')}</summary><p>${Math.round(c.clock?.active||0)} ${T('giây hoạt động','sec active')} · ${Math.round(c.clock?.idle||0)} ${T('giây nghỉ','sec idle')}.</p>${button(T('Tạm dừng','Pause'),'pause','','sm')}${button(T('Tiếp tục','Resume'),'resume','','sm')}
 ${c.prior_assistance?`<p>${T('Đã xem gợi ý hoặc nhãn người khác trong lượt trước.','Previously viewed suggestions or another annotator’s label.')}</p>`:''}${(c.mine.history||[]).map(h=>`<p>${h.action==='bulk_reuse'?T('Dùng lại nhãn cũ','Previous label reused'):h.action==='bulk_accept'?T('Duyệt hàng loạt','Bulk accepted')+' · '+(h.branch==='api'?'LLM':'Local'):esc(h.action)} · ${esc(name(h.schema_snapshot?.labels||labels,h.label))} · ${esc(h.at)}</p>`).join('')}</details>
 </details>`;
}

function nearbyQueue(items){
 if(!items?.length)return '';
 const status={saved:T('Đã lưu','Saved'),skipped:T('Bỏ qua','Skipped'),different:T('Bất đồng','Disagree'),waiting:T('Phân xử','Disputed'),pending:T('Chờ duyệt','Pending')};
 return `<div class="nearby-queue" role="region" aria-label="${T('Hàng đợi','Queue')}"><h3>${T('Hàng đợi','Queue')}</h3>
 ${items.map(r=>`<button type="button" class="nearby-item ${r.status}" data-action="collaboration:jump" data-id="${r.id}" ${r.active?'aria-current="true" disabled':''}><b>#${r.comment}</b><span>${status[r.status]}</span></button>`).join('')}
 ${button(T('Mở danh sách','Full queue'),'queueList','','sm')}</div>`;
}

function conflictPanel(c,draft,labels,locked){
 if(!c.conflict)return '';
 const {saved}=c.conflict;
 const summary=(title,label,note,spans)=>`<div><span>${title}</span><strong>${esc(label)}</strong>
  ${note?`<p>${esc(note)}</p>`:''}
  ${spans?.length?`<small>${spans.length} ${T('cụm từ đã đánh dấu','labelled spans')}</small>`:''}</div>`;
 const savedLabel=saved?.label?name(labels,saved.label):saved?.status==='skipped'?T('Đã bỏ qua','Skipped'):
  c.annotation_revision?T('Đã có thay đổi','Changed'):T('Chưa gán nhãn','Unlabelled');
 const other={skip:T('Bỏ qua','Skip'),escalate:T('Chuyển phân xử','Escalate'),needs_context:T('Cần thêm ngữ cảnh','Needs context'),undecidable:T('Không thể quyết định','Undecidable')};
 const choice=other[draft.action]||name(labels,draft.selected_label)||T('Chưa chọn nhãn','No label selected');
 return `<section role="alert" tabindex="-1" class="hitl-conflict" aria-labelledby="hitl-conflict-heading">
  <strong id="hitl-conflict-heading">${T('Bình luận này đã được cập nhật ở lượt hoặc phiên khác.','This comment changed in another run or session.')}</strong>
  <div class="hitl-conflict-choices">
   ${summary(T('Bản đã lưu','Saved'),savedLabel,saved?.note,saved?.spans)}
   ${summary(T('Bản nháp của bạn','Your draft'),choice,draft.note,draft.spans)}
  </div>
  <p>${T('Chọn bản để xem lại. Chỉ khi bạn bấm lưu hoặc chọn nhãn, hệ thống mới ghi thay đổi.','Choose a version to review. Changes are saved only when you save or select a label.')}</p>
  <div class="hitl-conflict-actions">
   ${button(T('Dùng bản đã lưu','Use saved version'),'useSaved',locked||(!saved&&c.annotation_revision)?'disabled':'','sm')}
   ${button(T('Giữ bản nháp','Keep draft'),'keepDraft',locked?'disabled':'','primary sm')}
  </div>
 </section>`;
}

export function workspace(c,draft,labels,preferences,position={}){
 const waiting=waitingForLLM(c);
 const locked=preferences.locked||preferences.archived,active=labels.filter(l=>l.enabled);
 const invalid=(draft.selected_label&&!active.some(l=>l.key===draft.selected_label))||draft.spans.some(s=>!active.some(l=>l.key===s.label));
 const independent=['blind','preliminary'].includes(c.mine.status)&&!c.mine.exposed_at;
 const showContext=c.revealed&&c.state==='disagreement';
 const contextOpen=draft.context_open??{parent:showContext,video:showContext&&!c.context?.trim()};
 const status={confirmed:c.mine.history?.at(-1)?.action==='bulk_reuse'?T('Dùng lại nhãn cũ','Previous label reused'):c.mine.history?.at(-1)?.action==='bulk_accept'?T('Duyệt hàng loạt','Bulk accepted'):T('Đã lưu','Saved'),preliminary:T('Đã chọn độc lập','Independent pick'),blind:T('Chọn độc lập','Independent mode'),skipped:T('Đã bỏ qua','Skipped'),escalated:T('Chờ phân xử','Escalated'),needs_context:T('Cần ngữ cảnh','Needs context'),undecidable:T('Chưa thể quyết định','Undecidable'),resolved:T('Đã phân xử','Adjudicated')}[c.mine.status]||T('Chưa gán nhãn','Unlabelled');
 return `<div class="annotation-layout hitl-annotation">${nearbyQueue(position.nearby)}<section class="panel annotation-panel">
 <div class="panel-head"><div><h2>${T('Bình luận','Comment')} #${c.comment_id}</h2>${position.total?`<span class="hitl-position">${T('Mẫu','Sample')} ${position.index} / ${position.total}</span>`:''}</div><span class="count-pill ${c.mine.status==='confirmed'?'hitl-saved':''}">${esc(status)}</span></div>
 <div class="annotation-body">${locked?`<p class="info-banner">${T('Dự án đã khóa. Quản lý cần mở khóa trước khi lưu.','Project is locked. A manager must unlock it before saving.')}</p>`:''}
 <div class="review-evidence">${commentCard(c,{compact:true,translation:translationView(draft.translation),contextOpen})}</div>
 <form data-submit="collaboration:decision">${suggestion(c,labels,locked||!!c.conflict,position.can_manage)}
 ${conflictPanel(c,draft,labels,locked)}
 <fieldset ${locked||c.conflict?'disabled':''} class="hitl-fields"><input type="hidden" name="label" value="${esc(draft.selected_label)}">
 <div class="hitl-label-heading"><label>${c.state==='api_only'?T('Sửa hoặc xác nhận nhãn','Change or confirm label'):T('Chọn nhãn','Choose a label')}</label><span>${c.requires_preliminary?T('Lưu lựa chọn độc lập','Save independent choice'):T('Bấm để lưu & chuyển tiếp','Click to save & advance')}</span></div>
 ${waiting?`<p class="info-banner">${T('Chờ nhãn sơ bộ để kiểm tra.','Waiting for a preliminary label.')}</p>`:''}
 ${invalid?`<p class="info-banner" role="alert">${T('Nhãn trong bản nháp đã ngừng dùng. Chọn nhãn đang dùng hoặc sửa cụm từ trước khi lưu.','Draft uses a disabled label. Choose an active label or update spans before saving.')}</p>`:''}
 <div class="sentence-options">${active.map((l,i)=>`<button type="button" class="schema-option ${draft.selected_label===l.key?'selected':''}" style="--label-color:${color(l)}" data-action="collaboration:sentence" ${waiting?'disabled':''} data-label="${esc(l.key)}" aria-pressed="${draft.selected_label===l.key}" title="${esc(l.description||'')}"><span class="schema-dot"></span><b>${esc(l.name)}</b>${i<9?`<kbd>${i+1}</kbd>`:''}</button>`).join('')||`<p>${T('Chưa có nhãn đang dùng. Mở Quản lý nhãn hoặc liên hệ người quản lý.','No active labels. Open Label management or ask a project manager.')}</p>`}</div>
 ${tools(c,draft,labels,active)}<div class="form-error-slot" aria-live="polite"></div>
 <div class="hitl-footer"><div class="hitl-secondary-actions">${button(T('Bỏ qua','Skip'),'skip','','sm')}<span title="${T('Bấm số để chọn và lưu nhãn','Press 1–9 to save a label')}">${icon('help',14)}${T('Phím 1–9 chọn · Space gợi ý · ←/→ chuyển','1–9 label · Space accept · ←/→ nav')}</span></div><div class="hitl-navigation">${button(T('Trước','Previous'),'previous',!position.index||position.index<=1||independent?'disabled':'','sm')}${button(T('Tiếp','Next')+' '+icon('arrow',14),'next',independent?'disabled':'','sm')}</div></div>
 </fieldset></form></div></section></div>`;
}
