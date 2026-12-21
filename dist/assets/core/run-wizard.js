import {state} from './state.js?v=9e27dfbc565b';
import {annotationSourceId} from './annotation-scope.js?v=9e27dfbc565b';
import {api,projectQuery} from './api.js?v=9e27dfbc565b';
import {modelOptions,contextOptions,updateOptions,runOptions,contextLabel} from './context-options.js?v=9e27dfbc565b';
import {T,esc,modal,select,field,icon,num} from './ui.js?v=9e27dfbc565b';

const selected=input=>input?.selectedOptions?.[0]?.textContent||'—';
export function runWizard({origin,models,connections=null,activeAPI=false,provider=''}){
 const s=state.workspace,standalone=origin==='annotation';
 const names=[T('Dữ liệu','Data'),T('Mô hình','Models'),T('Ngữ cảnh','Context'),T('Xác nhận','Confirm')];
 modal(T('Tạo lượt gán nhãn','New labelling run'),`<form class="run-wizard" data-submit="${origin}:start" data-api="${activeAPI?'yes':'no'}" novalidate>
 <ol>${names.map((n,i)=>`<li><b>${i+1}</b>${n}</li>`).join('')}</ol>
 <section><h3>${T('Chọn bình luận cần gán','Choose comments')}</h3>
 ${select('source_id',T('Nguồn dữ liệu','Data source'),[['',T('Toàn dự án','Entire project')],...s.sources.map(x=>[x.id,x.name+' · '+x.count])],annotationSourceId())}
 ${standalone?`<label class="check-row"><input type="checkbox" name="human_loop" checked>${T('Chuyển cho người duyệt (HITL)','Send for human review (HITL)')}</label>`:''}
 <div class="run-scope"><label class="check-row"><input type="checkbox" name="unreviewed_only">${T('Chỉ câu chưa có nhãn người hoặc nhãn đã chốt','Only comments without submitted or adjudicated labels')}</label>
 ${field('limit',T('Số câu tối đa trong lượt HITL','Maximum HITL batch size'),2000,'number','min="1" max="2000" step="1" required')}</div>
 <p class="plan-count" role="status"></p></section>
 <section hidden><h3>${T('Cách tạo gợi ý','Suggestion method')}</h3>
 ${modelOptions(models,s.preferences,connections,activeAPI)}
 <p class="plan-availability"></p>
 <a href="#models">${T('Quản lý mô hình và kết nối','Manage models and API connections')} →</a></section>
 <section hidden><h3>${T('Nội dung gửi đến LLM','Input for the LLM')}</h3>
 ${contextOptions()}<details open class="plan-example"><summary>${T('Xem trước câu đầu tiên','First comment preview')}</summary><div></div></details></section>
 <section hidden><h3>${T('Kiểm tra trước khi bắt đầu','Review your settings')}</h3><div class="plan-summary"></div>
 <p class="info-banner" data-api-notice>${T('Nhà cung cấp sẽ nhận bình luận và dữ liệu đã chọn khi gọi API. Có thể phát sinh phí.','The provider receives selected data on API calls. Charges may apply.')}</p></section>
 <div class="form-error-slot" role="alert"></div>
 <footer><button class="btn" type="button" data-back>${T('Quay lại','Back')}</button>
 <button class="btn primary" type="submit"></button></footer></form>`);
 const f=document.querySelector('.run-wizard'),e=f.elements,submit=f.querySelector('[type=submit]');
 const panels=[...f.querySelectorAll(':scope > section')],back=f.querySelector('[data-back]'),error=f.querySelector('.form-error-slot');
 let step=0,seq=0,plan=null;
 const assisted=()=>!e.human_loop||e.human_loop.checked;
 const manual=()=>assisted()&&e.inference_mode.value==='manual';
 const count=()=>Math.min(plan?.count||0,e.limit.valueAsNumber||0);
 function sync(){
  updateOptions(f);
  const apiEnabled=!e.use_context.disabled;
  f.querySelector('.run-scope').hidden=!assisted();
  e.limit.disabled=e.unreviewed_only.disabled=!assisted()||Boolean(step&&manual());
  const fixed=!assisted();
  f.querySelector('.plan-availability').textContent=fixed?
   T('Lượt tự động riêng chạy Local trên toàn nguồn và gọi thêm LLM nếu API đang bật.','Standalone runs use Local across the source plus the active API.'):
   [models.length+' Local',(connections?.length??Number(activeAPI))+' LLM',T('Chỉ hiện các chế độ có đủ cấu hình.','Only configured modes are available.')].join(' · ');
  const v=runOptions(f);
  const preview=Object.entries(plan?.context||{}).filter(([k])=>v.context_fields.includes(k)||(k==='channel'&&v.context_fields.some(x=>x.startsWith('video'))));
  const labels={channel:T('Kênh','Channel'),video_title:T('Tiêu đề','Title'),video_description:T('Mô tả','Description'),parent_comment:T('Bình luận cha','Parent comment')};
  f.querySelector('.plan-example div').innerHTML=`<p>${esc(plan?.text||'')}</p>`+preview.map(([k,t])=>`<p><b>${labels[k]}</b> · ${esc(t)}</p>`).join('');
  const entries=[[names[0],selected(e.source_id)],[T('Phạm vi','Scope'),manual()?T('Hàng đợi thủ công của nguồn, bỏ giới hạn HITL','Manual source queue, no HITL limit'):fixed?T('Toàn nguồn','All in source'):num(count())+' / '+num(plan?.count)+(e.unreviewed_only.checked?' · '+T('chưa duyệt','unreviewed'):'')],
   [names[1],fixed?T('Tự động riêng','Standalone'):selected(e.inference_mode)]];
  if(v.model_id)entries.push(['Local',selected(e.model_id)]);
  if(v.confidence_threshold)entries.push([T('Ngưỡng','Threshold'),e.confidence_threshold.value+'%']);
  if(apiEnabled)entries.push(['LLM',provider||selected(e.connection_id)],[names[2],contextLabel(v)+(v.few_shot?' · '+T('Tối đa 4 ví dụ','Up to 4 examples'):'')]);
  f.querySelector('.plan-summary').innerHTML=entries.map(([a,b])=>`<div><span>${a}</span><b>${esc(b)}</b></div>`).join('');
  f.querySelector('.plan-count').textContent=plan?num(plan.count)+' '+T('bình luận có thể xử lý','eligible comments'):T('Đang đếm bình luận…','Counting comments…');
 }
 function show(n){
  step=n;sync();
  panels.forEach((p,i)=>p.hidden=i!==n);
  f.querySelectorAll('ol li').forEach((li,i)=>{li.classList.toggle('done',i<n);if(i===n)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');});
  back.hidden=!n;
  error.textContent='';
  submit.innerHTML=(n<3?T('Tiếp tục','Next'):manual()?T('Mở gán thủ công','Open manual labelling'):T('Bắt đầu','Start'))+icon('arrow',15);
  f.closest('.modal-body').scrollTop=0;
  const h=panels[n].querySelector('h3');h.tabIndex=-1;h.focus({preventScroll:true});
 }
 async function recount(){
  const id=++seq;plan=null;submit.disabled=true;error.textContent='';sync();
  try{
   const r=await api('studio/collaboration'+projectQuery()+'&plan=1&source='+encodeURIComponent(e.source_id.value)+'&unreviewed='+Number(assisted()&&e.unreviewed_only.checked));
   if(id!==seq)return;
   if(r.blind)throw new Error(T('Hoàn thành lượt độc lập trước.','Finish blind review first.'));
   plan=r;sync();
  }catch(err){if(id===seq)error.textContent=err.message;}
  finally{if(id===seq)submit.disabled=false;}
 }
 back.onclick=()=>show(step===3&&e.use_context.disabled?1:step-1);
 f.addEventListener('change',ev=>{
  if(['source_id','human_loop','unreviewed_only'].includes(ev.target.name))recount();
  else sync();
 });
 f.addEventListener('submit',ev=>{
  if(step===3&&plan?.count)return;
  ev.preventDefault();ev.stopPropagation();
  if(!plan){recount();return;}
  if(!plan.count){error.textContent=T('Không có câu phù hợp. Hãy đổi nguồn hoặc bộ lọc.','No eligible comments. Change the source or filter.');return;}
  const invalid=panels[step].querySelector(':invalid');
  if(invalid){invalid.reportValidity();return;}
  if(step===1&&!e.model_id.disabled&&!e.model_id.value){error.textContent=T('Hãy chọn mô hình Local.','Select a local model.');return;}
  show(step===1&&e.use_context.disabled?3:step+1);
 });
 show(0);recount();
}
