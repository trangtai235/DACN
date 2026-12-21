import {state,DEMO} from '../../core/state.js?v=7c51711665d0';
import {api,projectQuery,exportFile} from '../../core/api.js?v=7c51711665d0';
import {refresh} from '../../core/events.js?v=7c51711665d0';
import {sourceQuery,sourceScopeBar} from '../../core/annotation-scope.js?v=7c51711665d0';
export {changeSourceScope as change} from '../../core/annotation-scope.js?v=7c51711665d0';
import {T,heading,panel,esc,date,icon,select,toast} from '../../core/ui.js?v=7c51711665d0';
let runs=[],exportMeta={formats:[],history:[]};
const formatNames={json_sentence:'Sentence JSON',jsonl:'Full JSONL',csv_sentence:'Sentence CSV',
 csv_annotations:'Annotator CSV',xlsx:'Excel (3 sheets)'};
export async function load(){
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
 const human=panel(T('Nhãn đã duyệt','Reviewed labels'),!DEMO&&canManage?`<p>${T('Xuất nhãn con người đã nộp. Nhãn còn bất đồng chưa phải gold; gợi ý máy được lưu riêng.','Export submitted human labels. Unresolved disagreements are not gold; machine suggestions are stored separately.')}</p><div class="hitl-controls"><a class="btn primary" href="/api/studio/export?project=${project}&format=csv_sentence&scope=human${sourceQuery()}">${icon('download',15)}${T('CSV nhãn con người','Human labels CSV')}</a><a class="btn" href="/api/studio/export?project=${project}&format=jsonl&scope=human${sourceQuery()}">${icon('file',15)}${T('JSONL nhãn con người','Human labels JSONL')}</a><a class="btn" href="/api/studio/export?project=${project}&format=csv_sentence&scope=gold${sourceQuery()}">${icon('check',15)}${T('CSV gold','Gold CSV')}</a></div>`:`<a class="btn" href="#human-review">${T('Mở Human-in-the-loop','Open Human-in-the-loop')}</a>`);
 const autoPanel=panel(T('Kết quả tự gán nhãn theo lượt chạy','Automatic labelling runs'),runs.length?`<div class="table-wrap"><table><thead><tr><th>${T('Lượt','Run')}</th><th>ML Local</th><th>LLM</th><th>${T('Kết quả','Results')}</th></tr></thead><tbody>${runs.map(r=>`<tr><td>#${r.id} · ${date(r.created_at)}</td><td>${esc(r.model)} · ${r.local?.completed||0}/${r.count}</td><td>${r.llm?esc(r.connection)+' · '+r.llm.completed+'/'+r.count:'—'}</td><td><a class="btn sm" href="/api/studio/auto-label/runs/${r.id}?download=csv${sourceQuery()}">${icon('download',14)}CSV</a></td></tr>`).join('')}</tbody></table></div>`:`<p class="muted">${T('Chưa có lượt tự gán nhãn.','No automatic labelling runs yet.')}</p><div class="review-actions"><a class="btn primary" href="#annotation">${T('Đến gán nhãn tự động','Open automatic labelling')}</a></div>`,T('CSV gồm bình luận, nhãn ML Local, nhãn LLM, đánh dấu khác nhau và thời gian từng mẫu.','CSV includes comments, ML Local and LLM labels, disagreements and per-item timing.'));
 const multiPanel=canManage&&exportMeta.formats.length?panel(T('Xuất đa định dạng (16 định dạng)','Multi-format export (16 formats)'),`<form data-submit="exports:download"><div class="form-columns">${select('format',T('Định dạng xuất','Export format'),exportMeta.formats.map(f=>[f.id,`${T(f.name,formatNames[f.id])} (.${f.extension})`]),'csv_sentence')}${select('scope',T('Phạm vi dữ liệu','Data scope'),[['human',T('Mẫu đã có nhãn người','Human-annotated records')],['gold',T('Mẫu đã chốt đồng thuận / gold','Agreed / gold records')],['labelled',T('Tất cả mẫu đã có nhãn (gồm AI)','All labelled records (incl. AI)')],['all',T('Toàn bộ bình luận','All comments')]],'human')}</div><div class="form-error-slot" aria-live="polite"></div><div class="review-actions"><button class="btn primary" type="submit">${icon('download',15)}${T('Tải xuống định dạng này','Download this format')}</button></div></form><details class="annotation-extra mt16"><summary>${T('Lịch sử tải xuống','Download history')} (${exportMeta.history.length})</summary>${exportMeta.history.length?`<div class="table-wrap mt16"><table><thead><tr><th>${T('Định dạng','Format')}</th><th>${T('Số mẫu','Records')}</th><th>${T('Thời điểm','Created')}</th></tr></thead><tbody>${exportMeta.history.map(h=>`<tr><td>${esc(h.format)}</td><td>${h.rows}</td><td>${date(h.created_at)}</td></tr>`).join('')}</tbody></table></div>`:`<p class="form-hint">${T('Chưa có bản xuất nào được ghi nhận.','No exports recorded yet.')}</p>`}</details>`,T('Hỗ trợ CoNLL/BIO, HuggingFace JSONL, spaCy, Doccano, Label Studio, XML, CSV, XLSX và LLM chat.','Supports CoNLL/BIO, HuggingFace JSONL, spaCy, Doccano, Label Studio, XML, CSV, XLSX and LLM chat.')):'';
 return heading(T('Xuất dữ liệu','Export data'),T('Tải nhãn con người (HITL), nhãn gold, kết quả tự động và 16 định dạng nghiên cứu chuẩn.','Download human (HITL) labels, gold labels, auto-labelling runs and 16 standard research formats.'))+sourceScopeBar('exports')+`<div class="stack">${human}${multiPanel}<details class="annotation-extra"><summary>${T('Xem kết quả tự động từng lượt','Show standalone predictions')}</summary>${autoPanel}</details></div>`;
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
