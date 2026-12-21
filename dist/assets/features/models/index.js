import {state,DEMO,currentModel} from '../../core/state.js?v=51ceb0af1047';
import {api,projectQuery} from '../../core/api.js?v=51ceb0af1047';
import {refresh,navigate} from '../../core/events.js?v=51ceb0af1047';
import {T,esc,icon,heading,panel,modal,closeModal,toast,download,nativeRequired} from '../../core/ui.js?v=51ceb0af1047';
let config={connections:[],active_connection_id:null},exported=null,discovered=[];
const button=(text,action,cls='',attrs='')=>`<button type="button" class="btn ps-button ${cls}" data-action="models:${action}" ${attrs}>${text}</button>`;
const controls=c=>c.enabled&&c.check_status==='success'?'success':c.enabled&&c.check_status==='failed'?'failed':'unknown';
const readable=c=>!c.enabled?T('Đang tắt','Disabled'):c.check_status==='success'?T('Kết nối thành công','Connected'):c.check_status==='failed'?T('Kiểm tra thất bại','Check failed'):T('Chưa kiểm tra','Not checked');
const idAttr=c=>`data-id="${c.id}"`;
export async function load(){
 if(!state.workspace.project.can_manage){config={connections:[]};return;}
 config=DEMO?{connections:[],active_connection_id:null}:await api('studio/connections'+projectQuery());
}
export function render(){
 if(!state.workspace.project.can_manage)return `<section class="panel auto-empty"><h2>${T('Chỉ quản trị dự án được quản lý Mô hình & API.','Only project managers can manage Models & API.')}</h2></section>`;
 const selected=config.active_connection_id,local=currentModel();
 const apiDefault=`<div class="form-row ps-default"><label for="ps-default">${T('Nhà cung cấp mặc định','Default provider')}</label><select id="ps-default" ${DEMO?'disabled':''} aria-describedby="ps-default-help"><option value="">${T('Chưa chọn','None selected')}</option>${config.connections.map(c=>`<option value="${c.id}" ${selected===c.id?'selected':''} ${!c.enabled||(!c.key_configured&&c.kind!=='ollama')?'disabled':''}>${esc(c.name)} · ${esc(c.model)}</option>`).join('')}</select><p id="ps-default-help" class="form-hint">${T('Dùng khi chọn nhánh LLM cho lượt gán nhãn mới.','Used when selecting the LLM branch for new runs.')}</p></div>`;
 const localDefault=`<div class="form-row ps-local"><label for="ps-local-model">${T('Mô hình chạy trên máy','On-device model')}</label><select id="ps-local-model" ${state.workspace.models.length?'':'disabled'} aria-describedby="ps-local-help">${state.workspace.models.length?state.workspace.models.map(m=>`<option value="${m.id}" ${local?.id===m.id?'selected':''}>${esc(m.name)}</option>`).join(''):`<option value="">${T('Chưa có mô hình Local','No local models yet')}</option>`}</select><p id="ps-local-help" class="form-hint">${T('Chọn mô hình Local cho lượt gán nhãn mới. Kết quả của các lượt cũ được giữ nguyên.','Choose the local model for new runs. Previous run results remain untouched.')}</p></div>`;
 const providers=config.connections.map(c=>`<article class="ps-card" data-provider-id="${c.id}"><div class="ps-card-copy"><div class="ps-card-title"><h3>${esc(c.name)}</h3>${selected===c.id?`<span class="badge blue">${T('Mặc định','Default')}</span>`:''}${!c.is_builtin?`<span class="ps-custom">${T('Tùy chỉnh','Custom')}</span>`:''}</div><p class="ps-model-id">${esc(c.model)}</p><p class="ps-connection-state"><span class="ps-dot ${controls(c)}" aria-hidden="true"></span>${readable(c)}</p></div><div class="ps-card-actions">${button(T('Chỉnh sửa','Edit'),'connection','',idAttr(c))}${!c.is_builtin?button(T('Xóa','Delete'),'delete','danger',idAttr(c)):''}</div></article>`).join('')||`<p class="ps-empty">${T('Chưa có nhà cung cấp API. Thêm kết nối để bắt đầu.','No API providers configured yet. Add one to begin.')}</p>`;
 return heading(T('Mô hình & API','Models & API'),`${T('Cấu hình mô hình và kết nối cho dự án','Configure models and providers for')} ${esc(state.workspace.project.name)}.`,button(icon('file',16)+' '+T('Xem tệp cấu hình','View config file'),'configuration','',DEMO?'disabled':''))+
 `<div class="provider-settings"><div class="model-checks">
 <div><small>Local</small><b>${esc(local?.name||T('Chưa chọn mô hình','No model selected'))}</b></div>
 <div><small>LLM API</small><b>${esc(config.connections.find(c=>c.id===selected)?.name||T('Chưa chọn kết nối','No provider selected'))}</b></div>
 <div><small>${T('Bộ nhãn','Label schema')}</small><a href="#label-management">${state.workspace.labels.filter(l=>l.enabled!==false).length} ${T('nhãn đang bật','active labels')} →</a></div>
 </div>${DEMO?`<p class="info-banner">${T('Chạy backend Django để lưu cấu hình và kiểm tra kết nối thật. Bản demo không nhận API key.','Run the Django backend to save provider settings and run live connection checks. Demo mode does not accept API keys.')}</p>`:''}<div class="ps-defaults">${panel('LLM API',apiDefault,T('Nhà cung cấp cho gợi ý từ API','Provider for API suggestions'))}${panel(T('Mô hình Local','Local Model'),localDefault,T('Mô hình chạy trên máy của bạn','Model running on your machine'))}</div>${panel(T('Nhà cung cấp API','API Providers'),`<div class="ps-providers">${providers}</div>`,`${config.connections.length} ${T('kết nối trong dự án','connections in project')}`,button(icon('plus',16)+' '+T('Thêm nhà cung cấp','Add provider'),'connection','primary',DEMO?'disabled':''))}<p class="ps-footer"><span>${T('Chọn mô hình và nhánh cần chạy khi tạo lượt gán nhãn.','Pick models and branches when starting an annotation run.')}</span><a href="#annotation" class="btn">${T('Đến gán nhãn tự động','Go to auto annotation')} ${icon('arrow',14)}</a></p></div>`;
}
function providerDialog(title,body,wide=false){modal(title,body,wide);document.querySelector('#modal-root .modal')?.classList.add('ps-dialog');}
function connectionForm(id){
 const c=config.connections.find(x=>x.id===Number(id)),kind=c?.kind||'openai_compatible';discovered=[];
 const field=(name,label,value='',type='text',attrs='')=>`<label class="ps-field">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
 providerDialog(c?T('Chỉnh sửa nhà cung cấp','Edit provider'):T('Thêm nhà cung cấp','Add provider'),`<form data-submit="models:connection" data-id="${c?.id||''}">${field('name',T('Tên hiển thị','Display name'),c?.name||'','text','required maxlength="120"') }<label class="ps-field">${T('Loại API','API type')}<select name="kind" ${c?.is_builtin?'disabled':''}><option value="openai_compatible" ${kind==='openai_compatible'?'selected':''}>OpenAI-compatible</option>${kind!=='openai_compatible'?`<option value="${esc(kind)}" selected>${esc(kind)} · ${T('kết nối hiện có','existing connection')}</option>`:''}</select></label>${field('base_url','Base URL',c?.base_url||'','url',`required placeholder="https://api.river.ai/v1" ${c?.is_builtin?'readonly':''}`)}<label class="ps-field">API key <span class="ps-key-state">${c?.key_configured?T('Đã cấu hình khóa','Key saved'):T('Chưa có khóa','No key')}</span><div class="ps-key-input"><input id="provider-api-key" name="api_key" type="password" autocomplete="new-password" spellcheck="false" placeholder="${c?.key_configured?T('Để trống để giữ khóa đã lưu','Leave blank to keep stored key'):T('Nhập API key','Enter API key')}" ${!c?.key_configured&&(!c||c.enabled)?'required':''}>${button(T('Hiện','Show'),'toggleKey','',`aria-controls="provider-api-key" aria-label="${T('Hiện API key','Show API key')}"`)}</div></label><label class="ps-field">${T('Danh sách Model ID','Model IDs')}<textarea name="model_ids" required rows="3" placeholder="${T('Mỗi dòng một Model ID','One Model ID per line')}">${esc((c?.model_ids||[c?.model||'']).join('\n'))}</textarea><small>${T('Mỗi dòng một Model ID; dùng đúng ID do nhà cung cấp công bố.','One Model ID per line; use exact provider model IDs.')}</small></label><label class="ps-field">${T('Mô hình mặc định','Default model')}<select name="model" required>${(c?.model_ids||[]).map(m=>`<option value="${esc(m)}" ${m===c.model?'selected':''}>${esc(m)}</option>`).join('')||`<option value="">${T('Nhập Model ID ở trên','Enter Model IDs above')}</option>`}</select></label><div class="ps-form-options"><label><input name="enabled" type="checkbox" ${!c||c.enabled?'checked':''}> ${T('Bật nhà cung cấp','Enable provider')}</label><label><input name="make_default" type="checkbox" ${c?.id===config.active_connection_id?'checked':''}> ${T('Đặt làm nhà cung cấp mặc định','Set as default provider')}</label></div><div id="provider-check" class="ps-check-result" aria-live="polite">${c?.check_message?esc(c.check_message):T('Kiểm tra bằng GET /models, không gửi yêu cầu sinh nội dung.','Checks via GET /models without sending generation prompts.')}</div><input name="test_token" type="hidden" value=""><div class="form-error-slot" aria-live="polite"></div><div class="ps-dialog-actions">${button(T('Kiểm tra kết nối','Test connection'),'testDraft','','data-test-button')}${button(T('Hủy','Cancel'),'cancel')}<button type="submit" class="btn ps-button primary">${T('Lưu','Save')}</button></div></form>`,true);
}
function ids(form){return [...new Set(form.model_ids.value.split(/[\n,]+/).map(x=>x.trim()).filter(Boolean))];}
function payload(form){
 const value=Object.fromEntries(new FormData(form));
 return {...value,project:state.workspace.project.id,id:form.dataset.id||null,kind:form.kind.value,
  model_ids:ids(form),enabled:form.enabled.checked,make_default:form.make_default.checked};
}
function syncModels(form){
 const previous=form.model.value,models=ids(form);
 form.model.innerHTML=models.map(id=>`<option value="${esc(id)}">${esc(id)}</option>`).join('')||`<option value="">${T('Nhập Model ID ở trên','Enter Model IDs above')}</option>`;
 if(models.includes(previous))form.model.value=previous;
}
export async function action(name,el){
 const project=state.workspace.project.id;
 if(name==='cancel'){closeModal();return;}
 if(name==='toggleKey'){const input=document.querySelector('#provider-api-key');input.type=input.type==='password'?'text':'password';el.textContent=input.type==='password'?T('Hiện','Show'):T('Ẩn','Hide');el.setAttribute('aria-label',input.type==='password'?T('Hiện API key','Show API key'):T('Ẩn API key','Hide API key'));return;}
 if(DEMO){nativeRequired();return;}
 if(name==='connection'){connectionForm(el.dataset.id);return;}
 if(name==='configuration'){
  exported=await api('studio/connections/configuration'+projectQuery());
  providerDialog(T('Tệp cấu hình Mô hình & API','Models & API configuration'),`<p class="ps-notice">${T('Bản xuất không chứa API key, khóa mã hóa hoặc biến môi trường bí mật.','Exports strip API keys, encrypted secrets, and environment secrets.')}</p><pre class="ps-json">${esc(JSON.stringify(exported,null,2))}</pre><div class="ps-dialog-actions">${button(T('Đóng','Close'),'cancel')}${button(T('Tải xuống JSON','Download JSON'),'download','primary')}</div>`,true);return;
 }
 if(name==='download'){download(JSON.stringify(exported,null,2),'annotaflow-providers.json');return;}
 if(name==='delete'){
  const c=config.connections.find(x=>x.id===Number(el.dataset.id));
  if(!c||c.is_builtin)return;
  providerDialog(T('Xóa nhà cung cấp','Delete provider'),`<form data-submit="models:delete" data-id="${c.id}"><p>${T('Xóa cấu hình và API key đã lưu của','Delete configuration and saved API key for')} <b>${esc(c.name)}</b>. ${T('Các kết quả gán nhãn trước đây vẫn được giữ.','Previous annotation results remain intact.')}</p><label class="ps-field">${T('Nhập đúng tên để xác nhận','Type exact name to confirm')}<input name="confirm" required autocomplete="off" placeholder="${esc(c.name)}"></label><div class="form-error-slot"></div><div class="ps-dialog-actions">${button(T('Hủy','Cancel'),'cancel')}<button type="submit" class="btn ps-button danger">${T('Xóa nhà cung cấp','Delete provider')}</button></div></form>`);return;
 }
 if(name==='testDraft'){
  const form=el.closest('form');syncModels(form);if(!form.reportValidity())return;
  const box=document.querySelector('#provider-check');box.className='ps-check-result';box.textContent=T('Đang kiểm tra GET /models…','Checking GET /models…');el.disabled=true;
  try{
   const result=await api('studio/connections/test',payload(form));
   box.className='ps-check-result '+result.check.status;box.textContent=result.check.message;
   form.test_token.value=result.test_token;discovered=result.check.models||[];
   if(discovered.length){const p=document.createElement('p');p.textContent=T(`API trả ${discovered.length} Model ID. `,`API returned ${discovered.length} Model IDs. `);const b=document.createElement('button');b.type='button';b.className='btn ps-button';b.dataset.action='models:useModels';b.textContent=T('Dùng danh sách từ API','Use discovered list');p.append(b);box.append(p);}
  }catch(error){box.className='ps-check-result failed';box.textContent=error.message;}finally{el.disabled=false;}return;
 }
 if(name==='useModels'){const form=el.closest('form');form.model_ids.value=discovered.join('\n');syncModels(form);form.test_token.value='';return;}
 if(name==='select'){await api('studio/selection',{project,model_id:Number(el.dataset.id)});await refresh();return;}
 if(name==='runLocal'||name==='runApi')navigate('annotation');
}
export async function submit(name,form){
 if(DEMO){nativeRequired();return;}
 if(name==='connection'){syncModels(form);await api('studio/connections/save',payload(form));closeModal();await refresh();toast(T('Đã lưu nhà cung cấp.','Provider saved.'));}
 if(name==='delete'){await api('studio/connections/delete',{project:state.workspace.project.id,id:form.dataset.id,confirm:form.confirm.value});closeModal();await refresh();toast(T('Đã xóa nhà cung cấp.','Provider deleted.'));}
}
export async function change(event){
 if(event.target.id==='ps-default'){await api('studio/selection',{project:state.workspace.project.id,connection_id:event.target.value?Number(event.target.value):null});await refresh();return;}
 if(event.target.id==='ps-local-model'){await api('studio/selection',{project:state.workspace.project.id,model_id:Number(event.target.value)});await refresh();return;}
 const form=event.target.closest('[data-submit="models:connection"]');if(!form)return;
 if(event.target.name==='model_ids')syncModels(form);
 if(event.target.name==='enabled'){form.api_key.required=form.enabled.checked&&!config.connections.find(c=>c.id===Number(form.dataset.id))?.key_configured;if(!form.enabled.checked)form.make_default.checked=false;}
 if(event.target.name!=='test_token')form.test_token.value='';
}
