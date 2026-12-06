import {state,DEMO} from '../../core/state.js?v=f77ea0335386';
import {api,projectQuery} from '../../core/api.js?v=f77ea0335386';
import {refresh,navigate} from '../../core/events.js?v=f77ea0335386';
import {returnWorkspace} from '../../core/workspace-drafts.js?v=f77ea0335386';
import {T,esc,heading,panel,btn,field,textarea,modal,closeModal,toast,empty} from '../../core/ui.js?v=f77ea0335386';

let catalog=null,query='',status='all',projectId=null;
const SWATCHES=['#059669','#2563eb','#d97706','#e11d48','#7c3aed','#0d9488','#ea580c','#475569'];
const writable=()=>catalog?.can_manage&&!catalog.locked&&!catalog.archived;
const color=value=>/^#[0-9a-f]{6}$/i.test(value||'')?value:'#2563eb';
const chip=(label,number)=>`<span class="schema-option label-preview" style="--label-color:${color(label.color)}" role="img" aria-label="${T('Xem trước','Preview')}: ${esc(label.name||T('Nhãn mới','New label'))}"><span class="schema-dot"></span><b>${esc(label.name||T('Nhãn mới','New label'))}</b>${number?`<kbd>${number}</kbd>`:''}</span>`;
function autoKey(name,labels){
 let base=String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'D').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'');
 if(!base)base='LABEL_'+Math.random().toString(36).slice(2,8).toUpperCase().replace(/[^A-Z0-9]/g,'A');
 else if(!/^[A-Z]/.test(base))base='LABEL_'+base;
 base=base.slice(0,58);
 const existing=new Set((labels||[]).map(l=>String(l.key||'').toUpperCase()));
 let candidate=base,i=2;
 while(existing.has(candidate)){candidate=`${base.slice(0,63-String(i).length)}_${i}`;i++;}
 return candidate;
}
function syncSwatches(form,hex){
 const target=String(hex||'').toLowerCase();
 form.querySelectorAll('.color-swatch-btn').forEach(b=>b.classList.toggle('active',b.dataset.color.toLowerCase()===target));
}
export async function load(){
 if(DEMO){catalog=null;return;}
 if(projectId!==state.workspace.project.id){projectId=state.workspace.project.id;query='';status='all';}
 catalog=await api('studio/labels'+projectQuery());
 state.workspace.labels=catalog.labels;
}
export function render(){
 if(DEMO)return heading(T('Quản lý nhãn','Label management'),T('Bộ nhãn riêng của dự án','Project-specific label schema'))+empty(T('Cần backend để quản lý nhãn','Backend required for label management'),T('Trang này lưu vào Django. Chạy bản Windows/native để tạo, sửa và kiểm tra quyền thật.','This page saves to Django. Run the Windows/native app to create, edit, and verify permissions.'));
 const rows=catalog.labels.filter(l=>(status==='all'||l.enabled===(status==='active'))&&(`${l.name} ${l.key}`).toLocaleLowerCase().includes(query.toLocaleLowerCase()));
 const actions=btn(T('Quay lại gán nhãn','Back to annotation'),'label-management:back')+(writable()?btn(T('Thêm nhãn','Add label'),'label-management:add','primary','plus'):'');
 const body=rows.map(l=>`<article class="label-row" data-label-id="${l.id}"><div class="label-main"><span class="label-swatch" style="background:${color(l.color)}" aria-label="${T('Màu','Color')} ${esc(l.color)}"></span><div><h3>${esc(l.name)}</h3><code>${esc(l.key)}</code><p>${esc(l.description||T('Chưa có mô tả.','No description yet.'))}</p>${l.exclusions?`<p><b>${T('Loại trừ:','Exclusions:')}</b> ${esc(l.exclusions)}</p>`:''}</div></div><div class="label-meta"><span>${T('Thứ tự:','Order:')} <b>${l.order}</b></span><span class="badge ${l.enabled?'green':'orange'}">${l.enabled?T('Đang dùng','Active'):T('Ngừng dùng','Inactive')}</span>${l.used?`<small title="${T('Nhãn đã được gán trong dữ liệu, hệ thống giữ lại để bảo toàn lịch sử','Used in existing annotations; preserved for history')}">${T('Đang có dữ liệu','In use')}</small>`:''}</div><div class="label-chip">${chip(l,l.enabled?catalog.labels.filter(x=>x.enabled).findIndex(x=>x.id===l.id)+1:null)}</div><div class="label-actions">${writable()?btn(T('Sửa','Edit'),'label-management:edit','sm','',`data-id="${l.id}"`)+btn(l.enabled?T('Ngừng dùng','Disable'):T('Kích hoạt lại','Re-enable'),'label-management:toggle','sm','',`data-id="${l.id}"`)+(l.can_delete?btn(T('Xóa','Delete'),'label-management:delete','sm danger','',`data-id="${l.id}"`):''):`<small>${T('Chỉ xem','Read only')}</small>`}</div></article>`).join('');
 return heading(T('Quản lý nhãn','Label management'),`${T('Dự án:','Project:')} ${esc(catalog.project.name)}`,actions)+
 `<div class="stack"><div class="info-banner">${catalog.locked||catalog.archived?T('Dự án đã khóa/lưu trữ: chỉ được xem.','Project locked/archived: view only.'):catalog.can_manage?T('Thay đổi được lưu theo dự án; mã nhãn giữ ổn định, nhãn đã dùng được bảo toàn.','Changes save per project; label keys remain stable and used labels are protected.'):T('Bạn được xem bộ nhãn. Chỉ quản lý dự án được thay đổi.','View only. Only project managers can edit labels.')}</div>`+
 panel(T('Bộ nhãn dự án','Project label schema'),`<form class="label-filters" data-submit="label-management:filter"><div class="form-row"><label for="label-search">${T('Tìm theo tên hoặc mã','Search name or key')}</label><input id="label-search" name="q" value="${esc(query)}" placeholder="${T('Nhập tên hoặc mã nhãn','Type label name or key')}"></div><div class="form-row"><label for="label-status">${T('Trạng thái','Status')}</label><select id="label-status" name="status">${[['all',T('Tất cả','All')],['active',T('Đang dùng','Active')],['inactive',T('Ngừng dùng','Inactive')]].map(([v,t])=>`<option value="${v}" ${status===v?'selected':''}>${t}</option>`).join('')}</select></div><div class="label-filter-actions"><button class="btn" type="submit">${T('Tìm / lọc','Filter')}</button>${btn(T('Tải lại','Reload'),'label-management:reload')}</div></form><p class="label-count-note">${rows.length} / ${catalog.labels.length} ${T('nhãn. Thứ tự nhãn đang dùng quyết định phím tắt khi gán nhãn.','labels. Active label order sets annotation shortcuts.')}</p><div class="label-list">${body||empty(T('Chưa có nhãn phù hợp','No matching labels'),catalog.labels.length?T('Đổi từ khóa hoặc bộ lọc.','Change search keyword or status filter.'):catalog.can_manage?T('Bấm Thêm nhãn để bắt đầu.','Click Add label to start.'):T('Liên hệ quản lý dự án để thêm nhãn.','Ask a project manager to add labels.'))}</div>`)+
 panel(T('Xem trước khi gán bình luận','Annotation chip preview'),`<p>${T('Bình luận mẫu: “Cảm ơn bạn đã chia sẻ thông tin.”','Sample comment: “Thanks for sharing this info.”')}</p><div class="sentence-options">${catalog.labels.filter(l=>l.enabled).map((l,i)=>chip(l,i+1)).join('')||`<p>${T('Chưa có nhãn đang dùng.','No active labels yet.')}</p>`}</div><p class="form-hint">${T('Nhãn ngừng dùng không được chọn mới; dữ liệu và snapshot cũ vẫn được giữ.','Disabled labels cannot be newly assigned; historical records and snapshots are kept.')}</p>`)+
 panel(T('Tương thích model','Model compatibility'),`<p>${esc(catalog.local_model.name||T('Chưa chọn model local','No local model selected'))}: ${esc(catalog.local_model.reason)}</p><p class="form-hint">${T('Thêm nhãn không tự làm model hỗ trợ lớp mới. Kiểm tra lại schema, đánh giá hoặc huấn luyện model tương thích.','Adding labels does not automatically teach a model new classes. Review schema, evaluate, or retrain accordingly.')}</p>`)+`</div>`;
}
function edit(label){
 const usedColors=new Set((catalog?.labels||[]).map(x=>color(x.color).toLowerCase()));
 const defaultColor=SWATCHES.find(c=>!usedColors.has(c))||'#2563eb';
 const l=label||{key:'',name:'',description:'',exclusions:'',color:defaultColor,order:catalog.labels.length,enabled:true};
 const currentColor=color(l.color).toLowerCase();
 const openAdv=Boolean(label&&(l.description||l.exclusions||!l.enabled));
 modal(label?T('Sửa nhãn','Edit label'):T('Thêm nhãn','Add label'),`<form data-submit="label-management:save" ${label?`data-id="${l.id}" data-revision="${l.revision}"`:''}>${field('name',T('Tên nhãn','Label name'),l.name,'text',`required maxlength="120" autofocus placeholder="${T('Ví dụ: Tích cực, Quảng cáo, Độc hại…','Example: Positive, Spam, Toxic…')}"`)}<div class="form-row"><label for="field-color">${T('Màu hiển thị','Badge color')}</label><div class="color-picker-row">${SWATCHES.map(c=>`<button type="button" class="color-swatch-btn ${currentColor===c?'active':''}" data-action="label-management:pickColor" data-color="${c}" style="background:${c}" aria-label="${T('Chọn màu','Select color')} ${c}"></button>`).join('')}<input id="field-color" name="color" type="color" value="${esc(color(l.color))}" aria-label="${T('Màu tùy chọn','Custom color')}" class="color-custom-input"></div></div><div class="form-row"><label>${T('Xem trước nút nhãn','Button preview')}</label><div id="label-form-preview">${chip(l)}</div></div><details class="annotation-extra label-advanced" ${openAdv?'open':''}><summary>${T('Tùy chọn nâng cao (mô tả, thứ tự, mã nhãn)','Advanced options (description, order, key)')}</summary>${textarea('description',T('Mô tả ngắn (không bắt buộc)','Short description (optional)'),l.description,`rows="2" maxlength="3000" placeholder="${T('Khi nào nên chọn nhãn này?','When should annotators apply this label?')}"`)}${textarea('exclusions',T('Quy tắc loại trừ (không bắt buộc)','Exclusion rules (optional)'),l.exclusions,`rows="2" maxlength="3000" placeholder="${T('Trường hợp không áp dụng nhãn này','When NOT to apply this label')}"`)}<div class="form-columns">${field('order',T('Thứ tự phím tắt','Shortcut order'),l.order,'number','min="0" max="9999" step="1"')}${field('key',T('Mã nội bộ (tự tạo)','Internal key (auto-generated)'),l.key,'text',`pattern="[A-Z][A-Z0-9_]{0,63}" maxlength="64" placeholder="${T('Tự động tạo từ tên','Auto-generated from name')}" ${label?'readonly':''}`)}</div><p class="form-hint">${T('Mã nội bộ chỉ dùng để giữ ổn định dữ liệu khi xuất file; để trống hệ thống sẽ tự tạo.','The internal key keeps exports consistent; leave blank to auto-generate.')}</p><label class="check-row"><input type="checkbox" name="enabled" ${l.enabled?'checked':''}> ${T('Đang sử dụng','Enabled')}</label></details><div class="form-error-slot" role="alert"></div><div class="modal-actions"><button type="button" class="btn" data-action="ui:close">${T('Hủy','Cancel')}</button><button type="submit" class="btn primary">${label?T('Lưu nhãn','Save label'):T('Tạo nhãn','Create label')}</button></div></form>`);
}
export async function action(name,el){
 if(name==='back'){navigate(returnWorkspace());return;}
 if(name==='reload'){await refresh();return;}
 if(name==='pickColor'){const form=el.closest('form');if(!form)return;form.elements.color.value=el.dataset.color;syncSwatches(form,el.dataset.color);form.querySelector('#label-form-preview').innerHTML=chip({name:form.elements.name.value,color:el.dataset.color});return;}
 if(!writable())throw new Error(T('Bạn không có quyền thay đổi bộ nhãn hoặc dự án đã khóa.','You lack permission to edit labels or the project is locked.'));
 const label=catalog.labels.find(l=>String(l.id)===el?.dataset.id);
 if(name==='add'){edit();return;}
 if(name==='edit'){edit(label);return;}
 if(name==='toggle'){await api('studio/labels',{...label,project:catalog.project.id,action:'update',enabled:!label.enabled});await refresh();toast(label.enabled?T('Đã ngừng dùng nhãn. Lịch sử được giữ.','Label disabled. History preserved.'):T('Đã kích hoạt lại nhãn.','Label re-enabled.'));return;}
 if(name==='delete'){modal(T('Xóa nhãn chưa sử dụng','Delete unused label'),`<form data-submit="label-management:delete" data-id="${label.id}" data-revision="${label.revision}" data-key="${esc(label.key)}"><p>${T('Xóa nhãn','Delete label')} <b>${esc(label.name)}</b> (${esc(label.key)})? ${T('Backend kiểm tra lại việc sử dụng và lịch sử trước khi xóa.','The backend re-checks usage and history before deletion.')}</p><div class="form-error-slot" role="alert"></div><div class="modal-actions"><button type="button" class="btn" data-action="ui:close">${T('Hủy','Cancel')}</button><button type="submit" class="btn danger">${T('Xóa nhãn','Delete label')}</button></div></form>`);}
}
export async function submit(name,form){
 if(name==='filter'){query=form.elements.q.value.trim();status=form.elements.status.value;await refresh();return;}
 const values=Object.fromEntries(new FormData(form));
 const payload={...values,project:catalog.project.id,action:name==='delete'?'delete':form.dataset.id?'update':'create'};
 if(form.dataset.id)Object.assign(payload,{id:Number(form.dataset.id),revision:Number(form.dataset.revision)});
 if(name==='delete')payload.key=form.dataset.key;
 else{
  payload.name=values.name.trim();
  const rawKey=String(values.key||'').trim().toUpperCase();
  payload.key=form.dataset.id?rawKey:(rawKey||autoKey(payload.name,catalog.labels));
  payload.order=values.order!==''&&values.order!=null?Number(values.order):catalog.labels.length;
  payload.enabled=form.elements.enabled?form.elements.enabled.checked:true;
 }
 await api('studio/labels',payload);
 closeModal();await refresh();toast(name==='delete'?T('Đã xóa nhãn chưa sử dụng.','Unused label deleted.'):T('Đã lưu nhãn vào dự án.','Label saved to project.'));
}
document.addEventListener('input',event=>{
 const form=event.target.closest('form[data-submit="label-management:save"]');if(!form)return;
 if(event.target.name==='color')syncSwatches(form,event.target.value);
 form.querySelector('#label-form-preview').innerHTML=chip({name:form.elements.name.value,color:form.elements.color.value});
});
