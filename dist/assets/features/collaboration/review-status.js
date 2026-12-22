import {T,btn,esc} from '../../core/ui.js?v=56abe01d4a2a';

// The queue and the workspace describe the same result, before or after revealing a label.
export function suggestionStatus(row){
 const {local,api}=row.branch_states||{};
 const done=['reviewed','adjudicated'].includes(row.review_state)||row.mine?.status==='confirmed';
 const waiting=row.review_state==='awaiting_adjudication'||['needs_context','undecidable','escalated'].includes(row.mine?.status);
 if(row.state==='stale')return ['muted',T('Gợi ý cũ, cần kiểm tra lại','Outdated suggestion')];
 if(row.state==='agreement')return ['ok',T('Hai mô hình đồng thuận','Models agree')];
 if(row.state==='disagreement')return done||waiting
  ?['muted',T('Hai mô hình bất đồng','Models disagree')]
  :['warn',T('Cần người duyệt quyết định','Reviewer decision needed')];
 if(row.state==='local_confident')return ['info',T('Local đạt ngưỡng','Local above threshold')];
 if(['pending','queued'].includes(row.state)){
  if(local==='complete')return ['info',T('Đã có Local, đang chờ LLM','Local ready, waiting for LLM')];
  if(api==='complete')return ['info',T('Đã có LLM, đang chờ Local','LLM ready, waiting for Local')];
  return ['muted',T('Đang tạo gợi ý','Generating suggestions')];
 }
 if(local==='complete'||api==='complete'){
  const isLocal=local==='complete',other=isLocal?api:local,model=isLocal?'Local':'LLM';
  return ['info',['error','interrupted','incompatible'].includes(other)?
   T(`Sử dụng gợi ý ${model}`,`Use the ${model} suggestion`):T(`Gợi ý từ ${model}`,`${model} suggestion`)];
 }
 if(waiting)return ['warn',T('Chờ phân xử','Awaiting adjudication')];
 if(row.manual_review)return ['ok',T('Đã gán nhãn thủ công','Manually labelled')];
 if(done)return ['ok',T('Đã có nhãn người duyệt','Reviewer label saved')];
 if(row.mine?.status==='skipped')return ['muted',T('Đã bỏ qua','Skipped')];
 return ['warn',T('Cần gán nhãn thủ công','Manual label needed')];
}

export function statusBadge(row){
 const [tone,label]=suggestionStatus(row);
 return `<span class="hitl-result is-${tone}">${esc(label)}</span>`;
}

export function reviewStats(rows,run,canRetry){
 if(!rows.length)return '';
 const available=rows.filter(r=>r.has_suggestion&&r.state!=='stale').length;
 const manual=rows.filter(r=>r.manual_review).length;
 const actions=[];
 if(canRetry&&run&&![run.local_job,run.api_job].some(job=>['queued','running'].includes(job?.status))){
  for(const branch of ['local','api']){
   if(!(branch==='local'?run.local_job:run.api_job))continue;
   const n=rows.filter(r=>['error','interrupted'].includes(r.branch_states?.[branch])).length;
   if(!n)continue;
   const model=branch==='api'?'LLM':'Local';
   actions.push(btn(T(`Thử lại ${model} (${n})`,`Retry ${model} (${n})`),'collaboration:retryMissing','sm','refresh',`data-branch="${branch}"`));
  }
 }
 return `<div class="hitl-review-stats">
  <span><b>${available}/${rows.length}</b> ${T('câu có gợi ý AI','with AI suggestions')}</span>
  <span title="${T('Đã xác nhận khi chưa xem gợi ý trong lượt này.','Confirmed before viewing a suggestion in this run.')}"><b>${manual}</b> ${T('câu đã duyệt thủ công','reviewed manually')}</span>
  ${rows.some(r=>r.manual_review&&r.has_suggestion&&r.state!=='stale')?`<small>${T('Một số câu đã duyệt thủ công hiện cũng có gợi ý AI.','Some manually reviewed comments now also have suggestions.')}</small>`:''}
  ${actions.join('')}
 </div>`;
}

export function queueComment(row){
 const text=Array.from(row.text);
 if(text.length<=145)return esc(row.text);
 const short=text.slice(0,140).join('').trimEnd();
 return `<details class="hitl-queue-comment">
  <summary><span>${esc(short)}…</span><b>${T('Xem thêm','Show more')}</b><b>${T('Thu gọn','Show less')}</b></summary>
  <div>${esc(row.text)}</div>
 </details>`;
}
