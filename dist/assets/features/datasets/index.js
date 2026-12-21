import {commentCard} from '../annotation/comment-card.js?v=51ceb0af1047';
import {submitImport} from './preview.js?v=51ceb0af1047';
import {annotationSourceId,selectAnnotationSource} from '../../core/annotation-scope.js?v=51ceb0af1047';
import {state,DEMO,currentModel} from '../../core/state.js?v=51ceb0af1047';
import {api,projectQuery} from '../../core/api.js?v=51ceb0af1047';
import {refresh,navigate} from '../../core/events.js?v=51ceb0af1047';
import {T,esc,icon,heading,btn,panel,badge,empty,num,date,modal,closeModal,field,select,textarea,formEnd,toast,jobBadge,nativeRequired} from '../../core/ui.js?v=51ceb0af1047';
let labelFilter='',projectId,sourceFilter='',sort='default';
let tab='sources',page=1,query='',filter='all',sourceId='',data={rows:[],total:0},jobs=[];
export async function load(){
 const id=state.workspace.project.id;
 const fromHome=sessionStorage.getItem('annotaflow.viewSource.'+id);
 const fromStatus=sessionStorage.getItem('annotaflow.viewStatus.'+id);
 if(id!==projectId){projectId=id;labelFilter=query=sourceFilter=sourceId='';sort='default';filter='all';page=1;tab='sources';}
 if(fromHome||fromStatus||sessionStorage.getItem('annotaflow.search')!==null){filter='all';labelFilter='';}
 if(fromHome){tab='comments';sourceId=fromHome;query='';page=1;sessionStorage.removeItem('annotaflow.viewSource.'+id);}
 if(fromStatus){tab='comments';filter=fromStatus;query='';sourceId=annotationSourceId();page=1;sessionStorage.removeItem('annotaflow.viewStatus.'+id);}
 const search=sessionStorage.getItem('annotaflow.search');if(search!==null){sourceId='';filter='all';query=search;page=1;tab='comments';sessionStorage.removeItem('annotaflow.search');}if(tab==='comments')data=await api('studio/comments'+projectQuery()+`&page=${page}&size=20&q=${encodeURIComponent(query)}&status=${filter}&label=${encodeURIComponent(labelFilter)}${sourceId?'&source='+sourceId:''}`);if(tab==='jobs')jobs=(await api('studio/jobs'+projectQuery())).jobs;}
export function render(){const s=state.workspace;return heading(T('Dữ liệu','Data'),T('Quản lý nguồn dữ liệu, xem bình luận và kiểm tra nhãn đã lưu.','Manage data sources, browse comments, and inspect saved labels.'),s.project.can_manage?btn(T('Nhập tệp hoặc văn bản','Import a file or text'),'datasets:import','','upload'):'')+`${tab==='sources'&&s.project.can_manage?`<section class="panel youtube-import"><form data-submit="datasets:import" data-kind="youtube"><label for="youtube-url">${T('Link video YouTube','YouTube video link')}</label><div class="youtube-import-row"><input id="youtube-url" name="url" placeholder="https://www.youtube.com/watch?v=..." required><button class="btn primary" type="submit">${icon('youtube',17)}${T('Lấy bình luận','Fetch comments')}</button></div><details class="annotation-extra"><summary>${T('Tùy chọn thu thập','Collection options')}</summary>${field('limit',T('Số bình luận tối đa','Maximum comments'),'','number',`min="1" step="1" placeholder="${T('Để trống để lấy tất cả','Leave blank to fetch all')}"`)}<label class="check-row"><input name="include_replies" type="checkbox" checked>${T('Lấy cả phản hồi','Include replies')}</label></details><div class="form-error-slot" aria-live="polite"></div></form></section>`:''}<div class="section-tabs">${[['sources',T('Video & nguồn dữ liệu','Videos & sources')],['comments',T('Tất cả bình luận','All comments')],['jobs',T('Tiến độ thu thập','Collection progress')]].map(([id,name])=>btn(name,'datasets:tab',tab===id?'active':'','',`data-tab="${id}"`)).join('')}</div>`+(tab==='comments'?commentView():tab==='sources'?sourceView():jobsView());}

function commentLabelCell(c){
 const m=c.mine;
 if(m?.status==='submitted'){
  const main=m.label?badge(m.label):`<span class="badge">${T('Không nhãn câu','No sentence label')}</span>`;
  const parts=[];
  if(m.spans?.length)parts.push(`<small class="datasets-meta">${m.spans.length} ${T('cụm từ','spans')}</small>`);
  if(m.note)parts.push(`<small class="datasets-meta" title="${esc(m.note)}">${T('Có ghi chú','Has note')}</small>`);
  return main+parts.join('');
 }
 if(m?.status==='skipped')return `<span class="badge orange">${T('Đã bỏ qua','Skipped')}</span>`;
 if(c.annotation_count>0)return `<span class="badge blue">${c.annotation_count} ${T('người đã gán','labelled')}</span>`;
 return `<span class="muted">${T('Chưa gán','Unlabelled')}</span>`;
}
function commentView(){const s=state.workspace,pages=Math.max(1,Math.ceil(data.total/20));return `<section class="panel"><form class="toolbar" data-submit="datasets:search"><div class="search-field">${icon('search',15)}<input name="q" placeholder="${T('Tìm bình luận…','Search comments…')}" value="${esc(query)}"></div><select name="status" class="filter-select" aria-label="${T('Trạng thái gán nhãn','Annotation status')}">${[['all',T('Tất cả trạng thái','All statuses')],['reviewed',T('Có nhãn người','Human-labelled')],['unreviewed',T('Chưa có nhãn người','No human labels')],['done',T('Tôi đã gán','Labelled by me')],['todo',T('Tôi chưa xử lý','My pending queue')],['skipped',T('Đã bỏ qua','Skipped')]].map(([k,t])=>`<option value="${k}" ${filter===k?'selected':''}>${t}</option>`).join('')}</select><select class="filter-select" name="label" aria-label="${T('Nhãn của tôi','My label')}"><option value="">${T('Mọi nhãn của tôi','All my labels')}</option>${s.labels.map(l=>`<option value="${esc(l.key)}" ${labelFilter===l.key?'selected':''}>${esc(l.name)}</option>`).join('')}</select><select name="source" class="filter-select" aria-label="${T('Nguồn','Source')}"><option value="">${T('Mọi nguồn','All sources')}</option>${s.sources.map(x=>`<option value="${x.id}" ${String(x.id)===sourceId?'selected':''}>${esc(x.name)}</option>`).join('')}</select><button class="btn" type="submit">${T('Lọc','Filter')}</button></form>${data.rows.length?`<div class="table-wrap"><table><thead><tr><th>ID</th><th>${T('Bình luận','Comment')}</th><th>${T('Nhãn đã gán','Saved label')}</th><th>${T('Nguồn','Source')}</th><th></th></tr></thead><tbody>${data.rows.map(c=>`<tr><td class="datasets-id-cell">#${c.id}</td><td class="datasets-comment-cell"><button type="button" class="comment-text inline-comment" data-action="datasets:inspect" data-id="${c.id}">${esc(c.text)}</button></td><td class="datasets-label-cell">${commentLabelCell(c)}</td><td class="datasets-source-cell" title="${esc(c.source)}">${esc(c.source)}</td><td class="datasets-action-cell">${btn(T('Mở','Open'),'datasets:open','sm','',`data-id="${c.id}"`)}</td></tr>`).join('')}</tbody></table></div>`:empty(T('Chưa có bình luận','No comments'),T('Thử đổi bộ lọc hoặc nhập thêm dữ liệu.','Change the filters or import data to get started.'))}<div class="auto-pagination">${btn(T('Trước','Previous'),'datasets:page','sm','',`data-page="${Math.max(1,page-1)}" ${page===1?'disabled':''}`)}<span>${page} / ${pages}</span>${btn(T('Tiếp','Next'),'datasets:page','sm','',`data-page="${page+1}" ${page>=pages?'disabled':''}`)}</div></section>`;}
function sourceView(){
 const s=state.workspace,editable=s.project.can_manage&&!s.preferences.locked&&!s.preferences.archived;
 if(!s.sources.length)return empty(T('Chưa có nguồn dữ liệu','No sources yet'),T('Thêm video, tệp CSV hoặc văn bản để bắt đầu.','Add a video, CSV or text to get started.'),editable?btn(T('Nhập dữ liệu','Import data'),'datasets:import','primary','plus'):'');
 const list=s.sources.filter(x=>[x.name,x.kind,x.metadata?.channel].join(' ').toLowerCase().includes(sourceFilter.toLowerCase()));
 if(sort==='count')list.sort((a,b)=>b.count-a.count);
 if(sort==='name')list.sort((a,b)=>a.name.localeCompare(b.name,'vi'));
 const status={running:T('Đang lấy','Collecting'),queued:T('Đang đợi','Queued'),complete:T('Hoàn tất','Complete'),failed:T('Có lỗi','Failed'),cancelled:T('Đã dừng','Stopped'),idle:T('Sẵn sàng','Ready')};
 return `<section class="panel source-list"><form class="source-filter" data-submit="datasets:filterSources">
 <strong>${num(list.length)} / ${num(s.sources.length)} ${T('nguồn','sources')}</strong>
 <input name="q" type="search" aria-label="${T('Tìm nguồn','Find source')}" placeholder="${T('Tìm tên nguồn hoặc kênh…','Search by source or channel…')}" value="${esc(sourceFilter)}">
 <select name="sort" aria-label="${T('Sắp xếp','Sort')}">${[['default',T('Mặc định','Default')],['count',T('Nhiều bình luận','Most comments')],['name',T('Tên A–Z','Name A–Z')]].map(([k,t])=>`<option value="${k}" ${k===sort?'selected':''}>${t}</option>`).join('')}</select>
 <button type="submit" class="btn">${icon('search',15)}${T('Lọc','Filter')}</button></form>
 ${list.map(x=>{
  const attrs=`data-id="${x.id}"`,canRun=attrs+(!x.count||!editable?' disabled':'');
  return `<article class="source-line"><div class="source-name"><span>${icon(x.kind==='youtube'?'youtube':'file',20)}</span><div><h2>${esc(x.name)}</h2>
  <small>${esc(x.kind.toUpperCase())} · ${esc(x.metadata?.channel||x.url||'#'+x.id)}</small></div></div>
  <div class="source-size"><b>${num(x.count)} ${T('bình luận','comments')}</b><small>${esc(status[x.fetch_state]||x.fetch_state||'—')}</small></div>
  <div class="source-buttons">${btn(T('Xem','View'),'datasets:sourceFilter','sm','',attrs)}
  ${editable&&!DEMO?btn(T('Gán bằng AI','Pre-label'),'datasets:sourcePredict','sm','spark',canRun):''}
  ${btn(DEMO?T('Gán thủ công','Manual'):T('Duyệt','Review'),'datasets:annotateSource','primary sm','edit',attrs+(!x.count?' disabled':''))}
  ${editable?btn(icon('settings',16),'datasets:sourceMenu','sm','',attrs+' aria-label="'+T('Quản lý','Manage')+' '+esc(x.name)+'"'):''}</div></article>`;
 }).join('')||`<p class="flow-note">${T('Không tìm thấy nguồn. Xóa từ khóa rồi lọc lại.','No matching sources. Clear the search and retry.')}</p>`}</section>`;
}
function jobsView(){return panel(T('Tác vụ của dự án','Project jobs'),jobs.length?`<div class="jobs-list">${jobs.map(j=>`<article class="job-row"><div class="between"><div><b>#${j.id} · ${esc(j.kind)}</b><p>${esc(j.message)}</p></div>${jobBadge(j.status)}</div><div class="progress"><span style="width:${j.progress}%"></span></div><div class="between"><small>${j.progress}% · ${date(j.updated_at)}</small><div class="flex gap8">${['queued','running'].includes(j.status)?btn(T('Dừng','Stop'),'datasets:job','sm danger','',`data-id="${j.id}" data-mode="cancel"`):['failed','cancelled'].includes(j.status)?btn(T('Tiếp tục','Resume'),'datasets:job','sm','refresh',`data-id="${j.id}" data-mode="retry"`):''}</div></div></article>`).join('')}</div>`:empty(T('Không có tác vụ đang hiển thị','No jobs to display'),DEMO?T('Tác vụ train/API/YouTube thực thi khi chạy backend. Model có sẵn vẫn dự đoán thật trong demo.','Training, API and YouTube jobs require the backend. Bundled models still run real inference in this demo.'):T('Các tác vụ nhập CSV, train hoặc gọi AI sẽ xuất hiện ở đây.','CSV imports, training and AI jobs appear here.')),T('Dừng được áp dụng ở checkpoint, sau khi yêu cầu API đang chạy kết thúc.','Cancellation takes effect at a checkpoint after an in-flight API request completes.'),btn(T('Làm mới','Refresh'),'datasets:reload','sm','refresh'));}
function importModal(kind='text'){
 const tabs=DEMO?[['text',T('Văn bản','Text'),'file']]:[['text',T('Văn bản','Text'),'file'],['csv','CSV','database'],['json','JSON','file'],['youtube','YouTube','youtube']];
 modal(T('Nhập dữ liệu','Import data'),`<div class="import-dialog"><nav class="import-methods" aria-label="${T('Loại dữ liệu','Import method')}">${tabs.map(([id,name,ico])=>btn(name,'datasets:importTab',kind===id?'active':'',ico,`data-tab="${id}" aria-pressed="${kind===id}"`)).join('')}</nav><form data-submit="datasets:import" data-kind="${kind}">
 ${kind==='youtube'?`${field('url',T('Link video YouTube','YouTube video link'),'','text','required placeholder="https://www.youtube.com/watch?v=…"')}${field('name',T('Tên nguồn','Source name'),'','text','maxlength="200" placeholder="YouTube"')}<div class="import-options">${field('limit',T('Số bình luận tối đa','Maximum comments'),'','number',`min="1" step="1" placeholder="${T('Để trống để lấy tất cả','Leave blank to fetch all')}"`)}<label class="import-checkbox"><input name="include_replies" type="checkbox" checked><span>${T('Bao gồm phản hồi','Include replies')}</span></label></div>`:`${field('name',T('Tên nguồn','Source name'),'','text','maxlength="200"')}${kind==='text'?textarea('text',T('Nội dung bình luận','Comments'),'','required rows="6" placeholder="Mỗi dòng một bình luận"'):kind==='json'?`${field('file',T('Tệp JSON','JSON file'),'','file','required accept=".json"')}<p>${T('Mảng chuỗi hoặc đối tượng gồm text, label, author và id. Chỉ text bắt buộc.','Array of strings or objects with text, label, author and id. Only text is required.')}</p>`:`${field('file',T('Tệp CSV','CSV file'),'','file','required accept=".csv"')}<details class="import-mapping"><summary>${T('Thiết lập cột','Column mapping')}</summary><div class="form-columns">${field('text_column',T('Nội dung','Text'),'text')}${field('label_column',T('Nhãn','Label'),'label')}${field('author_column',T('Tác giả','Author'),'author')}${field('id_column','ID','id')}</div></details>`}`}
 <div class="import-preview" role="status"></div>
 ${formEnd(kind==='youtube'?T('Lấy bình luận','Fetch comments'):DEMO?T('Nhập dữ liệu','Import data'):T('Xem trước','Preview'))}</form></div>`);
 const form=document.querySelector('.import-dialog form');
 if(kind!=='youtube'&&!DEMO)form.oninput=()=>{
  form.dataset.revision=String(Number(form.dataset.revision||0)+1);
  delete form.dataset.validated;form.querySelector('.import-preview').replaceChildren();
  form.querySelector('[type=submit]').textContent=T('Xem trước','Preview');
 };
}

export async function action(name,el){if(name==='inspect'){
 const row=data.rows.find(x=>x.id===Number(el.dataset.id));if(!row)return;
 const src=state.workspace.sources.find(x=>x.id===row.source_id);
 modal(T('Chi tiết bình luận','Comment details')+' #'+row.id,`<div class="comment-drawer">${commentCard({...row,video_title:src?.metadata?.title,video_channel:src?.metadata?.channel,video_description:src?.metadata?.description_clean||src?.metadata?.description},{contextOpen:{video:true,parent:true}})}
 <h3>${T('Nhãn đã lưu','Saved labels')}</h3>${commentLabelCell(row)}<p>${esc(row.mine?.note)}</p>
 ${btn(T('Mở gán thủ công','Open manual annotation'),'datasets:open','primary','edit',`data-id="${row.id}"`)}</div>`);return;
 }
 if(name==='annotateSource'){selectAnnotationSource(el.dataset.id);navigate(DEMO?'manual-annotation':'human-review');return;}if(name==='viewStatus'){sessionStorage.setItem('annotaflow.viewStatus.'+state.workspace.project.id,el.dataset.status||'all');if(state.route==='datasets'){await load();await refresh(undefined,false);}else{navigate('datasets');}return;}if(name==='import'){importModal();return;}if(name==='importTab'){importModal(el.dataset.tab);return;}if(name==='tab'){tab=el.dataset.tab;await refresh();return;}if(name==='page'){page=Number(el.dataset.page);await refresh();return;}if(name==='reload'){await refresh();return;}if(name==='open'){closeModal();selectAnnotationSource(sourceId);sessionStorage.setItem('annotaflow.openComment',el.dataset.id);navigate('manual-annotation');return;}if(name==='sourceFilter'){selectAnnotationSource(el.dataset.id);query=labelFilter='';filter='all';sourceId=el.dataset.id;tab='comments';page=1;if(state.route!=='datasets'){sessionStorage.setItem('annotaflow.viewSource.'+state.workspace.project.id,sourceId);navigate('datasets');return;}await refresh();return;}if(name==='job'){await api(`studio/jobs/${el.dataset.id}/action`,{project:state.workspace.project.id,action:el.dataset.mode});await refresh();return;}
 const source=state.workspace.sources.find(x=>x.id===Number(el.dataset.id));if(!source)return;
 if(name==='sourcePredict'){selectAnnotationSource(source.id);closeModal();navigate('annotation');return;}
 if(name==='sourceMenu')modal(T('Quản lý nguồn','Manage source'),`<h3 class="mb16">${esc(source.name)}</h3>${btn(T('Gợi ý AI','AI suggestions'),'datasets:sourcePredict','','brain',`data-id="${source.id}"`)}<form data-submit="datasets:rename" data-id="${source.id}">${field('name',T('Tên nguồn','Source name'),source.name,'text','required')}${formEnd()}</form>${source.kind==='youtube'?`<div class="setting-row"><div><b>${T('Tiếp tục thu thập','Continue collection')}</b><p class="form-hint">${T('Dùng checkpoint và loại trùng; giữ dữ liệu đang có.','Uses checkpoints and deduplication; preserves existing data.')}</p></div>${btn(T('Tiếp tục','Continue'),'datasets:continue','','refresh',`data-id="${source.id}"`)}</div>`:''}<div class="setting-row"><div><b>${T('Xóa nguồn','Delete source')}</b><p class="form-hint">${T('Xóa nguồn cùng toàn bộ bình luận, nhãn và lượt kiểm tra liên quan. Không thể hoàn tác.','Delete this source and all related comments, annotations and review tasks. This cannot be undone.')}</p></div>${btn(T('Xóa nguồn','Delete source'),'datasets:deleteSource','danger','',`data-id="${source.id}"`)}</div>`,true);
 if(name==='continue'){if(DEMO){nativeRequired();return;}await api(`studio/sources/${source.id}/action`,{project:state.workspace.project.id,action:'continue',limit:null,include_replies:true});closeModal();tab='jobs';await refresh();}
 if(name==='deleteSource')modal(T('Xác nhận xóa nguồn','Confirm source deletion'),`<form data-submit="datasets:deleteSource" data-id="${source.id}"><p class="form-hint">${T('Toàn bộ bình luận, nhãn người, nhãn gold và lượt kiểm tra của nguồn sẽ bị xóa vĩnh viễn. Nhập đúng tên nguồn để xác nhận.','All comments, human annotations, gold annotations and review tasks for this source will be permanently deleted. Type the source name to confirm.')}</p>${field('confirm',source.name,'','text','required')}${formEnd(T('Xóa nguồn','Delete source'))}</form>`);
}
export async function submit(name,f){const v=Object.fromEntries(new FormData(f)),p=state.workspace.project.id;if(name==='filterSources'){sourceFilter=v.q.trim();sort=v.sort;await refresh();return;}if(name==='search'){query=v.q;labelFilter=v.label||'';filter=v.status;sourceId=v.source;selectAnnotationSource(sourceId);page=1;await refresh();return;}if(name==='import'){let result;if(f.dataset.kind==='youtube'){if(DEMO){nativeRequired();return;}result=await api('youtube',{...v,project:p,include_replies:f.include_replies.checked}); }else result=DEMO?await api('import',{...v,project:p}):await submitImport(f,p);
 if(!result)return;
 closeModal();tab=result.job?'jobs':'comments';
 if(!result.job&&result.source_id){sourceId=String(result.source_id);page=1;filter='all';query=labelFilter='';}
 await refresh();if(!result.job&&result.source_id)selectAnnotationSource(sourceId);toast(result.imported!==undefined?T(`Đã nhập ${result.imported} bình luận.`,`${result.imported} comments imported.`):T('Đã tạo tác vụ. Theo dõi tiến độ ở đây.','Job created. Track its progress here.'));return;}
 if(DEMO){nativeRequired();return;}const id=f.dataset.id;await api(`studio/sources/${id}/action`,{project:p,...v,action:name==='rename'?'rename':name==='deleteSource'?'delete':v.action});closeModal();tab='jobs';await refresh();}
export async function change(e){
 if(state.busy||state.loading)return;
 const f=e.target.form;
 if(f?.dataset.submit==='datasets:search'&&['status','source','label'].includes(e.target.name))return submit('search',f);
 if(f?.dataset.submit==='datasets:filterSources'&&e.target.name==='sort')return submit('filterSources',f);
}
