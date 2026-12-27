import {runWizard} from '../../core/run-wizard.js?v=3ed830cee01e';
import {runOptions,updateOptions,contextLabel} from '../../core/context-options.js?v=3ed830cee01e';
import {annotationSourceId,selectAnnotationSource,sourceScopeBar,sourceQuery,scopeDraftKind} from '../../core/annotation-scope.js?v=3ed830cee01e';
import {state,DEMO} from '../../core/state.js?v=3ed830cee01e';
import {api,projectQuery,exportFile} from '../../core/api.js?v=3ed830cee01e';
import {refresh,navigate} from '../../core/events.js?v=3ed830cee01e';
import {readDraft,writeDraft,clearDraft,rememberWorkspace} from '../../core/workspace-drafts.js?v=3ed830cee01e';
import {T,esc,icon,badge,heading,btn,select,textarea,field,formEnd,modal,closeModal,toast,dismissToast,empty} from '../../core/ui.js?v=3ed830cee01e';
import {workspace,suggestion,translationView,waitingForLLM} from './workspace.js?v=3ed830cee01e';
import {administration} from './administration.js?v=3ed830cee01e';
import {startAssistedRun,watchRun,watchedRuns,unwatch,runProgress} from '../../core/run-watch.js?v=3ed830cee01e';
import {queueComment,statusBadge,reviewStats} from './review-status.js?v=3ed830cee01e';
import {progressCard,tickDelay,updateProgress} from './progress.js?v=3ed830cee01e';
import {groupPanel,groupFor,groupName,pairedRun} from './groups.js?v=3ed830cee01e';
import {bulkButton,previewBulk,saveBulk} from './bulk-review.js?v=3ed830cee01e';

let queuePage=0;
let showGroups=false,preferredGroup='disagreement';
const priorityKey=()=>scopeDraftKind('review-priority-'+runId,scopeId);
let preparing=null,readyOnly=false,checking=false,nextCheck=0;
const modeKey=()=>scopeDraftKind('review-mode-'+runId,scopeId);
const selectedRun=()=>data.runs?.find(r=>String(r.id)===String(runId));
const modeVersion=run=>[run.api_job?.id,run.local_job?.id].join('/');
const activeJob=job=>job&&['queued','running'].includes(job.status);
let data={},rows=[],runId='',current=null,inspection=null,projectId=null,queueFilter='all',scopeId='';
let labelCatalog={labels:[]},pairDraft=null,restorePairId=null,requestSequence=0,predictionRefreshing=false,lastSavedPairId=null;
const translationTasks=new Map();
const humanStatus=()=>({confirmed:T('Đã xác nhận','Confirmed'),draft:T('Chưa xác nhận','Unconfirmed'),blind:T('Đang chọn độc lập','Independent'),preliminary:T('Đã lưu lựa chọn','Saved pick'),escalated:T('Chờ phân xử','Escalated'),resolved:T('Đã phân xử','Resolved'),needs_context:T('Cần ngữ cảnh','Needs context'),undecidable:T('Không thể quyết định','Undecidable'),skipped:T('Đã bỏ qua','Skipped')});
const reviewStatus=()=>({awaiting_review:T('Chờ người duyệt','Awaiting review'),awaiting_adjudication:T('Cần phân xử','Needs adjudication'),reviewed:T('Đã có nhãn người','Reviewed'),adjudicated:T('Đã phân xử','Adjudicated')});
const choices=labels=>[['',T('— Chọn nhãn —','— Choose a label —')],...labels.filter(l=>l.enabled!==false).map(l=>[l.key,l.name])];
const form=()=>document.querySelector('form[data-submit="collaboration:decision"]');
const locked=()=>state.workspace.preferences.locked||state.workspace.preferences.archived;
const needsReview=row=>row.review_state==='awaiting_review'&&row.state!=='stale'&&!['confirmed','skipped','needs_context','undecidable'].includes(row.mine?.status);
const eligibleReview=row=>needsReview(row)&&(!readyOnly||row.has_suggestion);
const priorityDisagreement=row=>row.state==='disagreement'&&needsReview(row);
const preferred=row=>eligibleReview(row)&&groupFor(row)===preferredGroup;
const order=row=>preferred(row)?0:priorityDisagreement(row)?1:2;
const orderedQueue=()=>[...rows].sort((a,b)=>order(a)-order(b));
const reviewed=row=>['reviewed','adjudicated'].includes(row.review_state);
const bulkSaved=decision=>['bulk_accept','bulk_reuse'].includes(decision?.history?.at(-1)?.action);
const reused=decision=>decision?.history?.at(-1)?.action==='bulk_reuse';
const decisionName=(d,map)=>reused(d)?T('Dùng lại nhãn cũ','Previous label reused'):bulkSaved(d)?T('Duyệt hàng loạt','Bulk accepted'):map[d?.status]||d?.status;
const skipped=row=>row.mine?.status==='skipped'&&row.review_state==='awaiting_review';
const finishedQueue=()=>rows.length>0&&!rows.some(needsReview)&&rows.some(r=>reviewed(r)||skipped(r)||r.review_state==='awaiting_adjudication');
function reviewSummary(){
 const pending=rows.filter(r=>!reviewed(r));
 const remaining=pending.length;
 const skippedCount=pending.filter(skipped).length;
 const waiting=pending.filter(r=>r.review_state==='awaiting_adjudication').length;
 const stale=remaining-skippedCount-waiting;
 const run=data.runs.find(r=>String(r.id)===String(runId));
 const scoped=scopeId&&run?.total_count>rows.length;
 const mine=rows.filter(r=>r.mine?.status==='confirmed').length;
 const manager=state.workspace.project.can_manage;
 const title=remaining?T(`Còn ${remaining} bình luận cần xử lý`,remaining===1?'1 comment still needs attention':`${remaining} comments still need attention`):
  scoped?T('Đã duyệt xong nguồn này','Source review complete'):T('Đã duyệt xong lượt này','Review complete');
 const counts=[
  [skippedCount,T('đã bỏ qua','skipped')],[waiting,T('chờ phân xử','awaiting adjudication')],
  [stale,T('cần kiểm tra lại','to recheck')]
 ].filter(([n])=>n).map(([n,label])=>n+' '+label).join(' · ');
 const detail=remaining?counts:mine===rows.length?
  T(`Đã lưu nhãn của bạn cho ${mine} bình luận.`,mine===1?'Your label has been saved.':`Your labels for all ${mine} comments have been saved.`):
  T(`Cả ${rows.length} bình luận đã được duyệt. Bạn đã xác nhận ${mine} câu.`,`All ${rows.length} comments have been reviewed. You confirmed ${mine}.`);
 const comparable=rows.filter(r=>typeof r.matches_suggestion==='boolean');
 const bulk=rows.filter(r=>bulkSaved(r.mine)).length;
 const kept=rows.filter(r=>reused(r.mine)).length;
 const matches=comparable.filter(r=>r.matches_suggestion).length;
 const seconds=Math.round(rows.reduce((t,r)=>t+Number(r.review_seconds||0),0));
 const stats=mine?`<div class="review-totals">
 <div><b>${matches}</b>${T('Trùng gợi ý đã xem','Matched a shown label')}</div>
 <div><b>${comparable.length-matches}</b>${T('Khác mọi gợi ý đã xem','Different from all shown')}</div>
 ${bulk?`<div><b>${bulk}</b>${T('Duyệt hàng loạt','Bulk accepted')}${kept?`<small>${T(`Gồm ${kept} nhãn cũ khác AI`,`Includes ${kept} previous labels differing from AI`)}</small>`:''}</div>`:''}
 ${!bulk||mine-comparable.length>bulk?`<div><b>${mine-comparable.length-bulk}</b>${T('Không đối chiếu','No comparison')}</div>`:''}
 <div><b>${Math.floor(seconds/60)}m ${seconds%60}s</b>${T('Thời gian bạn duyệt','Your review time')}</div></div>`:'';
 const actions=[];
 if(skippedCount)actions.push(btn(T('Duyệt câu đã bỏ qua','Review skipped comments'),'collaboration:reviewSkipped','primary','arrow'));
 if(waiting)actions.push(btn(T('Xem câu chờ phân xử','View pending adjudications'),'collaboration:pending',actions.length?'':'primary'));
 if(stale)actions.push(btn(T('Kiểm tra câu còn lại','Recheck remaining comments'),'collaboration:recheck',actions.length?'':'primary'));
 if(!remaining&&manager){
  if(run?.api_job)actions.push(btn(T('Đo hiệu quả','Measure impact'),'collaboration:measure','primary','chart'));
  actions.push(`<a class="btn ${run?.api_job?'':'primary'}" href="#exports">${icon('download',16)}${T('Xuất dữ liệu','Export data')}</a>`);
 }
 if(!remaining&&!manager)actions.push(`<a class="btn primary" href="#overview">${T('Về tổng quan','Back to overview')}</a>`);
 if(mine)actions.push(btn(T('Xem nhãn đã lưu','View saved labels'),'collaboration:saved'));
 return `<section class="hitl-run-summary ${remaining?'is-pending':'is-complete'}" aria-labelledby="review-result" tabindex="-1">
  <div class="hitl-run-summary-icon">${icon(remaining?'clock':'check',30)}</div>
  <div role="status"><small>${T('Lượt','Run')} #${esc(runId)} · ${rows.length-remaining}/${rows.length} ${T('đã duyệt','reviewed')}</small>
  <h2 id="review-result">${title}</h2><p>${detail}</p></div>
  ${reviewStats(rows,run,manager&&!locked())}${stats}
  <div class="hitl-run-summary-actions">${actions.join('')}</div></section>`;
}
function showSummary(){
 ++requestSequence;
 current=null;pairDraft=null;restorePairId=null;queueFilter='all';
 clearDraft(scopeDraftKind('pair',scopeId));
 viewState();dismissToast();
 const slot=document.querySelector('#hitl-workspace-slot');
 if(!slot)return;
 slot.innerHTML=reviewSummary();
 drawQueue();
 document.querySelector('.hitl-queue').open=false;
 slot.firstElementChild.focus({preventScroll:true});
 document.querySelector('#hitl-progress').scrollIntoView({block:'nearest'});
 slot.scrollIntoView({block:'nearest'});
}
const viewState=()=>writeDraft(scopeDraftKind('pair-view',scopeId),{run_id:runId,queue_filter:queueFilter});
function defaultDraft(c){return {pair_id:c.id,run_id:runId,source_id:c.source_id,text:c.text,selected_label:c.mine.label||c.mine.preliminary_label||'',note:c.mine.note||'',action:c.requires_preliminary?'preliminary':'confirm',spans:structuredClone(c.my_spans||[]),picked:[],last_pick:null,revision:c.mine.revision,annotation_revision:c.annotation_revision,queue_filter:queueFilter,open:true};}
function continuedDraft(editing,result,source){
 // A new pair has its own decision. Only carry edits, never an old write token.
 const {text,selected_label,note,action,spans,picked,last_pick,tools_open,context_open,translation,queue_filter}=editing;
 const draft={pair_id:result.pair_id,run_id:result.id,source_id:Number(source),text,tools_open,context_open,translation,queue_filter,open:true};
 if(selected_label||note||spans.length||picked.length||!['confirm','preliminary'].includes(action)){
  Object.assign(draft,{selected_label,note,action,spans,picked,last_pick,origin_revision:editing.annotation_revision});
 }
 return draft;
}
async function checkDraft(c,draft){
 if(c.mine.revision===draft.revision&&c.annotation_revision===(draft.origin_revision??draft.annotation_revision))return;
 // Older native servers expose the shared label only in the manual workspace.
 // Read it only after assistance was revealed, and only for this exact comment.
 let saved=c.my_annotation;
 if(saved===undefined&&c.revealed&&c.annotation_revision){
  const {comment}=await api('studio/workspace'+projectQuery()+'&source='+c.source_id+'&comment='+c.comment_id);
  if(comment?.id===c.comment_id&&comment.mine?.revision===c.annotation_revision)saved=comment.mine;
 }
 c.conflict={saved};
}
function resolveDraft(useSaved){
 if(!current?.conflict||!pairDraft||locked())return;
 const saved=current.conflict.saved;
 delete pairDraft.origin_revision;
 if(useSaved){
  const fresh=defaultDraft(current);
  if(saved)Object.assign(fresh,{selected_label:saved.label||'',note:saved.note||'',spans:structuredClone(saved.spans),action:saved.status==='skipped'?'skip':'confirm'});
  pairDraft={...pairDraft,...fresh};
 }else{
  pairDraft.revision=current.mine.revision;
  pairDraft.annotation_revision=current.annotation_revision;
 }
 delete current.conflict;
 drawPair();persistDraft();
 const options=form()?.querySelector('.sentence-options');
 (options?.querySelector('.selected')||options?.querySelector('button'))?.focus();
}
export async function load(){
 if(DEMO)return;
 preparing=null;readyOnly=false;queuePage=0;showGroups=false;preferredGroup='disagreement';
 if(projectId!==state.workspace.project.id||scopeId!==annotationSourceId()){projectId=state.workspace.project.id;scopeId=annotationSourceId();runId='';queueFilter='all';current=null;pairDraft=null;lastSavedPairId=null;}
 const view=readDraft(scopeDraftKind('pair-view',scopeId));if(view){runId=view.run_id;queueFilter=view.queue_filter;}
 const saved=readDraft(scopeDraftKind('pair',scopeId));restorePairId=saved?.open?saved.pair_id:null;if(saved?.open){runId=saved.run_id;queueFilter=saved.queue_filter||'all';}
 labelCatalog=await api('studio/labels'+projectQuery());state.workspace.labels=labelCatalog.labels;
 const incoming=sessionStorage.getItem('annotaflow.humanRun');
 if(incoming){const selection=JSON.parse(incoming);sessionStorage.removeItem('annotaflow.humanRun');if(selection.project===projectId){persistDraft();runId=selection.id;current=null;restorePairId=null;clearDraft(scopeDraftKind('pair',scopeId));viewState();}}
 data=await api('studio/collaboration'+projectQuery()+sourceQuery());if(data.blind){rows=[];return;}
 if(scopeId&&String(data.scope_source_id)!==scopeId)throw new Error(T('Backend chưa hỗ trợ hàng đợi theo video. Khởi động lại backend trước khi gán nhãn.','Backend does not support video-scoped queues yet. Restart the backend first.'));
 if(!data.runs.some(r=>String(r.id)===String(runId))){runId=data.runs[0]?.id||'';restorePairId=null;current=null;}
 const run=selectedRun(),mode=readDraft(modeKey());
 const choice=run&&mode?.version===modeVersion(run)?mode.choice:'';
 if(run)unwatch(run.id,scopeId);
 const active=run&&[run.local_job,run.api_job].some(activeJob);
 const preview=active&&!run.requires_both&&run.options?.resume_of&&saved?.open&&restorePairId&&choice==='preview';
 rows=runId&&(!active||preview)?await fetchRows():[];
 const stopped=run&&[run.local_job,run.api_job].some(job=>job?.status==='cancelled');
 const missing=stopped||rows.some(r=>needsReview(r)&&!r.has_suggestion);
 readyOnly=choice==='ready'&&missing&&rows.some(r=>r.has_suggestion&&needsReview(r));
 if(run&&(run.local_job||run.api_job)&&!preview&&(active||(missing&&!readyOnly&&choice!=='manual'))){
  const view={run,source:scopeId,locked:locked(),canPreview:Boolean(!run.requires_both&&run.options?.resume_of&&saved?.open&&restorePairId)};
  await updateProgress(view);
  if(view.offline||!view.progress.can_auto_open){
   if(!view.offline&&!view.progress.active&&!rows.length)rows=await fetchRows();
   view.canReview=rows.some(r=>r.has_suggestion&&needsReview(r));
   if(view.offline||view.progress.active||!finishedQueue()){
    ++requestSequence;current=null;pairDraft=null;preparing=view;nextCheck=Date.now()+1000;
    return;
   }
  }
  if(!rows.length)rows=await fetchRows();
 }
 if(readyOnly&&!rows.some(r=>r.id===restorePairId&&r.has_suggestion)){restorePairId=null;current=null;pairDraft=null;}
 if(restorePairId&&!rows.some(r=>r.id===restorePairId))restorePairId=null;
 if(finishedQueue()&&!(restorePairId&&(saved?.revisiting||saved?.conflict_pending))){
  current=null;pairDraft=null;restorePairId=null;
 }
 if(pairedRun(run)){
  const savedPriority=readDraft(priorityKey());
  const chosen=savedPriority?.version===modeVersion(run);
  if(chosen)preferredGroup=savedPriority.group;
  showGroups=Boolean(!chosen&&!choice&&!restorePairId&&!current&&rows.some(eligibleReview)
   &&['parallel','local_first'].includes(run.options.inference_mode));
 }
}
async function fetchRows(){
 const result=await api('studio/collaboration/runs/'+runId+(scopeId?'?source='+encodeURIComponent(scopeId):''));
 if(scopeId&&String(result.scope_source_id)!==scopeId)throw new Error(T('Backend chưa lọc hàng đợi theo video. Khởi động lại backend trước khi tiếp tục.','Backend did not filter the queue by video. Restart the backend before continuing.'));
 return result.rows;
}
const groupResults=()=>groupPanel(selectedRun(),rows,eligibleReview,preferredGroup,state.workspace.project.can_manage&&!locked());
export function render(){
 if(preparing)return `<div class="workspace-focused">${heading(T('Chuẩn bị duyệt nhãn · HITL','Preparing review · HITL'),T('Theo dõi kết quả gán nhãn sơ bộ của lượt này.','Track model results for this run.'))}${sourceScopeBar('human-review')}
  <div class="run-picker"><label for="paired-run">${T('Lượt hỗ trợ','Assisted run')}</label><select id="paired-run">${data.runs.map(r=>`<option value="${r.id}" ${String(r.id)===String(runId)?'selected':''}>#${r.id} · ${r.count} ${T('bình luận','comments')}</option>`).join('')}</select></div>
  <div id="run-progress">${progressCard(preparing,state.workspace.project.can_manage&&!locked())}</div></div>`;
 const title=heading(T('Duyệt nhãn · HITL','Review labels · HITL'),T('Xem bình luận, kiểm tra gợi ý và bấm nhãn để lưu.','Read the comment, check suggestions, and click a label to save.'),btn(state.workspace.project.can_manage?T('Quản lý nhãn','Label management'):T('Xem bộ nhãn','View labels'),'collaboration:manageLabels')+btn(T('Hướng dẫn','Guidelines'),'collaboration:guide'))+sourceScopeBar('human-review');
 if(DEMO)return `<div class="workspace-focused">${title}${empty(T('Duyệt hai gợi ý cần backend','Paired suggestions require the backend'),T('Mở backend để dùng dữ liệu, dự đoán và lịch sử duyệt thật.','Run the Django backend for real predictions and review history.'),`<a class="btn" href="#manual-annotation">${T('Gán nhãn thủ công','Manual annotation')}</a>`)}</div>`;
 if(data.blind)return `<div class="workspace-focused">${title}${!data.blind_pairs?.length?`<a class="btn primary" href="#budget">${T('Tiếp tục lượt độc lập','Continue blind review')}</a>`:''}<div id="hitl-workspace-slot">${empty(T('Tiếp tục mẫu đang làm','Finish current blind sample'),T('Hoàn tất lượt độc lập đang mở trước khi nhận mẫu khác.','Complete the active independent sample before claiming another.'))}${(data.blind_pairs||[]).map(id=>btn(T('Mở mẫu đang làm','Open active sample'),'collaboration:open','primary','',`data-id="${id}"`)).join('')}</div></div>`;
 return `<div class="workspace-focused">${title}<div id="hitl-progress">${progressMarkup()}</div>`+
 (state.workspace.project.is_demo?`<p class="hitl-demo-notice">${T('Dữ liệu minh họa · Không phải kết quả thực nghiệm.','Illustrative sample data · Not experimental results.')}</p>`:'')+
 `<div id="hitl-workspace-slot">${showGroups?groupResults():current&&pairDraft?workspace(current,pairDraft,labelCatalog.labels,state.workspace.preferences,workspacePosition()):finishedQueue()&&!restorePairId?reviewSummary():empty(rows.length?T('Đang mở bình luận…','Opening comment…'):T('Chưa có lượt hỗ trợ gán nhãn','No assisted review runs yet'),T('Tạo lượt hỗ trợ hoặc mở Gán nhãn thủ công để bắt đầu mà chưa cần model/API.','Create an assisted run or open Manual annotation to start without a model/API.'),`<a class="btn" href="#manual-annotation">${T('Gán nhãn thủ công','Manual annotation')}</a>`)}</div>`+
 `<details class="annotation-extra hitl-queue"><summary>${T('Hàng đợi người duyệt','Review queue')} · ${rows.length} ${T('bình luận','comments')} <span id="hitl-queue-priority" class="hitl-priority-count">${priorityCount()}</span></summary><div id="hitl-queue-body">${humanQueue()}</div></details>`+
 `<details class="annotation-extra hitl-administration"><summary>${T('Cấu hình, phản hồi và báo cáo','Settings, feedback & reports')}</summary>${administration(data,runId)}</details></div>`;
}
function workspacePosition(){
 const queue=orderedQueue(),index=queue.findIndex(r=>r.id===current?.id);
 const start=Math.max(0,Math.min(index-3,queue.length-9));
 const nearby=data.blind||current?.requires_preliminary||index<0?[]:queue.slice(start,start+9).map(r=>({
  id:r.id,comment:r.comment_id,active:r.id===current.id,
  status:reviewed(r)?'saved':skipped(r)?'skipped':r.review_state==='awaiting_adjudication'?'waiting':priorityDisagreement(r)?'different':'pending'
 }));
 return {nearby,index:index+1,total:queue.length,can_manage:state.workspace.project.can_manage};
}
function progressMarkup(){
 const count=rows.filter(reviewed).length;
 return `<div class="hitl-progress-rail"><div class="hitl-progress-count"><b>${count}<span> / ${rows.length}</span></b><span>${T('đã duyệt','reviewed')}</span></div><progress value="${count}" max="${Math.max(1,rows.length)}" aria-label="${T('Tiến độ duyệt nhãn','Review progress')}"></progress>
 <details class="hitl-run-options"><summary>${T('Lượt hỗ trợ','Assisted run')} ${runId?'#'+esc(runId):''}</summary><div class="hitl-run-controls"><label for="paired-run">${T('Chọn lượt','Select run')}</label><select id="paired-run">${(data.runs||[]).map(r=>`<option value="${r.id}" ${String(runId)===String(r.id)?'selected':''}>#${r.id} · ${r.count} ${T('mẫu','items')} (${esc(contextLabel(r.options))})</option>`).join('')}</select>${btn(T('Tải tiến độ','Refresh progress'),'collaboration:reload','sm')}</div></details>
 <div class="review-links">${bulkButton(!locked()&&rows.some(needsReview))}${pairedRun(selectedRun())&&!showGroups?btn(T('Thống kê','Results'),'collaboration:groups','sm','chart'):''}${btn(T('Hàng đợi','Queue'),'collaboration:queue','sm')}${state.workspace.project.can_manage?btn(T('Tạo lượt','New run'),'collaboration:start','sm','plus'):''}</div></div>`;
}
function priorityCount(){
 const count=rows.filter(priorityDisagreement).length;
 return count?`${count} ${T('bất đồng chờ duyệt','disagreements pending')}`:'';
}
const pageSize=50;
function humanQueue(){
 const hMap=humanStatus(),rMap=reviewStatus();
 const filtered=orderedQueue().filter(row=>{
  if(queueFilter==='all')return true;
  if(queueFilter==='disagreement')return priorityDisagreement(row);
  if(queueFilter==='manual')return row.manual_review;
  if(queueFilter.startsWith('group-'))return groupFor(row)===queueFilter.slice(6);
  if(queueFilter==='mine')return row.mine?.status==='confirmed';
  return row.review_state===queueFilter;
 });
 const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
 queuePage=Math.min(queuePage,pages-1);
 const page=filtered.slice(queuePage*pageSize,(queuePage+1)*pageSize);
 const pagination=pages<2?'':`<div class="auto-pagination">
 ${btn(T('Trước','Previous'),'collaboration:page','sm','',`data-page="${queuePage-1}" ${!queuePage?'disabled':''}`)}
 <span>${queuePage+1} / ${pages} · ${filtered.length} ${T('bình luận','comments')}</span>
 ${btn(T('Tiếp','Next'),'collaboration:page','sm','',`data-page="${queuePage+1}" ${queuePage===pages-1?'disabled':''}`)}</div>`;
 const filters=[
  ['all',T('Tất cả','All')],['disagreement',T('Bất đồng chờ duyệt','Pending disagreements')],
  ['manual',T('Đã duyệt thủ công','Reviewed manually')],
  ...['agreement','disagreement','local_confident','local_fallback','api_fallback','unavailable','stale']
   .filter(k=>rows.some(r=>groupFor(r)===k)).map(k=>['group-'+k,groupName(k)]),
  ['awaiting_review',T('Chờ người duyệt','Awaiting review')],['awaiting_adjudication',T('Cần phân xử','Needs adjudication')],
  ['mine',T('Tôi đã xác nhận','Confirmed by me')]
 ];
 const body=page.map(r=>`<tr ${current?.id===r.id?'aria-current="true"':''}>
  <td data-label="${T('Bình luận','Comment')}">${queueComment(r)}</td>
  <td data-label="${T('Gợi ý máy','Model suggestion')}">${statusBadge(r)}</td>
  <td data-label="${T('Người duyệt','Reviewer')}"><div class="hitl-reviewer-status">
    <b>${esc(r.mine?.status==='confirmed'&&r.review_state==='reviewed'?decisionName(r.mine,hMap):rMap[r.review_state])}</b>
    ${r.mine&&r.mine.status!=='draft'&&!(r.mine.status==='confirmed'&&r.review_state==='reviewed')?`<p>${esc(decisionName(r.mine,hMap))}</p>`:''}
    ${r.mine?.status==='confirmed'&&r.mine.label?badge(r.mine.label):''}
    ${r.feedback_approved?`<small>${T('Đã duyệt dùng làm phản hồi','Approved for feedback')}</small>`:''}
  </div></td>
  <td data-label="${T('Thao tác','Actions')}"><div class="table-actions">
    ${btn(T('Mở duyệt','Review'),'collaboration:open','sm','',`data-id="${r.id}" title="${T('Duyệt / sửa nhãn','Review / edit label')}"`)}
    ${state.workspace.project.can_manage?btn(T('Phản hồi','Feedback'),'collaboration:inspect','sm','',`data-id="${r.id}" title="${T('Xem nhãn người & duyệt phản hồi','Inspect human labels & approve feedback')}"`):''}
    ${r.escalated&&r.can_adjudicate?btn(T('Phân xử','Adjudicate'),'collaboration:gold','sm','',`data-id="${r.id}"`):''}
  </div></td></tr>`).join('');
 return `${reviewStats(rows,selectedRun(),state.workspace.project.can_manage&&!locked())}${pagination}
  <div class="hitl-queue-toolbar"><label for="human-queue-filter">${T('Lọc hàng đợi','Filter queue')}</label>
  <select id="human-queue-filter">${filters.map(([v,n])=>`<option value="${v}" ${v===queueFilter?'selected':''}>${n}</option>`).join('')}</select></div>
  <div class="table-wrap"><table><thead><tr><th>${T('Bình luận','Comment')}</th><th>${T('Gợi ý máy','Model suggestion')}</th>
   <th>${T('Người duyệt','Reviewer')}</th><th>${T('Thao tác','Actions')}</th></tr></thead>
   <tbody>${body||`<tr><td colspan="4">${T('Không có mẫu trong bộ lọc này.','No records match this filter.')}</td></tr>`}</tbody></table></div>`;
}
function drawQueue(){
 const queue=document.querySelector('#hitl-queue-body'),priority=document.querySelector('#hitl-queue-priority');
 const filterFocused=document.activeElement?.id==='human-queue-filter';
 if(queue)queue.innerHTML=humanQueue();
 if(priority)priority.textContent=priorityCount();
 if(filterFocused)document.querySelector('#human-queue-filter')?.focus();
 const position=document.querySelector('.hitl-position');
 if(position&&current){
  const {index,total}=workspacePosition();position.textContent=`${T('Mẫu','Sample')} ${index} / ${total}`;
  const previous=document.querySelector('[data-action="collaboration:previous"]');
  if(previous)previous.disabled=index<=1||(['blind','preliminary'].includes(current.mine.status)&&!current.mine.exposed_at);
 }
}
function humanDecisions(c,approval=true){const hMap=humanStatus();return c.decisions.map(d=>`<article class="review-run"><b>${esc(d.user_name||T('Người gán','Annotator')+' #'+d.user_id)}</b><p>${esc(decisionName(d,hMap))} · ${esc((d.schema_snapshot?.labels||c.schema.labels).find(l=>l.key===d.label)?.name||d.label||T('Chưa có nhãn cuối','No final label'))}</p><p>${esc(d.note||'')}</p>${approval&&d.status==='confirmed'?d.approved?`<small>${T('Đã duyệt làm phản hồi','Approved for feedback')}</small>`:btn(T('Duyệt phản hồi này','Approve this feedback'),'collaboration:approve','sm','',`data-id="${d.id}"`):''}</article>`).join('')||`<p>${T('Chưa có quyết định của con người.','No human decisions yet.')}</p>`;}
export async function afterRender(){
 if(DEMO||preparing||showGroups)return;
 if(!data.blind&&!restorePairId&&!current&&finishedQueue()){dismissToast();return;}
 const id=data.blind?(data.blind_pairs.includes(restorePairId)?restorePairId:data.blind_pairs[0]):
  restorePairId||current?.id||orderedQueue().find(eligibleReview)?.id||rows.find(r=>r.state==='stale')?.id;
 restorePairId=null;
 if(id)await openPair(id,false);
}
export function persistDraft(){
 const f=form();if(!f||!current?.mine||!pairDraft)return;
 const contextOpen=Object.fromEntries([...document.querySelectorAll('#hitl-workspace-slot [data-comment-context]')].map(el=>[el.dataset.commentContext,el.open]));
 Object.assign(pairDraft,{selected_label:f.elements.label.value,note:f.elements.note.value,action:f.elements.action.value,tools_open:Boolean(f.querySelector('.hitl-tools')?.open),context_open:contextOpen,queue_filter:queueFilter,open:true});
 pairDraft.conflict_pending=Boolean(current.conflict);
 writeDraft(scopeDraftKind('pair',scopeId),pairDraft);writeDraft('pair-'+current.id,pairDraft);
}
export async function beforeLeave(route){persistDraft();viewState();rememberWorkspace(state.route==='collaboration'?'collaboration':'human-review');if(!['collaboration','human-review'].includes(route))await decisionClock('pause').catch(()=>{});}
async function openPair(id,preserve=true){
 showGroups=false;
 if(preserve)persistDraft();
 if(current&&String(current.id)!==String(id)&&['blind','preliminary'].includes(current.mine.status)&&!current.mine.exposed_at){toast(T('Lưu quyết định hoặc bỏ qua mẫu độc lập hiện tại trước khi chuyển.','Save your decision or skip the current blind sample before switching.'));return;}
 if(current&&String(current.id)!==String(id))await decisionClock('pause').catch(()=>{});
 const sequence=++requestSequence;
 let value=await api('studio/collaboration/pairs/'+id+(scopeId?'?source='+encodeURIComponent(scopeId):''));
 if(value.workspace_version!==1||!value.prediction_status||(scopeId&&String(value.source_id)!==scopeId)||!Number.isInteger(value.comment_id)||!Number.isInteger(value.annotation_revision)||!Array.isArray(value.tokens)){
  const message=T('Backend đang chạy phiên bản cũ hoặc thiếu dữ liệu HITL. Khởi động lại server rồi tải lại trang; bản nháp vẫn được giữ.','The backend is running an older version or missing HITL data. Restart the server and reload; your draft is kept.');
  const slot=document.querySelector('#hitl-workspace-slot');
  if(slot&&!current)slot.innerHTML=empty(T('Cần cập nhật backend','Backend update required'),message,btn(T('Thử lại sau khi khởi động server','Retry after restarting server'),'collaboration:reload'));
  throw new Error(message);
 }
 // Exposure records visibility only: it neither infers nor creates a human annotation.
 if(canExposePredictions(value))value=await exposePredictions(id);
 const catalog=await api('studio/labels'+projectQuery());
 if(sequence!==requestSequence)return;
 const showContext=current?.id===value.id&&!current.revealed&&value.revealed&&value.state==='disagreement';
 const pointer=readDraft(scopeDraftKind('pair',scopeId)),saved=pointer?.pair_id===value.id?pointer:readDraft('pair-'+value.id);
 const draft=defaultDraft(value);
 if(saved?.pair_id===value.id&&saved.text===value.text){
  Object.assign(draft,saved);
  await checkDraft(value,draft);
  if(!value.conflict)delete draft.origin_revision;
 }
 if(sequence!==requestSequence)return;
 current=value;pairDraft=draft;labelCatalog=catalog;state.workspace.labels=catalog.labels;
 pairDraft.revisiting=finishedQueue();
 if(showContext)delete pairDraft.context_open;
 if(current.requires_preliminary&&pairDraft.action==='confirm')pairDraft.action='preliminary';if(!current.requires_preliminary&&pairDraft.action==='preliminary')pairDraft.action='confirm';drawPair();persistDraft();
 if(current.conflict)form()?.querySelector('.hitl-conflict')?.scrollIntoView({block:'nearest'});
 const queue=document.querySelector('#hitl-queue-body');
 queue?.querySelector('tr[aria-current="true"]')?.removeAttribute('aria-current');
 queue?.querySelector(`[data-action="collaboration:open"][data-id="${current.id}"]`)?.closest('tr')?.setAttribute('aria-current','true');
 if(data.blind&&value.revealed){await refresh();return;}
 if(pairDraft.translation?.status==='running')startTranslation(true);
}
function drawPair(){
 const slot=document.querySelector('#hitl-workspace-slot');
 if(!slot||!current||!pairDraft)return;
 const back=finishedQueue()?btn(T('Về tổng kết','Back to summary'),'collaboration:summary','sm hitl-run-summary-back'):'';
 slot.innerHTML=back+workspace(current,pairDraft,labelCatalog.labels,state.workspace.preferences,workspacePosition());
}
function canExposePredictions(value){return !locked()&&!value.revealed&&!['stale','incompatible'].includes(value.state)&&(!value.requires_preliminary||value.assisted_view_supported)&&Object.values(value.prediction_status||{}).some(s=>s.state==='complete');}
async function exposePredictions(id){const value=await api(`studio/collaboration/pairs/${id}/expose`,{source_id:scopeId||null,assisted_view:true,include_workspace:true});return value.workspace_version===1?value:api('studio/collaboration/pairs/'+id+(scopeId?'?source='+encodeURIComponent(scopeId):''));}
function startTranslation(checkOnly=false){
 if(!current||!pairDraft||translationTasks.has(current.id))return;
 const view=current,source=scopeId,project=state.workspace.project.id;
 const payload={project,source_id:source||null,text_hash:view.text_hash};
 const path=`studio/comments/${view.comment_id}/translation`,query='?'+new URLSearchParams(Object.fromEntries(Object.entries(payload).filter(([,v])=>v!==null)));
 const update=value=>{
  const saved=readDraft('pair-'+view.id);if(saved)writeDraft('pair-'+view.id,{...saved,translation:value});
  if(current?.id===view.id&&scopeId===source&&state.workspace.project.id===project){pairDraft.translation=value;persistDraft();const slot=document.querySelector('#hitl-translation');if(slot)slot.outerHTML=translationView(value);}
 };
 update({status:'running'});
 const task=(async()=>{
  try{
   let value=checkOnly?await api(path+query):await api(path,payload);
   while(value.status==='running'){
    if(current?.id!==view.id||scopeId!==source)return;
    await new Promise(resolve=>setTimeout(resolve,1000));value=await api(path+query);
   }
   if(value.status!=='complete')throw new Error(value.error||T('Chưa có bản dịch. Bấm thử dịch lại.','Translation unavailable. Click to retry.'));
   if(value.comment_id!==view.comment_id)throw new Error(T('Bản dịch không khớp bình luận.','Translation does not match comment.'));
   update(value);
  }catch(error){update({status:'failed',error:error.message});}
  finally{translationTasks.delete(view.id);}
 })();translationTasks.set(view.id,task);
}
async function refreshPredictions(manual=false){
 if(!current||current.conflict||predictionRefreshing)return;
 predictionRefreshing=true;
 const id=current.id,scope=scopeId,sequence=requestSequence;
 try{
  let value=await api(`studio/collaboration/pairs/${id}${scope?'?source='+encodeURIComponent(scope):''}`);
  if(sequence!==requestSequence||current?.id!==id||scopeId!==scope||(!manual&&state.busy))return;
  if(canExposePredictions(value))value=await exposePredictions(id);
  if(sequence!==requestSequence||current?.id!==id||current.conflict||scopeId!==scope||(!manual&&state.busy)||!['human-review','collaboration'].includes(state.route))return;
  if(value.mine.revision!==pairDraft.revision||value.annotation_revision!==pairDraft.annotation_revision){
   await checkDraft(value,pairDraft);
   if(sequence!==requestSequence||current?.id!==id||scopeId!==scope||(!manual&&state.busy))return;
  }
  persistDraft();const phaseChanged=current.requires_preliminary!==value.requires_preliminary||
   waitingForLLM(current)!==waitingForLLM(value)||(value.state==='api_only'&&current.state!==value.state);
  const showContext=value.revealed&&value.state==='disagreement'&&!(current.revealed&&current.state==='disagreement');
  current=value;
  const row=rows.find(r=>r.id===id),queueChanged=row&&(row.state!==value.state||
   Object.entries(value.prediction_status).some(([k,s])=>row.branch_states?.[k]!==s.state));
  if(queueChanged){
   row.state=value.state;
   row.branch_states=Object.fromEntries(Object.entries(value.prediction_status).map(([k,s])=>[k,s.state]));
   row.has_suggestion=Object.values(row.branch_states).includes('complete');
   drawQueue();
  }
  if(showContext)delete pairDraft.context_open;
  if(phaseChanged){if(value.requires_preliminary)pairDraft.action='preliminary';else if(pairDraft.action==='preliminary')pairDraft.action='confirm';}
  if(phaseChanged||current.conflict){drawPair();persistDraft();}
  else{
   const slot=document.querySelector('.hitl-suggestions');if(slot)slot.outerHTML=suggestion(current,labelCatalog.labels,locked(),state.workspace.project.can_manage);
   if(showContext){
    const key=current.context?.trim()?'parent':'video',context=document.querySelector(`#hitl-workspace-slot [data-comment-context="${key}"]`);
    if(context)context.open=true;
    persistDraft();
   }
  }
  if(manual)toast(T('Đã cập nhật trạng thái và gợi ý.','Status and suggestions updated.'));
 }finally{predictionRefreshing=false;}
}
setInterval(()=>{if(!DEMO&&['human-review','collaboration'].includes(state.route)&&!state.busy&&!document.hidden&&!document.querySelector('[role=dialog]')&&Object.values(current?.prediction_status||{}).some(s=>['queued','running'].includes(s.state)))refreshPredictions().catch(()=>{});},1000);
async function decisionClock(action){const c=current;if(!c||!['blind','draft','preliminary'].includes(c.mine?.status))return;const response=await api(`studio/collaboration/pairs/${c.id}/clock`,{action,source_id:scopeId||null});c.clock=response.clock;}
setInterval(()=>{if(!DEMO&&['collaboration','human-review'].includes(state.route)&&current?.clock?.state==='active'&&!state.busy&&!document.hidden&&form())decisionClock('heartbeat').catch(()=>{});},10000);
document.addEventListener('visibilitychange',()=>{if(['collaboration','human-review'].includes(state.route)&&form()){persistDraft();decisionClock(document.hidden?'pause':'resume').catch(()=>{});}});
async function adjacent(direction=1,eligible=false){
 const candidates=rows.length?orderedQueue().filter(r=>!readyOnly||r.has_suggestion):(data.blind_pairs||[]).map(id=>({id}));
 const index=candidates.findIndex(r=>r.id===current?.id);
 const ordered=direction>0?[...candidates.slice(index+1),...candidates.slice(0,Math.max(index,0))]:candidates.slice(0,Math.max(index,0)).reverse();
 const next=eligible?ordered.find(preferred)||ordered.find(priorityDisagreement)||ordered.find(eligibleReview):ordered[0];
 if(next){await openPair(next.id);return true;}
 if(!eligible)toast(T('Không còn mẫu phù hợp. Bạn có thể chọn lại trong hàng đợi.','No eligible samples remaining. You can pick one from the queue.'));
 return false;
}
const onReviewPage=()=>['human-review','collaboration'].includes(state.route)&&document.querySelector('#run-progress');
async function checkRun(force=false){
 const view=preparing;
 if(!view||checking||!onReviewPage())return;
 checking=true;
 try{
  const snapshot=JSON.stringify(view.progress),offline=view.offline;
  await updateProgress(view);
  if(view!==preparing||!onReviewPage()||state.loading)return;
  if(!view.offline&&!view.progress.active){
   await refresh();return;
  }
  if(force||snapshot!==JSON.stringify(view.progress)||offline!==view.offline){
   const focus=document.activeElement?.dataset.action,slot=onReviewPage();
   slot.innerHTML=progressCard(view,state.workspace.project.can_manage&&!locked());
   if(focus)slot.querySelector(`[data-action="${focus}"]`)?.focus({preventScroll:true});
  }
 }finally{checking=false;nextCheck=Date.now()+(view.offline?5000:1200);}
}
setInterval(()=>{
 if(!preparing||document.hidden||!onReviewPage()||state.busy||state.loading||document.querySelector('[role=dialog]'))return;
 tickDelay(preparing);
 if(Date.now()>=nextCheck&&!preparing.blocked&&(preparing.offline||preparing.progress.active))checkRun().catch(e=>toast(e.message,true));
},500);
async function retryDialog(branch){
 if(!state.workspace.project.can_manage||locked()||data.blind)return;
 const run=selectedRun(),source=scopeId;
 if(!run)return;
 const progress=preparing?.progress||await runProgress(run.id,source);
 if(run!==selectedRun()||scopeId!==source)return;
 const apiBranch=branch==='api';
 const count=progress.retry[branch];
 if(progress.active||!count){toast(T('Tiến độ đã thay đổi. Hãy tải lại lượt.','Progress changed. Refresh this run.'));return;}
 if(!preparing&&apiBranch&&progress.retry_in>0){
  toast(T(`LLM đang giới hạn yêu cầu. Thử lại sau ${progress.retry_in} giây.`,`LLM rate limit. Retry in ${progress.retry_in} seconds.`));return;
 }
 modal(T('Thử lại phần còn thiếu','Retry missing suggestions'),`<form data-submit="collaboration:retryMissing" data-branch="${branch}" data-run="${run.id}" data-source="${esc(source)}" data-count="${count}" data-request-key="${crypto.randomUUID()}">
  <p>${T('Lượt','Run')} #${run.id} · ${apiBranch?'LLM API':'Local'} · ${count} ${T('bình luận. Gợi ý đã có và nhãn người được giữ nguyên.','comments. Existing suggestions and human labels are preserved.')}</p>
  ${run.total_count>run.count?`<p>${T('Hệ thống sẽ tạo lượt tiếp tục riêng cho nguồn đã chọn.','A continuation run will be created for the selected source.')}</p>`:''}
  ${apiBranch?`<p>${T('Gọi lại API có thể phát sinh phí.','API requests may incur charges.')}</p>`:''}
  ${formEnd(T('Xác nhận thử lại','Confirm retry'))}</form>`);
}
export async function action(name,el,event){
 if(name==='bulkAccept'){
  if(locked()||data.blind)return;
  persistDraft();
  await previewBulk(runId,scopeId,el);
  return;
 }
 if(name==='useSaved'||name==='keepDraft'){resolveDraft(name==='useSaved');return;}
 if(name==='groups'){
  modal(T('Thống kê lượt','Review statistics')+' #'+runId,groupResults());
  return;
 }
 if(name==='chooseGroup'){
  const group=el.dataset.group;
  const target=rows.find(r=>eligibleReview(r)&&groupFor(r)===group);
  if(!target)return;
  preferredGroup=group;queueFilter='all';
  writeDraft(priorityKey(),{group,version:modeVersion(selectedRun())});
  closeModal();viewState();
  await openPair(target.id);
  drawQueue();
  document.querySelector('#hitl-progress').innerHTML=progressMarkup();
  document.querySelector('#hitl-workspace-slot').scrollIntoView({block:'start'});
  return;
 }
 if(name==='watched'){
  const item=watchedRuns().find(r=>String(r.id)===el.dataset.id&&r.source===el.dataset.source);
  if(!item)return;
  if(data.blind&&['human-review','collaboration'].includes(state.route)){toast(T('Hoàn tất lượt độc lập trước khi đổi lượt.','Finish your blind review first.'));return;}
  if(['human-review','collaboration'].includes(state.route)){
   persistDraft();await decisionClock('pause').catch(()=>{});
  }
  selectAnnotationSource(item.source);
  sessionStorage.setItem('annotaflow.humanRun',JSON.stringify({project:state.workspace.project.id,id:item.id}));
  if(state.route==='human-review')await refresh();else navigate('human-review');
  return;
 }
 if(name==='background'){
  watchRun(runId,scopeId,preparing.progress);viewState();navigate('overview');return;
 }
 if(name==='stopRun'){
  const jobs=[preparing.run.local_job,preparing.run.api_job].filter(activeJob).filter((job,i,list)=>list.findIndex(j=>j.id===job.id)===i);
  if(preparing.run.total_count>preparing.run.count)throw new Error(T('Chọn toàn dự án để dừng lượt có nhiều nguồn.','Select the entire project to stop a multi-source run.'));
  for(const job of jobs){
   try{await api(`studio/jobs/${job.id}/action`,{action:'cancel'});}
   catch(error){if(error.status!==400)throw error;}
  }
  await refresh();return;
 }
 if(name==='reconnect'){await checkRun(true);return;}
 if(name==='retryMissing'){await retryDialog(el.dataset.branch);return;}
 if(name==='reviewReady'||name==='reviewManual'||name==='previewDraft'){
  const choice=name==='reviewReady'?'ready':name==='previewDraft'?'preview':'manual';
  writeDraft(modeKey(),{choice,version:modeVersion(preparing.run)});
  await refresh();return;
 }
 if(name==='summary'){persistDraft();await decisionClock('pause').catch(()=>{});showSummary();return;}
 if(name==='measure'){
  writeDraft('measure-run',{id:runId,source:scopeId});
  navigate('context-study');return;
 }
 if(name==='reviewSkipped'||name==='recheck'){
  const row=rows.find(r=>name==='reviewSkipped'?skipped(r):r.review_state==='awaiting_review'&&!skipped(r));
  if(row)await action('open',{dataset:{id:row.id}});
  return;
 }
 if(name==='page'){queuePage=Math.max(0,Number(el.dataset.page));drawQueue();return;}
 if(name==='queueList')name='queue';
 if(['queue','saved','pending'].includes(name)){
  if(name!=='queue'){queuePage=0;queueFilter=name==='saved'?'mine':'awaiting_adjudication';viewState();drawQueue();}
  const queue=document.querySelector('.hitl-queue');
  queue.open=true;queue.querySelector('summary').focus();queue.scrollIntoView({block:'start'});return;
 }
 const project=state.workspace.project.id;
 if(name==='translate'){persistDraft();startTranslation();return;}
 if(name==='refreshSuggestions'){await refreshPredictions(true);return;}
 if(name==='resumePredictions'){
  persistDraft();const status=current.prediction_status||{};
  modal(T('Tiếp tục tạo gợi ý','Resume suggestions'),`<form data-submit="collaboration:resumePredictions" data-request-key="${crypto.randomUUID()}"><p>${T('Chỉ xử lý các mẫu còn thiếu gợi ý trong video','Process only missing suggestions in video')} <b>${esc(current.source)}</b>. ${T('Kết quả đã có và nhãn người được giữ nguyên.','Existing predictions and human labels stay intact.')}</p><input type="hidden" name="source_id" value="${current.source_id}"><label class="check-row"><input type="checkbox" name="branch" value="local" ${status.local?.can_resume?'checked':'disabled'}> Local · ${T('model đã chọn của lượt cũ','model selected in prior run')}</label><label class="check-row"><input type="checkbox" name="branch" value="api" ${status.api?.can_resume?'':'disabled'}> LLM API · ${T('gọi nhà cung cấp và có thể phát sinh phí','calls provider and may incur cost')}</label><p class="form-hint">${T('API chỉ chạy khi bạn đánh dấu nhánh này. Lượt tiếp tục chỉ gồm video đang chọn.','API only runs if checked. Continuation includes only the active video.')}</p><div class="form-error-slot"></div><div class="flex gap8"><button type="button" class="btn" data-action="ui:close">${T('Hủy','Cancel')}</button><button type="submit" class="btn primary">${T('Tiếp tục tạo gợi ý','Resume suggestions')}</button></div></form>`);return;
 }
 if(name==='manageLabels'){persistDraft();rememberWorkspace(state.route);await decisionClock('pause').catch(()=>{});closeModal();navigate('label-management');return;}
 if(name==='guide'){modal(T('Hướng dẫn gán nhãn','Annotation guidelines'),`<p>${esc(state.workspace.preferences.guidelines||current?.human_schema?.guidelines||T('Chọn nhãn theo quy tắc của dự án.','Select labels following project rules.'))}</p>${labelCatalog.labels.filter(l=>l.enabled).map(l=>`<p><b>${esc(l.name)}</b>: ${esc(l.description)}. ${esc(l.exclusions||'')}</p>`).join('')}<p>${T('Bấm nhãn hoặc Dùng gợi ý sẽ lưu ngay và chuyển mẫu sau khi lưu thành công. Thêm ghi chú/cụm từ trước khi chọn nhãn. Khi bất đồng, xem nhãn Local và API rồi chọn nhãn cuối; hệ thống ghi nhận lượt có hỗ trợ máy. Nhãn mới không tự được model hỗ trợ. Phím 1–9: chọn và lưu nhãn; Enter: lưu; Shift + Enter: lưu và tiếp tục.','Clicking a label or Accept suggestion saves and advances immediately after saving. Add notes/spans before picking a label. When models disagree, review Local and API then pick the final label. Keys 1–9: pick and save; Enter: save; Shift + Enter: save and advance.')}</p>`);return;}
 if(name==='next'||name==='previous'){await adjacent(name==='next'?1:-1);return;}
 if(name==='reopenLast'){dismissToast();if(lastSavedPairId)await openPair(lastSavedPairId);return;}
 if(name==='open'||name==='jump'){await openPair(el.dataset.id);document.querySelector('#hitl-workspace-slot')?.scrollIntoView({block:'start'});return;}
 if(name==='needsContext'){
  if(!current?.revealed||locked())return;
  persistDraft();pairDraft.action='needs_context';pairDraft.tools_open=true;drawPair();persistDraft();
  document.querySelector('#hitl-decision-action')?.focus();return;
 }
 if(name==='skip'){if(!current||locked())return;persistDraft();form().elements.action.value='skip';persistDraft();await submit('decision',form(),{submitter:{dataset:{intent:'next'}}});return;}
 if(['sentence','token','addSpan','removeSpan','clearPick','useLocal','useApi','useConsensus'].includes(name)){
  if(!current||locked())return;persistDraft();
  if(name==='sentence'){if(waitingForLLM(current)||!labelCatalog.labels.some(l=>l.enabled&&l.key===el.dataset.label))return;pairDraft.selected_label=el.dataset.label;}
  if(name.startsWith('use')){const p=name==='useApi'?current.api:current.local;if(!current.revealed||!p||!labelCatalog.labels.some(l=>l.enabled&&l.key===p.label))return;if(name==='useConsensus'&&(current.state!=='agreement'||p.label!==current.api?.label))return;pairDraft.selected_label=p.label;pairDraft.action='confirm';}
  if(name==='token'){const i=Number(el.dataset.index),picked=new Set(pairDraft.picked);if(event?.shiftKey&&pairDraft.last_pick!==null){for(let j=Math.min(i,pairDraft.last_pick);j<=Math.max(i,pairDraft.last_pick);j++)picked.add(j);}else if(picked.has(i))picked.delete(i);else picked.add(i);pairDraft.picked=[...picked];pairDraft.last_pick=i;}
  if(name==='clearPick')pairDraft.picked=[];
  if(name==='removeSpan')pairDraft.spans.splice(Number(el.dataset.index),1);
  if(name==='addSpan'){const key=document.querySelector('#hitl-span-label').value,groups=[];for(const i of [...pairDraft.picked].sort((a,b)=>a-b)){if(!groups.length||groups.at(-1).at(-1)!==i-1)groups.push([i]);else groups.at(-1).push(i);}for(const group of groups){const start=current.tokens[group[0]].start,end=current.tokens[group.at(-1)].end;pairDraft.spans=pairDraft.spans.filter(s=>s.end<=start||s.start>=end);pairDraft.spans.push({start,end,label:key});}pairDraft.spans.sort((a,b)=>a.start-b.start);pairDraft.picked=[];}
  const savesLabel=name==='sentence'||name.startsWith('use');
  if(savesLabel)pairDraft.action=current.requires_preliminary?'preliminary':'confirm';
  drawPair();persistDraft();
  if(savesLabel){
   try{await submit('decision',form(),{submitter:{dataset:{intent:'next'}}});}
   catch(error){const slot=form()?.querySelector('.form-error-slot');if(slot)slot.innerHTML=`<p class="form-error" role="alert">${esc(error.message)}. ${T('Chưa chuyển bình luận; bản nháp được giữ để thử lại.','Comment not changed; draft kept so you can retry.')}</p>`;throw error;}
  }
  return;
 }
 if(name==='inspect'){persistDraft();inspection=await api(`studio/collaboration/pairs/${el.dataset.id}?supervision=1${sourceQuery()}`);modal(T('Nhãn con người & duyệt phản hồi','Human labels & feedback approval'),`<p>${esc(inspection.text)}</p>${humanDecisions(inspection)}${inspection.gold?`<p>${T('Gold hiện hành:','Current gold:')} ${esc(inspection.gold.label)}. ${esc(inspection.gold.note)}</p>`:''}<p>${T('Chỉ phản hồi đã duyệt, đúng phiên bản và không thuộc tập giữ riêng mới được dùng hỗ trợ/train.','Only approved feedback matching the schema and outside holdout sets is used for assistance or training.')}</p>`);return;}
 if(name==='pause'||name==='resume'){await decisionClock(name);toast(name==='pause'?T('Đã tạm dừng','Paused'):T('Đã tiếp tục','Resumed'));return;}
 if(name==='reload'){persistDraft();await refresh();return;}
 if(name==='report'){modal(T('Xuất báo cáo ghép cặp','Export paired experiment report'),`<form data-submit="collaboration:report">${field('runs',T('ID lượt cùng schema, cách nhau bằng dấu phẩy','Run IDs sharing this schema, comma-separated'),runId,'text','required')}<p>${T('So sánh trên cùng ID/hash; thiếu tham chiếu để metrics trống.','Compares matching IDs/hashes; missing references leave metrics empty.')}</p>${formEnd(T('Tải JSON','Download JSON'))}</form>`);return;}
 if(name==='expose'){persistDraft();await api(`studio/collaboration/pairs/${current.id}/expose`,{source_id:scopeId||null});await openPair(current.id,false);if(data.blind)await refresh();return;}
 if(name==='approve'){await api(`studio/collaboration/decisions/${el.dataset.id}/approve`,{});if(inspection)await action('inspect',{dataset:{id:inspection.id}});toast(T('Đã duyệt phản hồi.','Feedback approved.'));return;}
 if(name==='start'){runWizard({origin:'collaboration',models:data.models.filter(m=>m.compatibility.state==='compatible'),connections:data.connections});return;}
 if(name==='gold'){persistDraft();inspection=await api(`studio/collaboration/pairs/${el.dataset.id}?adjudication=1${sourceQuery()}`);modal(T('Người thứ ba phân xử','Third-party adjudication'),`<p>${esc(inspection.text)}</p>${humanDecisions(inspection,false)}<form data-submit="collaboration:gold">${select('label',T('Nhãn cuối','Final label'),choices(inspection.schema.labels),'')}${textarea('note',T('Lý do bắt buộc','Required rationale'))}${formEnd(T('Lưu gold','Save gold'))}</form>`);return;}
 if(name==='dataset'){persistDraft();await api('studio/collaboration/dataset',{project,seed:42});await refresh();return;}
 if(name==='train'){const r=await api('studio/collaboration/train',{project,dataset_id:Number(el.dataset.id)});toast(T('Đã tạo job #'+r.job_id+'. Theo dõi ở Dữ liệu.','Job #'+r.job_id+' queued. Track it under Data.'));return;}
 if(name==='activate')modal(T('Kích hoạt hoặc rollback','Activate or rollback'),`<form data-submit="collaboration:activate" data-id="${el.dataset.id}">${textarea('note',T('Lý do sau khi xem validation','Rationale after validation review'))}${formEnd(T('Kích hoạt','Activate'))}</form>`);
}
export async function submit(name,f,event){
 const project=state.workspace.project.id,v=Object.fromEntries(new FormData(f));
 if(name==='bulkAccept'){
  const {accepted,skipped}=await saveBulk(f,runId,scopeId);
  const saved=new Set(accepted);
  for(const id of accepted)clearDraft('pair-'+id);
  if(saved.has(readDraft(scopeDraftKind('pair',scopeId))?.pair_id))clearDraft(scopeDraftKind('pair',scopeId));
  if(saved.has(current?.id)){++requestSequence;current=null;pairDraft=null;restorePairId=null;}
  queueFilter='all';viewState();closeModal();
  await refresh();
  const result=T(`Đã xác nhận ${saved.size} bình luận trong lượt này.`,`Confirmed ${saved.size} comments in this run.`);
  toast(result+(skipped?T(` Giữ nguyên ${skipped} câu đã thay đổi.`,` Kept ${skipped} changed comments unchanged.`):''));
  return;
 }
 if(name==='retryMissing'){
  const {branch,requestKey,run,source,count}=f.dataset;
  if(run!==String(runId)||source!==scopeId||!selectedRun())throw new Error(T('Hãy chọn lại lượt cần thử.','Reselect the run to retry.'));
  persistDraft();
  let id=runId;
  if(selectedRun().total_count>selectedRun().count){
   const result=await api(`studio/collaboration/runs/${runId}/resume`,{source_id:scopeId,branches:[branch],request_key:requestKey,expected_count:Number(count)});
   id=result.id;
   clearDraft(scopeDraftKind('pair',scopeId));
  }else await api(`studio/collaboration/runs/${runId}/retry`,{source_id:scopeId||null,branch,expected_count:Number(count)});
  runId=id;current=null;pairDraft=null;queueFilter='all';clearDraft(modeKey());viewState();
  closeModal();await refresh();return;
 }
 if(name==='resumePredictions'){
  persistDraft();const editing=structuredClone(pairDraft),branches=[...f.querySelectorAll('input[name=branch]:checked')].map(input=>input.value);
  if(!branches.length)throw new Error(T('Chọn ít nhất một nhánh để tiếp tục.','Choose at least one branch to continue.'));
  const result=await api(`studio/collaboration/runs/${runId}/resume`,{source_id:v.source_id,branches,request_key:f.dataset.requestKey,comment_id:current.comment_id});
  if(result.pair_id)writeDraft(scopeDraftKind('pair',v.source_id),continuedDraft(editing,result,v.source_id));
  selectAnnotationSource(v.source_id);scopeId=String(v.source_id);runId=result.id;current=null;pairDraft=null;viewState();closeModal();await refresh();toast(T('Đã tạo lượt tiếp tục cho video này. Gợi ý sẽ tự cập nhật.','Continuation run created for this video. Suggestions will update automatically.'));return;
 }
 if(name==='report'){await exportFile(`studio/collaboration/report?project=${project}&runs=${encodeURIComponent(v.runs)}&bootstrap=1${sourceQuery()}`,'paired-experiment.json');closeModal();return;}
 if(name==='decision'){
  if(current?.conflict)return;
  persistDraft();if(['confirm','preliminary'].includes(v.action)&&!labelCatalog.labels.some(l=>l.enabled&&l.key===v.label))throw new Error(T('Chọn nhãn đang dùng; bản nháp được giữ.','Select an active label; draft kept.'));
  const id=current.id,editing=structuredClone(pairDraft),fields=f.querySelector('fieldset');
  const pill=document.querySelector('.hitl-annotation .count-pill'),prevPill=pill?.textContent||'';
  if(pill){pill.textContent=T('Đang lưu…','Saving…');pill.classList.add('hitl-saving');}
  fields.disabled=true;
  try{await api(`studio/collaboration/pairs/${id}/decision`,{...v,spans:editing.spans,revision:editing.revision,annotation_revision:editing.annotation_revision,source_id:scopeId||null});}
  catch(error){
   if(pill){pill.textContent=prevPill;pill.classList.remove('hitl-saving');}
   if([400,409].includes(error.status)&&current?.id===id){
    const sequence=requestSequence;
    const latest=await api('studio/collaboration/pairs/'+id+(scopeId?'?source='+encodeURIComponent(scopeId):''));
    await checkDraft(latest,editing);
    if(sequence===requestSequence&&current?.id===id&&latest.conflict){
     current=latest;drawPair();persistDraft();
     form()?.querySelector('.hitl-conflict')?.focus();
     return;
    }
   }
   throw error;
  }
  finally{fields.disabled=false;}
  clearDraft(scopeDraftKind('pair',scopeId));clearDraft('pair-'+id);pairDraft=null;
  await openPair(id,false);
  // Preliminary labels are server-side, while unfinished phrase selections remain a browser draft.
  if(v.action==='preliminary'){Object.assign(pairDraft,{spans:editing.spans,picked:editing.picked,last_pick:editing.last_pick});drawPair();persistDraft();}
  if(!current)return;
  const unexposedBlind=['blind','preliminary'].includes(current.mine.status)&&!current.mine.exposed_at;
  if(!unexposedBlind){if(data.blind)await refresh();else rows=await fetchRows();}
  const progress=document.querySelector('#hitl-progress');if(progress)progress.innerHTML=progressMarkup();
  const advancing=event?.submitter?.dataset.intent==='next'&&v.action!=='preliminary';
  if(!unexposedBlind&&finishedQueue()){
   if(advancing||v.action==='confirm'){showSummary();return;}
   drawPair();
  }
  if(advancing&&readyOnly&&!rows.some(eligibleReview)){
   clearDraft(modeKey());clearDraft(scopeDraftKind('pair',scopeId));current=null;pairDraft=null;
   await refresh();return;
  }
  drawQueue();
  if(advancing){
   lastSavedPairId=id;
   const moved=await adjacent(1,true);
   if(moved)toast(T('Đã lưu quyết định.','Decision saved.'),false,{actionLabel:T('Quay lại sửa','Reopen'),action:'collaboration:reopenLast'});
   else toast(T('Đã lưu quyết định. Không còn mẫu phù hợp trong hàng đợi.','Decision saved. No more eligible items in the queue.'));
   return;
  }
  toast(v.action==='preliminary'?T('Đã lưu nhãn độc lập. Bạn có thể mở hai gợi ý.','Independent choice saved. You can now reveal suggestions.'):T('Đã lưu quyết định.','Decision saved.'));return;
 }
 if(name==='gold')await api(`studio/collaboration/pairs/${inspection.id}/adjudicate`,{...v,source_id:scopeId||null,revision:inspection.mine?.revision||0,annotation_revision:inspection.annotation_revision,gold_revision:inspection.gold_revision||0});
 if(name==='start'&&v.inference_mode==='manual'){selectAnnotationSource(v.source_id);closeModal();navigate('manual-annotation');return;}
 if(name==='start'){persistDraft();const r=await startAssistedRun(f,{...runOptions(f),project,connection_id:v.connection_id||null});selectAnnotationSource(v.source_id);
  sessionStorage.setItem('annotaflow.humanRun',JSON.stringify({project,id:r.id}));
  current=null;pairDraft=null;}
 if(name==='activate')await api('studio/collaboration/activate',{...v,project,model_id:Number(f.dataset.id)});
 closeModal();await refresh();
}
export async function change(e){
 updateOptions(e.target.form);
 if(e.target.id==='annotation-source-scope'){if(state.busy){e.target.value=annotationSourceId();return;}state.busy=true;try{persistDraft();await decisionClock('pause').catch(()=>{});selectAnnotationSource(e.target.value);current=null;pairDraft=null;await refresh();}finally{state.busy=false;}return;}
 if(e.target.id==='human-queue-filter'){persistDraft();queuePage=0;queueFilter=e.target.value;viewState();if(pairDraft){pairDraft.queue_filter=queueFilter;writeDraft(scopeDraftKind('pair',scopeId),pairDraft);}drawQueue();}
 if(e.target.id==='paired-run'){persistDraft();if(current&&['blind','preliminary'].includes(current.mine.status)&&!current.mine.exposed_at){e.target.value=runId;toast(T('Hoàn tất hoặc bỏ qua mẫu độc lập trước khi đổi lượt.','Finish or skip the blind sample before switching runs.'));return;}await decisionClock('pause').catch(()=>{});clearDraft(scopeDraftKind('pair',scopeId));runId=e.target.value;current=null;pairDraft=null;viewState();await refresh();}
}
export function keyboard(e){
 if(!current||current.conflict||!form())return;
 if(/^[1-9]$/.test(e.key)){const l=labelCatalog.labels.filter(l=>l.enabled)[Number(e.key)-1];if(l)[...document.querySelectorAll('[data-action="collaboration:sentence"]')].find(b=>b.dataset.label===l.key)?.click();return;}
 if(e.key==='Enter'){e.preventDefault();form().querySelector(`[type="submit"][data-intent="${e.shiftKey?'next':'stay'}"]:not(:disabled)`)?.click();return;}
 if(e.key==='ArrowRight'){e.preventDefault();document.querySelector('[data-action="collaboration:next"]:not(:disabled)')?.click();return;}
 if(e.key==='ArrowLeft'){e.preventDefault();document.querySelector('[data-action="collaboration:previous"]:not(:disabled)')?.click();return;}
 if((e.key===' '&&!e.target.closest('button,a,summary,[role=button]'))||e.key.toLowerCase()==='a'){const btn=document.querySelector('[data-action="collaboration:useConsensus"]:not(:disabled),.llm-first [data-action="collaboration:useApi"]:not(:disabled),.llm-first [data-action="collaboration:useLocal"]:not(:disabled)');if(btn){e.preventDefault();btn.click();}}
}
