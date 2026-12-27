import {T,btn,esc} from '../../core/ui.js?v=5b7b5bd78bec';

export const pairedRun=run=>Boolean(run?.local_job&&run?.api_job);
export function groupFor(row){
 if(['agreement','disagreement','local_confident'].includes(row.state))return row.state;
 if(row.state==='stale')return 'stale';
 if(!row.has_suggestion)return 'unavailable';
 if(row.branch_states?.local==='complete')return 'local_fallback';
 return 'api_fallback';
}
export function groupName(group){
 return ({
  disagreement:T('Bất đồng','Disagree'),
  agreement:T('Đồng thuận','Agree'),
  local_confident:T('Local đạt ngưỡng','Local above threshold'),
  local_fallback:T('Chỉ Local có kết quả','Local result only'),
  api_fallback:T('Chỉ LLM có kết quả','LLM result only'),
  unavailable:T('Chưa có gợi ý AI','No AI suggestions'),
  stale:T('Phiên bản cũ','Outdated')
 })[group];
}
export function groupPanel(run,rows,eligible,preferred,canManage){
 const groups=['disagreement','agreement','local_confident','local_fallback','api_fallback','unavailable','stale'];
 const counts=new Map(groups.map(key=>[key,{total:0,left:0}]));
 let saved=0;
 const retry={local:0,api:0};
 for(const row of rows){
  const bucket=counts.get(groupFor(row));
  bucket.total++;
  if(eligible(row))bucket.left++;
  if(row.branch_states?.api==='not_needed')saved++;
  for(const branch of ['local','api']){
   if(['error','interrupted'].includes(row.branch_states?.[branch]))retry[branch]++;
  }
 }
 const selective=run.options.inference_mode==='local_first';
 const partial=counts.get('local_fallback').total+counts.get('api_fallback').total;
 const fallback=run.requires_both&&partial?
  T(`${partial} bình luận chỉ có một gợi ý. Bạn có thể duyệt ngay bằng kết quả hiện có.`,`${partial} comments have only one suggestion. You can review them now.`):'';
 const actions=canManage&&run.requires_both?Object.entries(retry).map(([branch,n])=>
  n?btn(`${T('Thử lại','Retry')} ${branch==='api'?'LLM API':'Local'} (${n})`,'collaboration:retryMissing','sm','refresh',`data-branch="${branch}"`):''
 ).join(''):'';
 const mode=selective?T('Local trước · ngưỡng ','Local first · threshold ')+Math.round(run.options.confidence_threshold*100)+'%':T('Local + LLM song song','Parallel Local + LLM');
 const cards=groups.map(group=>{
  const {total,left}=counts.get(group);
  if(!total&&group!=='agreement'&&group!=='disagreement'&&!(selective&&group==='local_confident'))return '';
  return `<article data-group="${group}"><span>${groupName(group)}</span><strong>${total}</strong>
   ${left?btn(`${T('Duyệt trước','Review first')} (${left})`,'collaboration:chooseGroup',group===preferred?'primary sm':'sm','arrow',`data-group="${group}"`):
    `<small>${T('Không có câu chờ duyệt','No pending reviews')}</small>`}</article>`;
 }).join('');
 return `<section class="model-groups" aria-labelledby="model-groups-title">
  <small>${esc(mode)} · ${rows.length} ${T('bình luận','comments')}</small>
  <h2 id="model-groups-title">${T('Kết quả hai mô hình','Model results')}</h2>
  ${selective?`<p><b>${retry.api}</b> ${T('câu chưa nhận được gợi ý từ LLM','comments without a response from the LLM')} · <b>${saved}/${rows.length}</b> ${T('câu không cần gọi LLM','comments skipped by the LLM')}</p>`:''}
  ${fallback?`<p>${fallback}</p>`:''}
  ${actions?`<div class="review-actions">${actions}</div>`:''}
  <div class="model-group-grid">${cards}</div>
  <p>${T('Duyệt hết nhóm đã chọn, hệ thống sẽ chuyển sang các câu còn lại. Mọi nhãn đều cần người xác nhận.','After your chosen group, review continues with the remaining comments. All labels need human confirmation.')}</p>
 </section>`;
}
