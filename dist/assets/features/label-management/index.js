import {state,DEMO} from '../../core/state.js?v=528250eb397e';
import {api,projectQuery} from '../../core/api.js?v=528250eb397e';
import {refresh,navigate} from '../../core/events.js?v=528250eb397e';
import {returnWorkspace} from '../../core/workspace-drafts.js?v=528250eb397e';
import {esc,heading,panel,btn,field,textarea,modal,closeModal,toast,empty} from '../../core/ui.js?v=528250eb397e';

let catalog=null,query='',status='all',projectId=null;
const SWATCHES=['#059669','#2563eb','#d97706','#e11d48','#7c3aed','#0d9488','#ea580c','#475569'];
const writable=()=>catalog?.can_manage&&!catalog.locked&&!catalog.archived;
const color=value=>/^#[0-9a-f]{6}$/i.test(value||'')?value:'#2563eb';
const chip=(label,number)=>`<span class="schema-option label-preview" style="--label-color:${color(label.color)}" role="img" aria-label="Xem trước: ${esc(label.name||'Nhãn mới')}"><span class="schema-dot"></span><b>${esc(label.name||'Nhãn mới')}</b>${number?`<kbd>${number}</kbd>`:''}</span>`;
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
 if(DEMO)return heading('Quản lý nhãn','Bộ nhãn riêng của dự án')+empty('Cần backend để quản lý nhãn','Trang này lưu vào Django. Chạy bản Windows/native để tạo, sửa và kiểm tra quyền thật.');
 const rows=catalog.labels.filter(l=>(status==='all'||l.enabled===(status==='active'))&&(`${l.name} ${l.key}`).toLocaleLowerCase().includes(query.toLocaleLowerCase()));
 const actions=btn('Quay lại gán nhãn','label-management:back')+(writable()?btn('Thêm nhãn','label-management:add','primary','plus'):'');
 const body=rows.map(l=>`<article class="label-row" data-label-id="${l.id}"><div class="label-main"><span class="label-swatch" style="background:${color(l.color)}" aria-label="Màu ${esc(l.color)}"></span><div><h3>${esc(l.name)}</h3><code>${esc(l.key)}</code><p>${esc(l.description||'Chưa có mô tả.')}</p>${l.exclusions?`<p><b>Loại trừ:</b> ${esc(l.exclusions)}</p>`:''}</div></div><div class="label-meta"><span>Thứ tự: <b>${l.order}</b></span><span>${esc(l.color)}</span><span class="badge ${l.enabled?'green':'orange'}">${l.enabled?'Đang dùng':'Ngừng dùng'}</span>${l.used?'<small>Đã dùng — giữ lịch sử, không xóa</small>':''}</div><div class="label-chip">${chip(l,l.enabled?catalog.labels.filter(x=>x.enabled).findIndex(x=>x.id===l.id)+1:null)}</div><div class="label-actions">${writable()?btn('Sửa','label-management:edit','sm','',`data-id="${l.id}"`)+btn(l.enabled?'Ngừng dùng':'Kích hoạt lại','label-management:toggle','sm','',`data-id="${l.id}"`)+(l.can_delete?btn('Xóa','label-management:delete','sm danger','',`data-id="${l.id}"`):''):'<small>Chỉ xem</small>'}</div></article>`).join('');
 return heading('Quản lý nhãn',`Dự án: ${esc(catalog.project.name)}`,actions)+
 `<div class="stack"><div class="info-banner">${catalog.locked||catalog.archived?'Dự án đã khóa/lưu trữ: chỉ được xem.':catalog.can_manage?'Thay đổi được lưu theo dự án; mã nhãn giữ ổn định, nhãn đã dùng được bảo toàn.':'Bạn được xem bộ nhãn. Chỉ quản lý dự án được thay đổi.'}</div>`+
 panel('Bộ nhãn dự án',`<form class="label-filters" data-submit="label-management:filter"><div class="form-row"><label for="label-search">Tìm theo tên hoặc mã</label><input id="label-search" name="q" value="${esc(query)}" placeholder="Nhập tên hoặc mã nhãn"></div><div class="form-row"><label for="label-status">Trạng thái</label><select id="label-status" name="status">${[['all','Tất cả'],['active','Đang dùng'],['inactive','Ngừng dùng']].map(([v,t])=>`<option value="${v}" ${status===v?'selected':''}>${t}</option>`).join('')}</select></div><button class="btn" type="submit">Tìm / lọc</button>${btn('Tải lại','label-management:reload')}</form><p class="label-count-note">${rows.length} / ${catalog.labels.length} nhãn. Thứ tự nhãn đang dùng quyết định phím tắt khi gán nhãn.</p><div class="label-list">${body||empty('Chưa có nhãn phù hợp',catalog.labels.length?'Đổi từ khóa hoặc bộ lọc.':catalog.can_manage?'Bấm Thêm nhãn để bắt đầu.':'Liên hệ quản lý dự án để thêm nhãn.')}</div>`)+
 panel('Xem trước khi gán bình luận',`<p>Bình luận mẫu: “Cảm ơn bạn đã chia sẻ thông tin.”</p><div class="sentence-options">${catalog.labels.filter(l=>l.enabled).map((l,i)=>chip(l,i+1)).join('')||'<p>Chưa có nhãn đang dùng.</p>'}</div><p class="form-hint">Nhãn ngừng dùng không được chọn mới; dữ liệu và snapshot cũ vẫn được giữ.</p>`)+
 panel('Tương thích model',`<p>${esc(catalog.local_model.name||'Chưa chọn model local')}: ${esc(catalog.local_model.reason)}</p><p class="form-hint">Thêm nhãn không tự làm model hỗ trợ lớp mới. Kiểm tra lại schema, đánh giá hoặc huấn luyện model tương thích.</p>`)+`</div>`;
}
function edit(label){
 const usedColors=new Set((catalog?.labels||[]).map(x=>color(x.color).toLowerCase()));
 const defaultColor=SWATCHES.find(c=>!usedColors.has(c))||'#2563eb';
 const l=label||{key:'',name:'',description:'',exclusions:'',color:defaultColor,order:catalog.labels.length,enabled:true};
 const currentColor=color(l.color).toLowerCase();
 const openAdv=Boolean(label&&(l.description||l.exclusions||!l.enabled));
 modal(label?'Sửa nhãn':'Thêm nhãn',`<form data-submit="label-management:save" ${label?`data-id="${l.id}" data-revision="${l.revision}"`:''}>${field('name','Tên nhãn',l.name,'text','required maxlength="120" autofocus placeholder="Ví dụ: Tích cực, Quảng cáo, Độc hại…"')}<div class="form-row"><label for="field-color">Màu hiển thị</label><div class="color-picker-row">${SWATCHES.map(c=>`<button type="button" class="color-swatch-btn ${currentColor===c?'active':''}" data-action="label-management:pickColor" data-color="${c}" style="background:${c}" aria-label="Chọn màu ${c}"></button>`).join('')}<input id="field-color" name="color" type="color" value="${esc(color(l.color))}" aria-label="Màu tùy chọn" class="color-custom-input"></div></div><div class="form-row"><label>Xem trước nút nhãn</label><div id="label-form-preview">${chip(l)}</div></div><details class="annotation-extra label-advanced" ${openAdv?'open':''}><summary>Tùy chọn nâng cao (mô tả, thứ tự, mã nhãn)</summary>${textarea('description','Mô tả ngắn (không bắt buộc)',l.description,'rows="2" maxlength="3000" placeholder="Khi nào nên chọn nhãn này?"')}${textarea('exclusions','Quy tắc loại trừ (không bắt buộc)',l.exclusions,'rows="2" maxlength="3000" placeholder="Trường hợp không áp dụng nhãn này"')}<div class="form-columns">${field('order','Thứ tự phím tắt',l.order,'number','min="0" max="9999" step="1"')}${field('key','Mã nội bộ (tự tạo)',l.key,'text',`pattern="[A-Z][A-Z0-9_]{0,63}" maxlength="64" placeholder="Tự động tạo từ tên" ${label?'readonly':''}`)}</div><p class="form-hint">Mã nội bộ chỉ dùng để giữ ổn định dữ liệu khi xuất file; để trống hệ thống sẽ tự tạo.</p><label class="check-row"><input type="checkbox" name="enabled" ${l.enabled?'checked':''}> Đang sử dụng</label></details><div class="form-error-slot" role="alert"></div><div class="modal-actions"><button type="button" class="btn" data-action="ui:close">Hủy</button><button type="submit" class="btn primary">${label?'Lưu nhãn':'Tạo nhãn'}</button></div></form>`);
}
export async function action(name,el){
 if(name==='back'){navigate(returnWorkspace());return;}
 if(name==='reload'){await refresh();return;}
 if(name==='pickColor'){const form=el.closest('form');if(!form)return;form.elements.color.value=el.dataset.color;syncSwatches(form,el.dataset.color);form.querySelector('#label-form-preview').innerHTML=chip({name:form.elements.name.value,color:el.dataset.color});return;}
 if(!writable())throw new Error('Bạn không có quyền thay đổi bộ nhãn hoặc dự án đã khóa.');
 const label=catalog.labels.find(l=>String(l.id)===el?.dataset.id);
 if(name==='add'){edit();return;}
 if(name==='edit'){edit(label);return;}
 if(name==='toggle'){await api('studio/labels',{...label,project:catalog.project.id,action:'update',enabled:!label.enabled});await refresh();toast(label.enabled?'Đã ngừng dùng nhãn. Lịch sử được giữ.':'Đã kích hoạt lại nhãn.');return;}
 if(name==='delete'){modal('Xóa nhãn chưa sử dụng',`<form data-submit="label-management:delete" data-id="${label.id}" data-revision="${label.revision}" data-key="${esc(label.key)}"><p>Xóa nhãn <b>${esc(label.name)}</b> (${esc(label.key)})? Backend kiểm tra lại việc sử dụng và lịch sử trước khi xóa.</p><div class="form-error-slot" role="alert"></div><div class="modal-actions"><button type="button" class="btn" data-action="ui:close">Hủy</button><button type="submit" class="btn danger">Xóa nhãn</button></div></form>`);}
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
 closeModal();await refresh();toast(name==='delete'?'Đã xóa nhãn chưa sử dụng.':'Đã lưu nhãn vào dự án.');
}
document.addEventListener('input',event=>{
 const form=event.target.closest('form[data-submit="label-management:save"]');if(!form)return;
 if(event.target.name==='color')syncSwatches(form,event.target.value);
 form.querySelector('#label-form-preview').innerHTML=chip({name:form.elements.name.value,color:form.elements.color.value});
});
