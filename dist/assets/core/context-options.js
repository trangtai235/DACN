import {T,select,esc} from './ui.js?v=3d477986e805';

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
 const api=e.connection_id?Boolean(e.connection_id.value):form.dataset.api==='yes';
 e.use_context.disabled=!api;
 e.context_mode.disabled=!api||!e.use_context.checked;
 e.few_shot.disabled=!api||Boolean(e.human_loop&&!e.human_loop.checked);
 if(e.human_loop){
  const none=e.model_id.querySelector('option[value=""]');
  if(none)none.disabled=!e.human_loop.checked;
  if(!e.human_loop.checked&&!e.model_id.value)e.model_id.value=[...e.model_id.options].find(o=>o.value)?.value||'';
 }
}
export function runOptions(form){
 const values=Object.fromEntries(new FormData(form)),e=form.elements;
 const active=!e.use_context.disabled&&e.use_context.checked;
 const fields=active?presets[values.context_mode]:[];
 delete values.context_mode;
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
