import {state,DEMO} from '../../core/state.js?v=f77ea0335386';
import {api,projectQuery,exportFile} from '../../core/api.js?v=f77ea0335386';
import {refresh} from '../../core/events.js?v=f77ea0335386';
import {T,esc,heading,panel,btn,select,textarea,field,formEnd,modal,closeModal,toast,empty} from '../../core/ui.js?v=f77ea0335386';
let data={runs:[],claimed:[],conflicts:[]},task=null,adjudicating=false;
const policyLabel=p=>({
 random:T('P0 · Ngẫu nhiên','P0 · Random'),
 fixed:T('P1 · Ưu tiên bất đồng','P1 · Disagreement first'),
 fixed_explore:T('P2 · Bất đồng + 20% đồng thuận','P2 · Disagreement + 20% agreement explore'),
 adaptive:T('P3 · Thích ứng theo thời gian','P3 · Adaptive proxy')
}[p]||p);
const stateInfo=s=>({
 active:[T('Đang mở','Active'),'green'],
 paused:[T('Tạm dừng','Paused'),'orange'],
 completed:[T('Hoàn tất','Completed'),'blue']
}[s]||[s,'blue']);
const pct=(used,budget)=>budget>0?Math.min(100,Math.round(used/budget*100)):0;
export async function load(){if(!DEMO)data=await api('studio/budget'+projectQuery());}
export function render(){
 if(DEMO)return empty(T('Cần bản native','Native backend required'),T('Không tạo thực nghiệm giả trong demo tĩnh.','Synthetic budget experiments are not generated in demo mode.'));
 const runCard=r=>{
  const [stLabel,stTone]=stateInfo(r.state);
  const ratio=pct(r.used_seconds,r.budget_seconds);
  return `<article class="review-run"><div class="budget-run-head"><div><b>${T('Phiên','Session')} #${r.id} · ${esc(policyLabel(r.policy))}</b><p class="budget-run-meta">${Math.round(r.used_seconds)} / ${r.budget_seconds}s (${ratio}%) · ${r.completed} ${T('đã hoàn thành','completed')} · ${r.conflicts} ${T('cần phân xử','conflicts')}</p></div><span class="badge ${stTone}">${esc(stLabel)}</span></div><div class="progress" aria-label="${T('Tiến độ ngân sách','Budget progress')} ${ratio}%"><span style="width:${ratio}%"></span></div><div class="review-actions">${btn(T('Nhận mẫu mù','Claim blind sample'),'budget:claim','sm','',`data-id="${r.id}"`)}${state.workspace.project.can_manage?btn(r.state==='paused'?T('Tiếp tục phiên','Resume session'):T('Tạm dừng phiên','Pause session'),'budget:control','sm','',`data-id="${r.id}" data-mode="${r.state==='paused'?'resume':'pause'}"`)+btn(T('Tải báo cáo JSON','Download JSON report'),'budget:report','sm','',`data-id="${r.id}"`)+btn(T('Replay nhiều seed','Multi-seed replay'),'budget:replay','sm','',`data-id="${r.id}"`):''}</div></article>`;
 };
 return heading(T('Kiểm tra theo ngân sách','Budgeted review'),T('Grouping local–API nhiều lớp. P3 đo proxy thay đổi nhãn/thời gian hoạt động.','Multi-tier local–API grouping. P3 measures label-flip proxy over active review time.'),state.workspace.project.can_manage?btn(T('Tạo phiên','New session'),'budget:create','primary','plus'):'')+
 `<div class="stack"><div class="info-banner">${T('Đồng hồ cộng tối đa 20 giây giữa các heartbeat. Ẩn tab sẽ tạm dừng; mất mạng được ghi thời gian chờ. Đây là phép đo vận hành, không phải thời gian lao động chuẩn hóa.','Clock caps heartbeat gaps at 20s, pauses when the tab is hidden, and logs network stalls. This is an operational timing signal, not standardized labor time.')}</div>`+
 panel(T('Mẫu đang làm','In-progress samples'),data.claimed.map(t=>`<div class="review-run between"><b>${T('Bình luận','Comment')} #${t.comment_id}</b>${btn(T('Tiếp tục lượt mù','Resume blind pass'),'budget:open','primary sm','',`data-id="${t.id}"`)}</div>`).join('')||`<p class="muted">${T('Chưa nhận mẫu.','No claimed samples yet.')}</p>`)+
 panel(T('Phiên đã chốt quần thể','Locked-cohort sessions'),data.runs.map(runCard).join('')||`<p class="muted">${T('Chưa có phiên nào.','No sessions yet.')}</p>`)+
 panel(T('Phân xử người thứ ba','Third-party adjudication'),data.conflicts.map(t=>`<div class="review-run between"><span>${esc(t.text)}</span>${btn(T('Phân xử','Adjudicate'),'budget:gold','sm','',`data-id="${t.id}"`)}</div>`).join('')||`<p class="muted">${T('Không có mẫu phù hợp.','No conflicting samples.')}</p>`)+`</div>`;
}
function draw(){const labels=task.labels.map(l=>[l.key,l.name]);modal(adjudicating?T('Phân xử người thứ ba','Third-party adjudication'):T('Kiểm tra mù','Blind review'),`<p>${esc(task.text)}</p><p>${esc(task.context||'')}</p>${adjudicating?`<p>${T('Lượt đầu:','First pass:')} ${esc(task.first_label)} · ${T('Lượt mù:','Blind pass:')} ${esc(task.blind_label)}</p>`:`<p>${T('Không hiển thị dự đoán, nhóm mẫu hay nhãn tham chiếu.','Model predictions, buckets, and reference labels are hidden.')}</p>`}<div class="review-actions">${btn(T('Tạm dừng','Pause'),'budget:pause','sm')}${btn(T('Tiếp tục','Resume'),'budget:resume','sm')}</div><form data-submit="budget:decision">${select('label',T('Nhãn độc lập','Independent label'),[['',T('— Chọn nhãn —','— Select label —')],...labels],'')}${textarea('note',T('Lý do','Reason'))}${formEnd(T('Nộp','Submit'))}</form>`);}
export async function action(name,el){
 if(name==='create'){const d=await api('studio/collaboration'+projectQuery());modal(T('Phiên local–API','Local–API session'),`<form data-submit="budget:create">${select('batch_id',T('Lượt dự đoán','Prediction run'),d.runs.map(r=>[r.id,'#'+r.id]),d.runs[0]?.id)}${select('policy',T('Chính sách','Policy'),[['random',T('P0 ngẫu nhiên','P0 random')],['fixed',T('P1 bất đồng trước','P1 disagreements first')],['fixed_explore',T('P2 bất đồng + 20% thăm dò đồng thuận','P2 disagreement + 20% agreement explore')],['adaptive',T('P3 proxy thay đổi nhãn/thời gian','P3 flip-rate/time proxy')]],'fixed_explore')}${field('minutes',T('Ngân sách phút','Budget minutes'),30,'number','min="1" max="600"')}${field('seed','Seed',42,'number','min="0"')}${formEnd(T('Chốt quần thể','Lock cohort'))}</form>`);return;}
 if(name==='claim'){const r=await api(`runs/${el.dataset.id}/claim`,{});task=r.task;adjudicating=false;draw();return;}
 if(name==='open'){task=data.claimed.find(t=>String(t.id)===el.dataset.id);adjudicating=false;draw();return;}
 if(name==='gold'){const r=await api(`tasks/${el.dataset.id}/adjudicate`,{action:'open'});task=r.task;adjudicating=true;draw();return;}
 if(name==='pause'||name==='resume'){await clock(name);toast(name==='pause'?T('Đã dừng đồng hồ','Clock paused'):T('Đã tiếp tục đồng hồ','Clock resumed'));return;}
 if(name==='control'){await api(`studio/budget/runs/${el.dataset.id}/control`,{action:el.dataset.mode});await refresh();return;}
 if(name==='report'||name==='replay')await exportFile(`studio/budget/runs/${el.dataset.id}/report?download=1${name==='replay'?'&replay=1&seeds=7,42,103':''}`,`review-${el.dataset.id}.json`);
}
export async function submit(name,f){const v=Object.fromEntries(new FormData(f));if(name==='create')await api('runs',{...v,project:state.workspace.project.id,grouping_strategy:'local_api',minutes:Number(v.minutes),seed:Number(v.seed)});else{await api(`tasks/${task.id}/${adjudicating?'adjudicate':'submit'}`,v);task=null;}closeModal();await refresh();}
async function clock(action){const current=task;if(!current)return;const value=await api(`studio/budget/tasks/${current.id}/clock`,{action});current.clock=value.clock;}
setInterval(()=>{if(task&&state.route==='budget'&&document.querySelector('[role=dialog]')&&!document.hidden&&task.clock?.state==='active')clock('heartbeat').catch(()=>{});},10000);
document.addEventListener('visibilitychange',()=>{if(task&&document.hidden)clock('pause').catch(()=>{});});
document.addEventListener('click',e=>{if(task&&e.target.closest('[data-action="ui:close"]')){clock('pause').catch(()=>{});task=null;}});
