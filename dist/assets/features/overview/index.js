import {state,DEMO,currentModel} from '../../core/state.js?v=7c51711665d0';
import {T,esc,icon,heading,num,pct} from '../../core/ui.js?v=7c51711665d0';
import {annotationSource} from '../../core/annotation-scope.js?v=7c51711665d0';

export async function load(){}
export function render(){
 const s=state.workspace,stats=s.annotation_stats||{},locked=s.preferences.locked||s.preferences.archived;
 const total=s.stats.total||0,reviewed=stats.annotated_comments||0,remaining=Math.max(0,total-reviewed);
 const ready=(s.labels||[]).filter(l=>l.enabled!==false).length;
 const manager=s.project.can_manage,active=annotationSource();
 const steps=[
  ['datasets','database',T('Chọn dữ liệu','Choose data'),T('Nhập bình luận từ video, CSV hoặc văn bản.','Import YouTube comments, CSV or text.')],
  ['annotation','spark',T('Gán nhãn sơ bộ','Pre-label'),T('Chọn mô hình và ngữ cảnh gửi kèm.','Choose model and context.')],
  ['human-review','users',T('Duyệt nhãn','Review'),T('Đọc ngữ cảnh, giữ hoặc sửa nhãn LLM.','Check context, keep or edit LLM labels.')],
  ['context-study','chart',T('Đo hiệu quả','Measure impact'),T('So sánh hai lượt và kết quả sau duyệt.','Compare runs and review outcomes.')],
  ['exports','download',T('Xuất dữ liệu','Export'),T('Chọn nguồn, loại nhãn và định dạng.','Choose source, labels and format.')]
 ];
 const next=locked?'exports':!total?'datasets':DEMO?'manual-annotation':!manager?'human-review':ready<2?'label-management':!remaining?'context-study':reviewed?'human-review':'annotation';
 const action=steps.find(([id])=>id===next)?.[2]||(next==='manual-annotation'?T('Gán thủ công','Manual annotation'):T('Thiết lập nhãn','Set up labels'));
 const summary=[[total,T('Bình luận','Comments'),'database'],[reviewed,T('Có nhãn người','Human-labelled'),'users'],[remaining,T('Chưa có nhãn người','Unlabelled by humans'),'clock'],[stats.gold??0,T('Đã chốt gold','Gold labels'),'shield']];
 return heading(esc(s.project.name),T('Tiến độ trên toàn dự án','Project-wide progress'),`<a class="btn primary" href="#${next}">${action}${icon('arrow',16)}</a>`,T('TỔNG QUAN','OVERVIEW'))+`
 <section class="project-meter">
  <div class="meter-numbers">${summary.map(([n,name,ico])=>`<div><span>${icon(ico,16)}${name}</span><b>${num(n)}</b></div>`).join('')}</div>
  <div class="meter-caption"><span>${T('Tỷ lệ bình luận có ít nhất một nhãn người','Share of comments with at least one human label')}</span><b>${total?pct(reviewed/total):'—'}</b></div>
  <progress aria-label="${T('Đã gán nhãn','Labelled')}" value="${reviewed}" max="${Math.max(total,1)}"></progress>
 </section>
 <div class="home-layout"><section class="panel"><div class="flow-title"><h2>${T('Quy trình gán nhãn','Labelling workflow')}</h2></div>
 <div class="simple-steps flow-steps">${steps.map(([id,ico,name,help],i)=>`<a class="flow-step ${next===id?'suggested':''}" href="#${id}"><span class="step-no">0${i+1}</span><span><b>${name}</b><small>${help}</small></span>${icon('arrow',17)}</a>`).join('')}</div></section>
 <div class="home-side"><section class="panel"><div class="flow-title"><h2>${T('Nguồn dữ liệu','Data sources')} · ${num(s.sources.length)}</h2><a href="#datasets">${T('Xem tất cả','View all')}</a></div>
 ${active?`<p class="scope-label">${T('Đang chọn','Selected')} · ${esc(active.name)}</p>`:''}
 ${s.sources.slice(0,4).map(x=>`<button type="button" class="home-source" data-action="datasets:sourceFilter" data-id="${x.id}">${icon(x.kind==='youtube'?'youtube':'file',19)}<span>${esc(x.name)}</span><b>${num(x.count)}</b></button>`).join('')||`<p class="flow-note">${T('Chưa có nguồn nào.','No sources yet.')}</p>`}</section>
 <section class="panel"><div class="flow-title"><h2>${T('Thiết lập dự án','Project setup')}</h2></div>
 ${[['label-management',T('Nhãn đang dùng','Active labels'),ready],['models',T('Mô hình cục bộ','Local model'),currentModel()?.name||'—'],['members',T('Thành viên','Members'),s.members?.length??'—']].map(([id,k,v])=>`<a href="#${id}" class="setup-link"><span>${k}</span><b>${esc(v)}</b>${icon('chevron',14)}</a>`).join('')}</section>
 </div></div>`;
}
