import {T,select,esc,field} from './ui.js?v=56abe01d4a2a';

const presets = {
 all:['video_title','video_description','parent_comment'],
 video:['video_title','video_description'],
 title:['video_title'],
 parent:['parent_comment']
};
export function contextLabel(options){
 if(!options?.use_context)return T('Không ngữ cảnh','No context');
 const fields=options.context_fields;
 if(!Array.isArray(fields))return T('Chưa rõ trường','Fields unknown');
 const names={video_title:T('Tiêu đề','Title'),video_description:T('Mô tả','Description'),parent_comment:T('Bình luận cha','Parent')};
 return fields.map(k=>names[k]||k).join(' + ')||T('Trống','Empty');
}
export function modelOptions(models,preferences,connections=null,activeAPI=false){
 const hasAPI=connections?connections.length>0:activeAPI;
 const initial=hasAPI&&(activeAPI||preferences.active_connection_id)?'llm_only':models.length?'local_only':'manual';
 const both=models.length&&hasAPI;
 const choices=[
  ...(both?[['parallel',T('Song song · Local + LLM','Parallel · Local + LLM')],['local_first',T('Local trước · LLM khi cần','Local first · LLM as needed')]]:[]),
  ...(hasAPI?[['llm_only',T('Chỉ LLM','LLM only')]]:[]),
  ...(models.length?[['local_only',T('Chỉ Local','Local only')]]:[]),
  ['manual',T('Gán thủ công','Manual annotation')]
 ];
 return select('inference_mode',T('Chế độ tạo gợi ý','Suggestion mode'),choices,initial)+
  `<div class="routing-info" role="status"></div>`+
  select('model_id',T('Mô hình Local','Local model'),[['',T('Không chạy Local','No local model')],...models.map(m=>[m.id,m.name])],preferences.active_model_id||'')+
  (connections?select('connection_id','LLM API',[['',T('Không gọi API','No API call')],...connections.map(c=>[c.id,c.name+' · '+c.model])],preferences.active_connection_id||''):'')+
  `<div class="routing-threshold">${field('confidence_threshold',T('Ngưỡng điểm Local (%)','Local score threshold (%)'),80,'number','min="50" max="100" step="1" required')}
  <p class="form-hint">${T('Với BIO, điểm dựa trên từng từ. Đây không phải độ chính xác của mô hình. Hãy thử ngưỡng trên dữ liệu đã kiểm tra.','BIO uses word-level scores. This is not model accuracy. Validate the threshold on reviewed data.')}</p></div>`;
}
export function contextOptions(){
 return `<fieldset class="context-config"><legend>${T('Dữ liệu gửi kèm bình luận','Extra input for each comment')}</legend>
 <label class="check-row"><input name="use_context" type="checkbox" checked>${T('Thêm ngữ cảnh YouTube','Include YouTube context')}</label>
 ${select('context_mode',T('Trường ngữ cảnh','Context fields'),Object.entries(presets).map(([id,fields])=>[id,contextLabel({use_context:true,context_fields:fields})]),'all')}
 <p class="form-hint">${T('Bình luận cha là bình luận gốc mà người viết đang trả lời. Hệ thống bỏ qua trường thiếu và kèm tên kênh nếu có thông tin video.','The parent is the original comment being replied to. Missing fields are omitted. Video details may include the channel.')}</p>
 <label class="check-row"><input type="checkbox" name="few_shot">${T('Thêm ví dụ đã duyệt (tối đa 4)','Add reviewed examples (up to 4)')}</label>
 <p class="form-hint">${T('Để đo riêng tác động của ngữ cảnh, tắt ví dụ ở cả hai lượt. Lượt A bỏ chọn ngữ cảnh, lượt B bật ngữ cảnh.','To isolate context, disable examples for both runs. Turn context off for A and on for B.')}</p></fieldset>`;
}
export function updateOptions(form){
 if(!form?.elements.context_mode)return;
 const e=form.elements;
 const assisted=!e.human_loop||e.human_loop.checked;
 const mode=assisted?e.inference_mode.value:'standalone';
 const local=['local_first','parallel','local_only','standalone'].includes(mode);
 const api=!['local_only','manual'].includes(mode)&&(e.connection_id?true:form.dataset.api==='yes');
 function toggle(control,enabled){
  control.disabled=!enabled;
  control.closest('.form-row').hidden=!enabled;
  if(!enabled){if(control.value)control.dataset.previous=control.value;control.value='';}
  else if(!control.value)control.value=control.dataset.previous||control.options[1]?.value||'';
  control.options[0].disabled=enabled;
 }
 e.inference_mode.disabled=!assisted;
 e.inference_mode.closest('.form-row').hidden=!assisted;
 toggle(e.model_id,local);
 if(e.connection_id)toggle(e.connection_id,api);
 e.confidence_threshold.disabled=mode!=='local_first';
 form.querySelector('.routing-threshold').hidden=e.confidence_threshold.disabled;
 form.querySelector('.routing-info').textContent=({
  parallel:T('Cả hai mô hình xử lý từng bình luận. Bạn có thể ưu tiên duyệt các câu bất đồng.','Both models process every comment. You can review disagreements first.'),
  local_first:T('Chỉ gửi sang LLM khi điểm Local dưới ngưỡng, thiếu điểm hoặc Local gặp lỗi.','Send to the LLM only when the local score is below the threshold, unavailable or the model fails.'),
  manual:T('Mở gán nhãn thủ công cho nguồn đã chọn.','Open manual annotation for this source.'),
  local_only:T('Xử lý trên máy, không gọi LLM.','Run locally without calling the LLM.'),
  llm_only:T('Gửi tất cả bình luận trong phạm vi đã chọn đến LLM.','Send all selected comments to the LLM.')
 })[mode]||'';
 form.querySelector('.context-config').hidden=!api;
 const notice=form.querySelector('[data-api-notice]');
 if(notice)notice.hidden=!api;
 e.use_context.disabled=!api;
 e.context_mode.disabled=!api||!e.use_context.checked;
 e.few_shot.disabled=!api||Boolean(e.human_loop&&!e.human_loop.checked);
}
export function runOptions(form){
 const values=Object.fromEntries(new FormData(form)),e=form.elements;
 const active=!e.use_context.disabled&&e.use_context.checked;
 const fields=active?presets[values.context_mode]:[];
 delete values.context_mode;
 if(e.limit&&!e.limit.disabled){
  values.limit=e.limit.valueAsNumber;
  values.unreviewed_only=e.unreviewed_only.checked;
 }
 if(values.inference_mode==='local_first')values.confidence_threshold=Number(values.confidence_threshold)/100;
 return {...values,llm_first:!values.model_id&&!e.use_context.disabled,model_id:values.model_id||null,
  require_compatible_model:Boolean(values.model_id),use_context:active,context_fields:fields,
  few_shot:!e.few_shot.disabled&&e.few_shot.checked};
}
export function showContext(c){
 if(!c.revealed||!c.api)return '';
 const snap=c.api.context_snapshot;
 const names={video_title:T('Tiêu đề','Title'),channel:T('Kênh','Channel'),video_description:T('Mô tả','Description'),parent_comment:T('Bình luận cha','Parent comment')};
 const actual=Object.keys(names).filter(k=>snap?.[k]);
 const requested=c.run_options?.context_fields||[];
 const missing=requested.filter(k=>!actual.includes(k));
 const details=!c.api.use_context?T('Lượt này tắt ngữ cảnh YouTube.','YouTube context was disabled.'):
  snap==null?T('Bản ghi cũ thiếu ảnh chụp ngữ cảnh.','No context snapshot for this prediction.'):
  actual.map(k=>`<dt>${names[k]}</dt><dd>${esc(snap[k])}</dd>`).join('')+
  (missing.length?`<dt>${T('Thiếu dữ liệu','Missing')}</dt><dd>${esc(missing.map(k=>names[k]||k).join(', '))}</dd>`:'');
 return `<details class="sent-context"><summary>${T('Ngữ cảnh LLM đã nhận','Context sent to the LLM')} · ${c.api.use_context&&snap==null?'?':actual.length} ${T('trường','fields')}</summary>
 <dl>${details}</dl><small>${esc(c.api.prompt_version)} · ${c.api.input_tokens} ${T('token đầu vào','input tokens')}</small></details>`;
}
