import {state,DEMO} from '../../core/state.js?v=56abe01d4a2a';
import {api,projectQuery,exportFile} from '../../core/api.js?v=56abe01d4a2a';
import {refresh} from '../../core/events.js?v=56abe01d4a2a';
import {sourceQuery,sourceScopeBar} from '../../core/annotation-scope.js?v=56abe01d4a2a';
import {changeSourceScope} from '../../core/annotation-scope.js?v=56abe01d4a2a';
import {T,heading,panel,esc,date,icon,select,toast,num,badge,btn} from '../../core/ui.js?v=56abe01d4a2a';
let requestId=0;
let runs=[],exportMeta={formats:[],history:[]};
const formatNames={json_sentence:'Sentence JSON',jsonl:'Full JSONL',csv_sentence:'Sentence CSV',
 csv_annotations:'Annotator CSV',xlsx:'Excel (3 sheets)'};
export async function load(){
 requestId++;
 const p=state.workspace.project;
 const [autoRes,metaRes]=await Promise.all([
  DEMO?Promise.resolve({runs:[]}):api('studio/auto-label/runs?project='+p.id+sourceQuery()),
  p.can_manage?api('studio/exports'+projectQuery()):Promise.resolve({formats:[],history:[]})
 ]);
 runs=autoRes.runs||[];
 exportMeta={formats:metaRes.formats||[],history:metaRes.history||[]};
}
export function render(){
 const project=state.workspace.project.id,canManage=state.workspace.project.can_manage;
 const multiInner=canManage&&exportMeta.formats.length?`<div class="export-plan"><form class="mt16" data-submit="exports:download"><div class="form-columns">${select('format',T('Định dạng xuất','Export format'),exportMeta.formats.map(f=>[f.id,`${T(f.name,formatNames[f.id]||f.name)} (.${f.extension})`]),'csv_sentence')}${select('scope',T('Phạm vi dữ liệu','Data scope'),[['human',T('Mẫu đã có nhãn người','Human-annotated records')],['gold',T('Mẫu đã chốt đồng thuận / gold','Agreed / gold records')],['labelled',T('Tất cả mẫu đã có nhãn (gồm AI)','All labelled records (incl. AI)')],['all',T('Toàn bộ bình luận','All comments')]],'human')}</div><div class="form-error-slot" aria-live="polite"></div><div id="export-examples" aria-live="polite"></div><div class="review-actions">${btn(T('Xem trước','Preview'),'exports:preview','','search')}<button class="btn primary" type="submit">${icon('download',15)}${T('Tải xuống','Download')}</button></div></form><details class="annotation-extra mt16"><summary>${T('Lịch sử tải xuống','Download history')} (${exportMeta.history.length})</summary>${exportMeta.history.length?`<div class="table-wrap mt16"><table><thead><tr><th>${T('Định dạng','Format')}</th><th>${T('Số mẫu','Records')}</th><th>${T('Thời điểm','Created')}</th></tr></thead><tbody>${exportMeta.history.map(h=>`<tr><td>${esc(h.format)}</td><td>${h.rows}</td><td>${date(h.created_at)}</td></tr>`).join('')}</tbody></table></div>`:`<p class="form-hint">${T('Chưa có bản xuất nào được ghi nhận.','No exports recorded yet.')}</p>`}</details></div>`:'';
 const human=panel(T('Tạo bản xuất','Prepare download'),(!DEMO&&canManage?`<p class="form-hint">${T('Xuất nhãn con người đã nộp (nhãn bất đồng chưa phải gold; gợi ý AI lưu riêng).','Export submitted human labels (unresolved disagreements are not gold; machine predictions are stored separately).')}</p><div class="hitl-controls"><a class="btn" href="/api/studio/export?project=${project}&format=csv_sentence&scope=human${sourceQuery()}">${icon('download',15)}${T('CSV nhãn con người','Human labels CSV')}</a><a class="btn" href="/api/studio/export?project=${project}&format=jsonl&scope=human${sourceQuery()}">${icon('file',15)}${T('JSONL nhãn con người','Human labels JSONL')}</a><a class="btn" href="/api/studio/export?project=${project}&format=csv_sentence&scope=gold${sourceQuery()}">${icon('check',15)}${T('CSV gold','Gold CSV')}</a></div>`:`<a class="btn" href="#human-review">${T('Mở Human-in-the-loop','Open Human-in-the-loop')}</a>`)+multiInner);
 const autoPanel=panel(T('Kết quả tự gán nhãn theo lượt chạy','Automatic labelling runs'),runs.length?`<div class="table-wrap"><table><thead><tr><th>${T('Lượt','Run')}</th><th>ML Local</th><th>LLM</th><th>${T('Kết quả','Results')}</th></tr></thead><tbody>${runs.map(r=>`<tr><td>#${r.id} · ${date(r.created_at)}</td><td>${esc(r.model)} · ${r.local?.completed||0}/${r.count}</td><td>${r.llm?esc(r.connection)+' · '+r.llm.completed+'/'+r.count:'—'}</td><td><a class="btn sm" href="/api/studio/auto-label/runs/${r.id}?download=csv${sourceQuery()}">${icon('download',14)}CSV</a></td></tr>`).join('')}</tbody></table></div>`:`<p class="muted">${T('Chưa có lượt tự gán nhãn.','No automatic labelling runs yet.')}</p><div class="review-actions"><a class="btn primary" href="#annotation">${T('Đến gán nhãn tự động','Open automatic labelling')}</a></div>`,T('CSV gồm bình luận, nhãn ML Local, nhãn LLM, đánh dấu khác nhau và thời gian từng mẫu.','CSV includes comments, ML Local and LLM labels, disagreements and per-item timing.'));
 return heading(T('Xuất dữ liệu','Export data'),T('Tải nhãn đã duyệt, nhãn gold hoặc xuất theo 16 định dạng nghiên cứu.','Download reviewed labels, gold labels, or export in 16 research formats.'))+sourceScopeBar('exports')+`<div class="stack">${human}${canManage?`<a class="btn" href="#versions">${T('Xem và lưu phiên bản dữ liệu','Review and save dataset versions')}</a>`:''}<details class="annotation-extra"><summary>${T('Xem kết quả tự động từng lượt','Show standalone predictions')}</summary>${autoPanel}</details></div>`;
}
export function change(e){
 if(e.target.form?.dataset.submit==='exports:download'){
  requestId++;
  document.querySelector('#export-examples').replaceChildren();
  return;
 }
 return changeSourceScope(e);
}
export async function action(name){
 if(name!=='preview')return;
 const slot=document.querySelector('#export-examples'),form=slot.closest('form'),id=++requestId;
 slot.textContent=T('Đang kiểm tra dữ liệu…','Checking data…');
 try{
  const d=await api('studio/exports'+projectQuery()+'&preview=1&scope='+encodeURIComponent(form.elements.scope.value)+sourceQuery());
  if(requestId!==id||!slot.isConnected)return;
  slot.innerHTML=`<h3>${num(d.count)} / ${num(d.total)} ${T('bình luận được chọn','comments selected')}</h3>
  <small>${T('Số dòng tệp có thể khác số bình luận với định dạng theo từ hoặc theo người gán.','Token and annotator formats may have multiple rows per comment.')}</small>
  ${d.pending?`<p class="preview-note">${num(d.pending)} ${T('bình luận trong nguồn chưa có nhãn người.','comments in scope lack human labels.')}</p>`:''}
  ${d.examples.map(x=>`<div><small>#${x.id}</small><span>${esc(x.text)}</span>${x.status==='pending'?'—':badge(x.label)}</div>`).join('')}`;
 }catch(error){if(requestId===id)slot.textContent=error.message;}
}
export async function submit(name,f){
 if(name!=='download')return;
 const v=Object.fromEntries(new FormData(f));
 const format=exportMeta.formats.find(x=>x.id===v.format);
 if(!format)throw new Error(T('Chọn định dạng tệp.','Choose a file format.'));
 await exportFile('studio/export'+projectQuery()+`&format=${encodeURIComponent(v.format)}&scope=${encodeURIComponent(v.scope)}${sourceQuery()}`,`annotaflow-${state.workspace.project.id}-${v.format}.${format.extension}`);
 toast(T('Đã tải bản xuất.','Export downloaded.'));
 await refresh();
}
