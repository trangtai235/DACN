import {state,DEMO,T} from './state.js?v=5b7b5bd78bec';
import {api} from './api.js?v=5b7b5bd78bec';
import {readDraft,writeDraft} from './workspace-drafts.js?v=5b7b5bd78bec';
import {btn,toast} from './ui.js?v=5b7b5bd78bec';

export async function startAssistedRun(form,options){
 const button=form.querySelector('[type=submit]'),original=button.innerHTML;
 button.innerHTML=`<span class="run-spinner" aria-hidden="true"></span>${T('Đang tạo lượt…','Preparing run…')}`;
 form.setAttribute('aria-busy','true');
 try{return await api('studio/collaboration/start',{...options,request_key:crypto.randomUUID()});}
 finally{button.innerHTML=original;form.removeAttribute('aria-busy');}
}

export async function runProgress(id,source){
 const query=source?'?source='+encodeURIComponent(source):'';
 const result=await api(`studio/collaboration/runs/${id}/progress${query}`,null,{timeoutMs:12000});
 if(String(result.id)!==String(id)||String(result.scope_source_id||'')!==source)throw new Error(T('Lượt hoặc nguồn dữ liệu đã thay đổi.','Run or source changed.'));
 return result;
}

// Store only run references and counts in this tab, scoped to the signed-in user and project.
export const watchedRuns=()=>readDraft('background-runs')||[];
export function unwatch(id,source){
 const runs=watchedRuns(),next=runs.filter(r=>String(r.id)!==String(id)||r.source!==source);
 if(next.length!==runs.length)writeDraft('background-runs',next);
}
export function watchRun(id,source,progress){
 unwatch(id,source);
 writeDraft('background-runs',[...watchedRuns(),{id,source,done:progress.complete,total:progress.total}]);
}
export function watchMarkup(){
 if(DEMO||!state.workspace?.project)return '';
 return watchedRuns().map(r=>{
  const status=r.finished?(r.failed?T('Cần kiểm tra','Needs attention'):T('Sẵn sàng duyệt','Ready for review')):
   r.offline?T('Đang kết nối lại','Reconnecting'):T('Đang xử lý','Processing');
  const count=`${Number(r.done)}/${Number(r.total)}`+(r.partial?T(' đủ hai gợi ý',' with both suggestions'):'');
  return btn(`${T('Lượt','Run')} #${Number(r.id)} · ${status} · ${count}`,'collaboration:watched','sm',r.finished?'arrow':'clock',`data-id="${Number(r.id)}" data-source="${Number(r.source)||''}"`);
 }).join('');
}
let polling=false;
async function pollBackground(){
 if(DEMO||polling||state.busy||state.loading||document.hidden||!state.workspace?.project||!document.querySelector('#run-watch'))return;
 const workspace=state.workspace;
 polling=true;
 try{
  for(const item of watchedRuns().filter(r=>!r.finished)){
   const {id,source}=item;
   let result;
   try{result=await runProgress(id,source);}
   catch(error){if(error.status===404){if(workspace===state.workspace)unwatch(id,source);continue;}}
   if(workspace!==state.workspace)return;
   const runs=watchedRuns(),entry=runs.find(r=>r.id===id&&r.source===source);
   if(!entry)continue;
   entry.offline=!result;
   if(result){
    Object.assign(entry,{done:result.complete,total:result.total,finished:!result.active,failed:!result.can_auto_open,
     partial:result.can_auto_open&&result.complete<result.total});
    if(entry.finished){
     const label=result.requires_both?T('bình luận đủ hai gợi ý','comments with both suggestions'):T('bình luận có gợi ý','comments with suggestions');
     const status=entry.failed?T(' · Cần kiểm tra',' · Needs attention'):entry.partial?T(' · Có thể duyệt ngay',' · Ready for review'):'';
     toast(`${T('Lượt','Run')} #${id} · ${entry.done}/${entry.total} ${label}${status}`,entry.failed,{duration:8000});
    }
   }
   writeDraft('background-runs',runs);
  }
  const slot=document.querySelector('#run-watch');
  if(slot&&workspace===state.workspace&&slot.innerHTML!==watchMarkup()&&!slot.contains(document.activeElement))slot.innerHTML=watchMarkup();
 }finally{polling=false;}
}
if(!DEMO)setInterval(pollBackground,4000);
