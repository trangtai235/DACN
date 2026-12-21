import {state,DEMO} from '../../core/state.js?v=9e27dfbc565b';
import {api,projectQuery} from '../../core/api.js?v=9e27dfbc565b';
import {T,esc,icon,heading,num,pct,btn,date} from '../../core/ui.js?v=9e27dfbc565b';
import {navigate} from '../../core/events.js?v=9e27dfbc565b';
import {annotationSourceId,selectAnnotationSource,sourceQuery,sourceScopeBar} from '../../core/annotation-scope.js?v=9e27dfbc565b';
export {changeSourceScope as change} from '../../core/annotation-scope.js?v=9e27dfbc565b';

let summary={};
export const metrics=()=>summary;
export async function load(){
 summary=DEMO?{}:await api('studio/collaboration'+projectQuery()+sourceQuery()+'&summary=1');
}
export function action(name,el){
 if(name!=='resume')return;
 const run=summary.runs.find(r=>r.id===Number(el.dataset.id));
 if(!run)return;
 selectAnnotationSource(annotationSourceId()||run.source||'');
 sessionStorage.setItem('annotaflow.humanRun',JSON.stringify({project:state.workspace.project.id,id:run.id}));
 navigate('human-review');
}
const mode=m=>({parallel:'Local + LLM',local_first:T('Local trước','Local first'),llm_only:'LLM',local_only:'Local'})[m]||'HITL';
const resume=(r,title,kind='sm')=>btn(title,'overview:resume',kind,'arrow',`data-id="${r.id}"`);
const share=(n,d)=>d?pct(n/d):'—';
function distribution(data){
 const count=data.reduce((n,x)=>n+x.n,0);
 return `<section class="studio-box"><h2>${T('Phân bố nhãn người','Human label distribution')}</h2>
 <p>${num(count)} ${T('lượt gán đã nộp','submitted annotations')}</p>
 ${data.length?data.map(x=>`<div class="chart-line"><span>${esc(x.label__name||T('Chỉ gán cụm từ','Spans only'))}</span><b>${num(x.n)} · ${share(x.n,count)}</b><progress value="${x.n}" max="${count}"></progress></div>`).join(''):`<p>${T('Biểu đồ sẽ xuất hiện sau lần xác nhận đầu tiên.','Confirm the first label to start this chart.')}</p>`}</section>`;
}
export function agreement(r){
 const same=r.paired-r.different;
 return `<div class="compare-ring"><div class="ratio" style="--share:${100*same/r.paired}%"><b>${share(same,r.paired)}</b></div>
 <div><strong>${num(same)} ${T('đồng thuận','agree')}</strong><span>${num(r.different)} ${T('bất đồng','disagree')}</span>
 <small>${num(r.paired)} ${T('cặp đủ hai gợi ý','paired predictions')} · #${r.id}</small></div></div>`;
}
export function runTable(runs){
 return `<section class="studio-box recent-runs"><h2>${T('Lượt duyệt gần đây','Recent review runs')}</h2>${runs.map(r=>{
 const source=state.workspace.sources.find(x=>x.id===r.source);
 const title=r.active?T('Đang xử lý','Processing'):r.waiting?T('Chờ phân xử','Needs adjudication'):r.reviewed===r.total?T('Đã duyệt','Reviewed'):T('Chờ duyệt','Pending');
 return `<div class="studio-run"><div><b>#${r.id} · ${esc(source?.name||T('Toàn dự án','Entire project'))}</b><small>${mode(r.mode)} · ${date(r.created)}</small></div>
 <span class="run-tag">${title}</span><div><small>${r.reviewed}/${r.total} ${T('đã duyệt','reviewed')}</small><progress max="${r.total}" value="${r.reviewed}"></progress></div>
 ${resume(r,r.active?T('Tiến độ','Progress'):T('Mở lượt','Open'))}</div>`;
 }).join('')}</section>`;
}
function nextStep({manage,locked,total,pending,setup,done}){
 if(summary.blind)return summary.blind_pairs?.length?'human-review':'budget';
 if(locked)return manage?'exports':'datasets';
 if(!total)return 'datasets';
 if(DEMO)return 'manual-annotation';
 if(pending)return 'human-review';
 if(!manage)return 'manual-annotation';
 if(setup)return 'label-management';
 return done>=total?'exports':'annotation';
}
export function render(){
 const s=state.workspace,manage=s.project.can_manage,locked=s.preferences.locked||s.preferences.archived;
 const total=summary.total??s.stats.total,done=summary.reviewed??s.annotation_stats?.annotated_comments??0;
 const runs=summary.runs||[],pending=runs.find(r=>r.active||r.reviewed<r.total),paired=runs.find(r=>r.paired);
 const setup=s.labels.filter(x=>x.enabled!==false).length<2;
 const next=nextStep({manage,locked,total,pending,setup,done});
 const labels={budget:T('Tiếp tục lượt độc lập','Resume blind review'),datasets:T('Mở dữ liệu','Open data'),annotation:T('Gán nhãn','Label data'),'human-review':T('Tiếp tục duyệt','Continue review'),'manual-annotation':T('Gán thủ công','Manual annotation'),'label-management':T('Thiết lập nhãn','Set up labels'),exports:T('Xuất dữ liệu','Export data')};
 const primary=next==='human-review'&&pending?  resume(pending,pending.active?T('Theo dõi lượt','Track run')+' #'+pending.id:labels[next]+' #'+pending.id,'primary'):`<a class="btn primary" href="#${next}">${labels[next]}${icon('arrow',16)}</a>`;
 const metric=(title,n,key,ico)=>`<button type="button" data-action="datasets:viewStatus" data-status="${key}">${icon(ico,17)}<span>${title}</span><b>${num(n)}</b></button>`;
 const steps=manage?['datasets','annotation','human-review','exports']:['datasets','manual-annotation','human-review'];
 return heading(esc(s.project.name),`${s.sources.length} ${T('nguồn dữ liệu','sources')} · ${s.members?.length??1} ${T('thành viên','members')}`,primary,T('TỔNG QUAN','OVERVIEW'))+
 (DEMO?'':sourceScopeBar())+`<div class="studio-home">
 ${!summary.blind&&manage&&!locked&&total&&!pending&&setup?`<div class="info-banner">${T('Cần bật ít nhất hai nhãn trước khi chạy mô hình.','Enable at least two labels before running models.')} <a href="#label-management">${labels['label-management']} →</a></div>`:''}
 <div class="simple-steps studio-path">${steps.map((id,i)=>`<a class="${next===id?'current':''}" href="#${id}"><b>0${i+1}</b>${id==='human-review'?T('Duyệt nhãn','Review'):labels[id]}</a>`).join('')}</div>
 <section class="studio-box home-metrics"><div>${metric(T('Bình luận','Comments'),total,'all','database')}
 ${summary.processed!=null&&manage?`<a href="#comparison">${icon('spark',17)}<span>${T('Có gợi ý HITL','HITL suggestions')}</span><b>${num(summary.processed)}</b></a>`:''}
 ${metric(T('Có nhãn người','Human-labelled'),done,'reviewed','users')}
 ${metric(T('Chưa có nhãn người','Unlabelled'),total-done,'unreviewed','clock')}
 ${manage&&!summary.blind?`<a href="#exports">${icon('shield',17)}<span>${T('Đã phân xử','Adjudicated')}</span><b>${num(summary.gold??s.annotation_stats?.gold)}</b></a>`:''}</div>
 <div class="chart-line"><span>${T('Tiến độ gán nhãn của nhóm','Team labelling progress')}</span><b>${share(done,total)}</b><progress value="${done}" max="${total||1}"></progress></div></section>
 ${!total?`<section class="studio-box"><h2>${T('Bắt đầu với dữ liệu của bạn','Start with your data')}</h2><p>${T('Thêm video YouTube, tệp CSV, JSON hoặc dán bình luận. Sau đó kiểm tra bộ nhãn và chọn cách gán.','Import video comments, CSV, JSON or pasted text, then check labels and choose how to annotate.')}</p></section>`:''}
 ${summary.labels&&total?`<div class="studio-columns">${distribution(summary.labels)}
 <section class="studio-box"><h2>Local &amp; LLM</h2>${paired?agreement(paired):`<p>${T('Chạy song song hai mô hình để xem tỷ lệ đồng thuận.','Run both models to see agreement.')}</p>`}<a href="#comparison">${T('So sánh các lượt','Compare runs')} ${icon('arrow',14)}</a></section></div>`:''}
 ${runs.length?runTable(runs):''}
 <section class="studio-box"><div class="between"><h2>${T('Nguồn dữ liệu','Data sources')}</h2><a href="#datasets">${T('Xem tất cả','See all')}</a></div>
 ${s.sources.slice(0,4).map(x=>`<button type="button" class="home-source" data-action="datasets:sourceFilter" data-id="${x.id}">${icon(x.kind==='youtube'?'youtube':'file',19)}<span>${esc(x.name)}</span><b>${num(x.count)}</b></button>`).join('')}</section></div>`;
}
