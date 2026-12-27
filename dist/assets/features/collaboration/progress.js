import {T,esc,icon,btn} from '../../core/ui.js?v=5b7b5bd78bec';
import {runProgress} from '../../core/run-watch.js?v=5b7b5bd78bec';
import {bulkButton} from './bulk-review.js?v=5b7b5bd78bec';

export function explanation(code){
 const reasons={
  '429':T('API đang giới hạn yêu cầu. Kiểm tra hạn mức trước khi thử lại.','API rate limit reached. Check your quota before retrying.'),
  '401':T('Kiểm tra khóa API.','Check the API key.'),
  '403':T('Kiểm tra quyền sử dụng mô hình.','Check model permissions.'),
  '404':T('Kiểm tra địa chỉ API và tên mô hình.','Check the endpoint and model name.'),
  connection:T('Mất kết nối hoặc quá thời gian chờ.','Connection failed or timed out.'),
  configuration:T('Kiểm tra cấu hình và tạo lượt mới nếu đã thay đổi.','Check configuration and start a new run if it changed.'),
  invalid:T('Kết quả trả về không khớp định dạng hoặc bộ nhãn.','The response does not match the format or labels.'),
  interrupted:T('Tác vụ đã dừng trước khi có kết quả.','Processing stopped before results arrived.')
 };
 const http=/^[45]\d\d$/.test(code);
 return (http?'HTTP '+code+' · ':'')+(reasons[code]||T('Không nhận được gợi ý hợp lệ. Kiểm tra kết nối và mô hình.','No usable suggestion. Check your connection and model.'));
}

function branchProgress(view,p,done){
 const meter=(key,label,total)=>{
  const value=p.valid[key],errors=p.processed[key]-value;
  const status=errors?T(` · ${errors} lỗi`,` · ${errors} failed`):value===total&&total?T(' · Đã đủ',' · Ready'):'';
  return `<div class="branch-meter"><span>${label}${status}</span><b>${value} / ${total}</b>
  <progress aria-label="${label}" value="${value}" max="${total||1}"></progress></div>`;
 };
 const seconds=n=>n<60?n+'s':Math.floor(n/60)+'m '+n%60+'s';
 const eta=done>=5&&p.elapsed>=10&&!p.queued&&p.pending?Math.ceil(p.elapsed*p.pending/done):0;
 return `<div class="branch-list">
 ${view.run.local_job?meter('local','Local',p.total):''}
 ${view.run.api_job?meter('api','LLM API',p.total-p.processed.not_needed):''}
 ${p.active?`<small>${p.processed.not_needed?T('Không cần gọi API','Skipped API calls')+' · '+p.processed.not_needed+' · ':''}
 ${T('Đã trôi qua','Elapsed')} ${seconds(p.elapsed||0)}
 ${eta?' · '+T('Ước tính còn','Estimated remaining')+' '+seconds(eta):''}</small>`:''}</div>`;
}
export function progressCard(view,manage){
 const p=view.progress,actions=[],issues=[];
 const wait=secondsLeft(view);
 const active=p?.active,waiting=active&&!view.offline;
 const dual=p?.requires_both,done=p?.complete||0,percent=p?.total?Math.floor(done*100/p.total):0;
 const missing=p?p.total-p.pending-done:0;
 const remaining=dual&&p.pending?(p.valid.local===p.total?'LLM API':p.valid.api===p.total?'Local':''):'';
 const title=view.offline?T('Chưa cập nhật được tiến độ','Progress unavailable'):
  active?p.stopping?T('Đang dừng xử lý…','Stopping…'):
   remaining?T(`Đang chờ ${remaining}…`,`Waiting for ${remaining}…`):
   p.queued?T('Đang chờ mô hình xử lý…','Waiting for the model…'):
   p.pending?T('Đang phân tích bình luận…','Analyzing comments…'):T('Đang hoàn tất…','Finishing…'):
  !p.total?T('Lượt này không còn bình luận','No comments left in this run'):
  p.cancelled?T('Đã dừng xử lý','Processing stopped'):
  dual?T('Lượt chạy cần kiểm tra','Run needs attention'):
  p.ready?T('Đã có một phần gợi ý','Some suggestions are ready'):T('Không thể tạo nhãn sơ bộ','Could not generate labels');
 let detail='';
 if(view.offline){
  detail=view.offline;
  actions.push(btn(T('Kết nối lại','Reconnect'),'collaboration:reconnect','primary','refresh'));
 }else if(active){
  detail=p.stopping?T('Yêu cầu đang chạy có thể cần thêm thời gian để kết thúc.','An in-flight request may take time to finish.'):
   dual?T('Hệ thống chờ cả hai mô hình chạy xong. Nếu một bên lỗi, bạn vẫn có thể duyệt bằng gợi ý của bên còn lại.','Review waits for both models to finish. If one fails, you can still review the other model’s suggestions.'):
   T('Khi có đủ gợi ý, hệ thống sẽ tự mở màn duyệt. Bạn có thể làm việc khác trong lúc chờ.','Review opens automatically when suggestions are ready. You can keep working in the meantime.');
  actions.push(btn(T('Chạy nền','Run in background'),'collaboration:background','primary','clock'));
  if(view.canPreview)actions.push(btn(T('Mở bản nháp','Open draft'),'collaboration:previewDraft'));
  if(manage&&!p.stopping)actions.push(btn(T('Dừng xử lý','Stop processing'),'collaboration:stopRun','danger'));
 }else if(p.total){
  detail=dual&&manage&&(p.retry.api||p.retry.local)?T('Thử lại phần còn thiếu để nhận đủ hai gợi ý. Các kết quả đã có sẽ được giữ nguyên.','Retry the missing suggestions to finish both models. Existing results will be kept.'):
   dual?T('Bạn có thể tiếp tục duyệt với kết quả hiện có hoặc tự chọn nhãn.','Continue with the available suggestions or label manually.'):
   view.canReview?T('Duyệt những câu đã có gợi ý trước hoặc thử lại phần còn thiếu.','Review available suggestions first or retry missing ones.'):
   T('Bạn có thể thử lại hoặc tự gán nhãn cho các bình luận trong lượt này.','Retry or label this run manually.');
  for(const [key,n] of Object.entries(p.reasons)){
   const [branch,code]=key.split(':');
   issues.push(`<li><strong>${branch==='api'?'LLM API':'Local'} · ${n}</strong> ${esc(explanation(code))}</li>`);
  }
  if(p.ready&&view.canReview)actions.push(btn(T('Duyệt câu đã có gợi ý','Review ready comments'),'collaboration:reviewReady','','arrow'));
  if(manage){
   for(const branch of ['api','local']){
    const count=p.retry[branch];
    if(!count)continue;
    const label=branch==='api'?'LLM API':'Local';
    const lock=branch==='api'&&wait?' disabled data-wait-llm aria-describedby="run-delay"':'';
    actions.push(btn(`${T('Thử lại','Retry')} ${label} (${count})`,'collaboration:retryMissing',dual||!actions.length?'primary':'','refresh',`data-branch="${branch}"${lock}`));
   }
   if(view.run.api_job)actions.push(`<a class="btn" href="#models">${T('Đổi API','Change API')}</a>`);
  }
  actions.push(btn(dual?T('Bỏ qua lỗi và tiếp tục duyệt','Skip errors and continue review'):T('Gán nhãn thủ công','Label manually'),'collaboration:reviewManual',actions.length?'':'primary','edit'));
 }
 if(!dual)actions.unshift(bulkButton(Boolean(!active&&!view.offline&&p?.ready&&view.canReview&&!view.locked)));
 if(!active&&!view.offline&&manage)actions.push(btn(T('Tạo lượt mới','New run'),'collaboration:start','sm','plus'));
 const counts=p?[[done,dual?T('Đủ hai gợi ý','Both ready'):T('Có gợi ý','Ready')],[p.pending,T('Chờ xử lý','Pending')],[missing,T('Thiếu gợi ý','Missing')]]:[];
 return `<section class="run-status ${waiting?'is-waiting':'is-paused'}" aria-labelledby="run-status-title">
  <div class="run-status-icon">${waiting?'<span class="run-spinner" aria-hidden="true"></span>':icon('info',28)}</div>
  <small>${T('Lượt hỗ trợ','Assisted run')} #${esc(view.run.id)}</small>
  <h2 id="run-status-title">${title}</h2>
  <p>${esc(detail)}</p>
  ${(active||dual)&&p.total?branchProgress(view,p,done):''}
  ${p?.total?`<div class="run-meter" role="status">${active?`<div><b>${dual?T('Đủ hai gợi ý cho','Both ready for'):T('Có gợi ý cho','Ready for')} ${done}/${p.total} ${T('bình luận','comments')}</b><b>${percent}%</b></div>
   <progress max="${p.total}" value="${done}" aria-label="${T('Tiến độ phân tích','Analysis progress')}"></progress>`:
   `<b>${missing}/${p.total} ${dual?T('bình luận chưa đủ hai gợi ý','comments missing one or both suggestions'):T('bình luận chưa có gợi ý','comments without suggestions')}</b>`}</div>
   <div class="run-counts">${counts.map(([n,label])=>`<div><b>${n}</b>${label}</div>`).join('')}</div>`:''}
  ${issues.length?`<details class="hitl-model-detail"><summary>${T('Chi tiết mô hình','Model details')}</summary><ul>${issues.join('')}</ul></details>`:''}
  ${wait?`<p class="run-delay" id="run-delay">${T('Có thể thử lại LLM sau','Retry the LLM in')} <b>${wait}</b> ${T('giây. Hệ thống không tự gọi lại API.','seconds. No automatic API retries.')}</p>`:''}
  <div class="run-actions">${actions.join('')}</div>
 </section>`;
}

const secondsLeft=view=>Math.max(0,Math.ceil((view.retryAt-Date.now())/1000));
export async function updateProgress(view){
 view.blocked=false;
 try{
  view.progress=await runProgress(view.run.id,view.source);
  view.offline='';
  view.retryAt=Date.now()+view.progress.retry_in*1000;
 }catch(error){
  view.offline=error.status?error.message:T('Kiểm tra kết nối mạng. Hệ thống sẽ thử lấy lại tiến độ, không gửi lại yêu cầu AI.','Check your connection. Progress will be checked again without repeating AI requests.');
  view.blocked=Boolean(error.status&&error.status<500);
 }
}
export function tickDelay(view){
 const delay=document.querySelector('.run-delay');
 if(!delay)return;
 const seconds=secondsLeft(view);
 if(seconds)delay.querySelector('b').textContent=seconds;
 else{
  const retry=delay.closest('.run-status')?.querySelector('[data-wait-llm]');
  if(retry){
   retry.disabled=false;
   retry.removeAttribute('data-wait-llm');
   retry.removeAttribute('aria-describedby');
  }
  delay.remove();
 }
}
