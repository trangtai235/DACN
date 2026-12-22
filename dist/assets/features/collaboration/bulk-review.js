import {T,esc,btn,modal,select,formEnd} from '../../core/ui.js?v=56abe01d4a2a';
import {readDraft} from '../../core/workspace-drafts.js?v=56abe01d4a2a';
import {scopeDraftKind,annotationSource} from '../../core/annotation-scope.js?v=56abe01d4a2a';
import {api} from '../../core/api.js?v=56abe01d4a2a';

export const bulkButton=(enabled=true)=>btn(T('Đồng ý tất cả gợi ý AI','Accept all AI suggestions'),
 'collaboration:bulkAccept',enabled?'primary sm':'sm','check',enabled?'':'disabled');

function hasEdits(row,manual){
 const draft=readDraft('pair-'+row.id);
 if(draft&&(draft.selected_label||draft.note||draft.spans?.length||draft.picked?.length||
    draft.conflict_pending||!['confirm','preliminary'].includes(draft.action)))return true;
 return manual.some(d=>d?.comment_id===row.comment_id&&(d.selected||d.note||d.spans?.length||d.picked?.length||d.goldDraft));
}

export async function previewBulk(runId,scopeId,button){
 const original=button.innerHTML;
 button.textContent=T('Đang kiểm tra gợi ý…','Checking suggestions…');
 let preview;
 try{
  preview=await api(`studio/collaboration/runs/${runId}?bulk_preview=1`+(scopeId?'&source='+encodeURIComponent(scopeId):''));
 }finally{button.innerHTML=original;}
 if(!button.isConnected)return;
 const rows=preview.bulk_preview;
 if(!Array.isArray(rows)||String(preview.scope_source_id||'')!==scopeId){
  throw new Error(T('Khởi động lại AnnotaFlow để cập nhật chức năng duyệt hàng loạt.','Restart AnnotaFlow to update bulk review.'));
 }
 const manual=[...new Set(['',...rows.map(r=>r.source_id)])].map(id=>readDraft(scopeDraftKind('manual',id)));
 const candidates=rows.filter(r=>r.bulk_kind&&!hasEdits(r,manual)).map(r=>({id:r.id,kind:r.bulk_kind,previous:r.previous}));
 const count=kind=>candidates.filter(c=>c.kind===kind).length;
 const conflicts=count('disagreement');
 const parts=[
  [count('agreement'),T('Hai mô hình đồng thuận','Models agree')],
  [count('local'),T('Chỉ có Local','Local only')],
  [count('api'),T('Chỉ có LLM','LLM only')],
  [conflicts,T('Hai mô hình bất đồng','Models disagree')],
  [rows.length-candidates.length,T('Giữ nguyên nhãn, bản nháp hoặc câu chưa đủ điều kiện','Protected or ineligible comments')]
 ];
 const source=annotationSource()?.name||T('Tất cả nguồn','All sources');
 modal(T('Đồng ý tất cả gợi ý AI','Accept all AI suggestions'),`<form data-submit="collaboration:bulkAccept">
  <p class="hitl-bulk-scope"><b>${T('Lượt','Run')} #${esc(runId)}</b> · ${esc(source)}</p>
  <p>${T('Áp dụng cho cả lượt trong phạm vi trên, kể cả các trang khác của hàng đợi.','Includes all queue pages in this run and source scope.')}</p>
  <dl class="hitl-bulk-counts">${parts.filter(([n])=>n).map(([n,label])=>`<div><dt>${label}</dt><dd>${n}</dd></div>`).join('')}</dl>
  ${conflicts?select('conflict',T('Khi Local và LLM bất đồng','When Local and LLM disagree'),[
   ['skip',T('Để lại cho tôi duyệt','Leave for my review')],['local',T('Ưu tiên Local','Prefer Local')],['api',T('Ưu tiên LLM','Prefer LLM')]
  ],'skip'):''}
  <div class="hitl-bulk-prior" hidden>
   <p data-prior-summary aria-live="polite"></p>
   <label class="check-row"><input type="checkbox" name="reuse"><span data-reuse-label></span></label>
  </div>
  <p class="form-hint">${T('Nhãn đã lưu ở các lượt trước được giữ nguyên. Không gọi thêm API mô hình.','Existing labels are preserved. No additional model calls.')}</p>
  ${candidates.length?formEnd():`<p role="status">${T('Không còn gợi ý có thể lưu hàng loạt.','No suggestions available for bulk acceptance.')}</p>${btn(T('Đóng','Close'),'ui:close')}`}
 </form>`);
 const form=document.querySelector('form[data-submit="collaboration:bulkAccept"]');
 if(!candidates.length)return;
 const submit=form.querySelector('[type=submit]');
 const update=()=>{
  const conflict=form.elements.conflict?.value||'skip';
  const selection=[],reuse=form.elements.reuse;
  let different=0,matched=0;
  for(const {id,kind,previous} of candidates){
   if(kind==='disagreement'&&conflict==='skip')continue;
   const item={id,kind};
   if(previous){
    item.previous_id=previous.id;
    item.previous_revision=previous.revision;
    const branch=kind==='disagreement'?conflict:kind==='agreement'?'local':kind;
    if(!previous.matches.includes(branch)){
     different++;
     if(!reuse.checked)continue;
     item.reuse=true;
    }else matched++;
   }
   selection.push(item);
  }
  form.querySelector('.hitl-bulk-prior').hidden=!(matched+different);
  form.querySelector('[data-prior-summary]').textContent=T(
   `So với nhãn bạn đã lưu, ${matched} gợi ý trùng và ${different} gợi ý khác.`,
   `Compared with your saved labels, ${matched} suggestions match and ${different} differ.`);
  reuse.closest('label').hidden=!different;
  form.querySelector('[data-reuse-label]').textContent=T(
   `Dùng lại nhãn của tôi cho ${different} câu khác gợi ý để hoàn tất trong lượt này`,
   `Keep my previous labels for the ${different} differences and mark them reviewed in this run`);
  form.bulk={runId,scopeId,selection,conflict};
  submit.disabled=!selection.length;
  submit.textContent=T(`Xác nhận ${selection.length} nhãn`,`Confirm ${selection.length} labels`);
 };
 form.elements.conflict?.addEventListener('change',()=>{form.elements.reuse.checked=false;update();});
 form.elements.reuse.addEventListener('change',update);
 update();
}

export async function saveBulk(form,runId,scopeId){
 const plan=form.bulk;
 if(!plan?.selection.length||plan.runId!==runId||plan.scopeId!==scopeId)throw new Error(T('Mở lại danh sách gợi ý.','Reopen the suggestion list.'));
 const submit=form.querySelector('[type=submit]'),text=submit.textContent;
 submit.textContent=T('Đang lưu nhãn…','Saving labels…');
 form.setAttribute('aria-busy','true');
 form.elements.reuse.disabled=true;
 if(form.elements.conflict)form.elements.conflict.disabled=true;
 try{
  return await api(`studio/collaboration/runs/${runId}/accept-suggestions`,{
   source_id:scopeId||null,selection:plan.selection,conflict:plan.conflict
  });
 }finally{
  if(form.elements.conflict)form.elements.conflict.disabled=false;
  form.elements.reuse.disabled=false;
  form.removeAttribute('aria-busy');
  submit.textContent=text;
 }
}
