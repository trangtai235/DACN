import {state,DEMO} from '../../core/state.js?v=51ceb0af1047';
import {api,projectQuery} from '../../core/api.js?v=51ceb0af1047';
import {T,esc,heading,btn,panel,select,num,pct,download} from '../../core/ui.js?v=51ceb0af1047';
import {contextLabel} from '../../core/context-options.js?v=51ceb0af1047';
import {annotationSourceId,changeSourceScope,sourceQuery,sourceScopeBar} from '../../core/annotation-scope.js?v=51ceb0af1047';
import {readDraft,clearDraft} from '../../core/workspace-drafts.js?v=51ceb0af1047';

let runs=[],result=null,blind=false;
export async function load(){
 runs=[];result=null;blind=false;
 const requested=readDraft('measure-run');
 clearDraft('measure-run');
 if(DEMO||!state.workspace.project.can_manage)return;
 const data=await api('studio/collaboration'+projectQuery()+sourceQuery());
 blind=Boolean(data.blind);
 runs=(data.runs||[]).filter(r=>r.api_job);
 if(!blind&&requested&&requested.source===annotationSourceId()){
  const selected=runs.find(r=>String(r.id)===String(requested.id));
  if(!selected)throw new Error(T('Không tìm thấy lượt vừa duyệt trong nguồn đã chọn.','Reviewed run not found in the selected source.'));
  result=await fetchReport(selected.id);
 }
}
const fetchReport=ids=>api(`studio/collaboration/report?project=${state.workspace.project.id}&runs=${ids}&bootstrap=1${sourceQuery()}`);
const note=t=>`<p class="flow-note">${t}</p>`;
const points=n=>Number.isFinite(n)?(n>0?'+':'')+(n*100).toLocaleString(state.language==='vi'?'vi-VN':'en-US',{maximumFractionDigits:2})+T(' đ.%',' pp'):'—';
const cells=items=>`<div class="study-counts">${items.map(([k,v])=>`<div><small>${k}</small><b>${v==null?'—':esc(v)}</b></div>`).join('')}</div>`;
function table(headers,rows){
 return `<div class="table-wrap"><table><thead><tr>${headers.map(v=>`<th scope="col">${esc(v)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${esc(v??'—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function scoreView(scores,a,b){
 if(!scores)return note(T('Chưa có cặp đủ nhãn tham chiếu. Chỉ đọc số lượt đổi nhãn, chưa thể kết luận đúng sai.','No pairs with reference labels. Changes alone cannot establish improvement.'));
 const ci=scores.delta_macro_f1_95;
 return table([T('Chỉ số','Metric')+' (n = '+scores.n+')',a,b,T('Chênh lệch','Change')],[
  ['Macro-F1',pct(scores.a.macro_f1),pct(scores.b.macro_f1),points(scores.delta_macro_f1)],
  [T('Độ chính xác','Accuracy'),pct(scores.a.accuracy),pct(scores.b.accuracy),points(scores.delta_accuracy)]
 ])+(ci?note(T('Khoảng bootstrap 95% cho chênh lệch Macro-F1','95% bootstrap interval for Macro-F1 difference')+` · ${points(ci.low)} → ${points(ci.high)} · ${ci.clusters} ${T('cụm video/nguồn, 1.000 lần lấy mẫu','video/source clusters, 1,000 resamples')}`):'');
}
const outcomes=x=>[[T('Sửa đúng','Fixed'),x.fixed],[T('Làm sai','Harmed'),x.harmed],[T('Cải thiện ròng','Net fixes'),x.net_gain]];
function review(x){
 return panel(T('Trước và sau khi người duyệt kiểm tra','Before and after review')+' · #'+x.run_id,
 cells([[T('Đã duyệt','Reviewed'),x.reviewed_n],[T('Giữ nhãn','Kept'),x.kept],[T('Đổi nhãn','Changed'),x.changed],...outcomes(x)])+
 (x.reviewed_n?scoreView(x.before_after,'LLM',T('Người duyệt','Reviewer')):
  note(T('Chưa có lượt xác nhận sau khi xem gợi ý LLM.','No confirmed reviews after viewing the LLM prediction.')))+
 note(T('Mỗi bình luận lấy quyết định có ID nhỏ nhất trong các bản đã xác nhận và đã xem đúng gợi ý LLM trước khi lưu. Nhãn người duyệt có thể khác nhãn tham chiếu.','Each comment uses the lowest-ID confirmed decision that saw this prediction before saving. Reviews are distinct from reference labels.'))+
 (x.sample_changes.length?`<details><summary>${T('Xem nhãn đã sửa','Show edited labels')}</summary>${table(['ID',T('Bình luận','Comment'),'LLM',T('Người duyệt','Reviewer')],x.sample_changes.map(r=>[r.comment_id,r.text,r.api_label,r.review_label]))}</details>`:''));
}
function compare(x){
 const a=x.context_config_a,b=x.context_config_b;
 const confounded=x.same_api_config!==true||x.model_versions_a.length!==1||x.model_versions_b.length!==1||
  x.model_versions_a[0]!==x.model_versions_b[0]||a.few_shot!==false||b.few_shot!==false||
  a.use_context!==false||b.use_context!==true||!b.context_fields?.length;
 const groups=['sent','requested_missing','not_requested','unknown'];
 const names=[T('Đã gửi','Sent'),T('Thiếu dữ liệu','Requested but missing'),T('Không yêu cầu','Not requested'),T('Không rõ','Unknown')];
 return panel(T('Tác động của ngữ cảnh','Context comparison')+` · #${x.run_id_a} → #${x.run_id_b}`,
 note(`A · ${esc(contextLabel(a))} &nbsp; → &nbsp; B · ${esc(contextLabel(b))}`)+
 (confounded?`<p class="info-banner">${T('Chỉ so sánh mô tả. Hãy dùng cùng cấu hình API, cùng model, tắt ví dụ và chọn A không ngữ cảnh, B có ngữ cảnh.','Descriptive comparison only. Use one API configuration and model, disable examples, switch context off for A and on for B.')}</p>`:'')+
 cells([[T('Cặp hợp lệ','Valid pairs'),x.common_valid_n],[T('Có tham chiếu','Scored'),x.scored_n],[T('Đổi nhãn','Changed'),x.changed_count],...outcomes(x)])+
 scoreView(x.api_paired_scores,'A','B')+
 (x.api_paired_scores&&!x.api_paired_scores.delta_macro_f1_95?note(T('Chưa đủ 5 cụm nguồn và 20 mẫu có tham chiếu để ước lượng khoảng bootstrap.','Bootstrap requires at least five source clusters and 20 scored examples.')):'')+
 note(`${T('Token đầu vào trên các cặp hợp lệ','Input tokens on valid pairs')} · A ${num(x.input_tokens_a)} → B ${num(x.input_tokens_b)}${x.input_token_delta_pct==null?'':' ('+pct(x.input_token_delta_pct/100)+')'}`)+
 `<details open><summary>${T('Bình luận cha trong lượt B','Parent comment in B')}</summary>${table([T('Trạng thái','Status'),T('Cặp','Pairs'),T('Đã chấm','Scored'),T('Sửa đúng','Fixed'),T('Làm sai','Harmed')],groups.map((key,i)=>{const g=x.candidate_parent_comment[key];return [names[i],g.common_valid_n,g.scored_n,g.fixed,g.harmed];}))}</details>`+
 (x.sample_changes.length?`<details><summary>${T('Bình luận đổi nhãn giữa A và B','Predictions that changed')}</summary>${table(['ID',T('Bình luận','Comment'),'A','B',T('Tham chiếu','Reference')],x.sample_changes.map(r=>[r.comment_id,r.text,r.baseline_label,r.candidate_label,r.reference_label]))}</details>`:''));
}
export function render(){
 const head=heading(T('Đo hiệu quả','Measure impact'),T('Tách ảnh hưởng của ngữ cảnh khỏi thay đổi do người duyệt.','Separate the effect of context from human edits.'),`<a class="btn" href="#evaluation">${T('Đánh giá mô hình','Model evaluation')}</a>`)+sourceScopeBar('context-study');
 if(!state.workspace.project.can_manage||blind)return head+note(T('Chỉ quản lý đã hoàn thành lượt chấm độc lập mới xem được kết quả.','Available to managers with no active blind session.'));
 const referenceForm=DEMO?'':`<details class="panel reference-form"><summary>${T('Nhập nhãn tham chiếu trước khi chạy AI','Import reference labels before AI runs')}</summary>
  <form data-submit="context-study:references">
  ${note(T('CSV UTF-8 tối đa 5 MB, hai cột id,label. Lấy ID bình luận trong Dữ liệu. Chỉ nhập mẫu chưa chạy AI, nhãn mới sẽ thay thế tham chiếu cũ của cùng ID.','UTF-8 CSV up to 5 MB with id,label columns. Use comment IDs from Data before running AI. Existing references for these IDs will be replaced.'))}
  ${note(T('Mã nhãn đang dùng','Active label keys')+' · '+state.workspace.labels.filter(l=>l.enabled!==false).map(l=>esc(l.key)).join(', '))}
  <input type="file" name="file" accept=".csv,text/csv" required aria-label="CSV">
  <button class="btn" type="submit">${T('Nhập CSV tham chiếu','Import reference CSV')}</button>
  <div class="form-error-slot" role="status"></div></form></details>`;
 const help=panel(T('Cách đo trên cùng dữ liệu','Compare the same data'),`<ol class="study-help">
 <li>${T('Chuẩn bị nhãn tham chiếu độc lập cho các bình luận cần đánh giá.','Prepare independent reference labels for evaluation.')}</li>
 <li>${T('Tạo hai lượt HITL với cùng nguồn, mô hình, bộ nhãn và tắt ví dụ. Chỉ bật ngữ cảnh ở lượt B.','Create two HITL runs with the same data, model and labels. Disable examples and enable context only in B.')}</li>
 <li>${T('Kiểm tra nhãn sơ bộ. Chọn một lượt để đo phần người duyệt hoặc hai lượt để đối chiếu A/B.','Review preliminary labels. Select one run to measure reviewer edits or two for A/B comparison.')}</li></ol>
 <a class="btn" href="#human-review">${T('Đến duyệt nhãn','Open reviews')}</a>`);
 if(!runs.length)return head+referenceForm+note(DEMO?T('Chạy bản Django để xem kết quả thực.','Use Django for live results.'):T('Chưa có lượt HITL sử dụng API trong 30 lượt gần nhất.','No API-assisted reviews in the last 30 runs.'))+help;
 const choices=runs.map(r=>{
  const source=state.workspace.sources.find(s=>s.id===r.options.source_id);
  const origin=!annotationSourceId()&&source?' · '+source.name:'';
  return [r.id,`#${r.id} · ${contextLabel(r.options)} · ${r.count} ${T('mẫu','items')}${r.options.few_shot?' + few-shot':''}${origin}`];
 });
 const a=runs.find(r=>r.options.use_context===false&&!r.options.few_shot)||runs[0];
 const b=!a.options.use_context&&runs.find(r=>r.id!==a.id&&r.schema_id===a.schema_id&&r.options.use_context&&
  !r.options.few_shot&&(annotationSourceId()||r.options.source_id===a.options.source_id));
 const selected=result?.review_impact.map(x=>x.run_id)??[a.id,b?.id];
 return head+referenceForm+`<section class="panel study-form"><form data-submit="context-study:compare">
 <div class="form-columns">${select('a',T('Lượt A','Run A'),choices,selected[0])}${select('b',T('Lượt B (tùy chọn)','Run B (optional)'),[['',T('Chỉ xem lượt A','Only review A')],...choices],selected[1]||'')}</div>
 <div class="form-error-slot" role="alert"></div><div class="study-form-actions"><button class="btn primary" type="submit">${T('Xem kết quả','Show results')}</button></div></form></section>
 <div id="study-results" class="study-results" aria-live="polite">${result?renderResults(result):help}</div>`;
}
export function change(e){
 if(e.target.id==='annotation-source-scope')return changeSourceScope(e);
 if(e.target.closest('.study-form')){result=null;document.querySelector('#study-results').replaceChildren();}
}
export async function submit(name,form){
 if(name==='references'){
  const payload=new FormData(form);
  payload.set('project',state.workspace.project.id);
  if(annotationSourceId())payload.set('source',annotationSourceId());
  const info=await api('references',payload);
  form.reset();
  form.querySelector('.form-error-slot').textContent=T('Số nhãn đã nhập','Imported labels')+' · '+num(info.imported);
  return;
 }
 if(name!=='compare')return;
 const {a,b}=Object.fromEntries(new FormData(form));
 const out=document.querySelector('#study-results');
 result=null;out.textContent='';form.querySelector('.form-error-slot').replaceChildren();
 if(a===b)throw new Error(T('Chọn hai lượt khác nhau.','Choose two distinct runs.'));
 const ids=[a,b].filter(Boolean).join(',');
 out.textContent=T('Đang ghép các bình luận trùng ID và nội dung…','Matching comment IDs and content…');
 try{
  const data=await fetchReport(ids);
  if(!out.isConnected||form.elements.a.value!==a||form.elements.b.value!==b)return;
  result=data;
  out.innerHTML=renderResults(data);
 }catch(error){out.replaceChildren();throw error;}
}
function renderResults(data){
  const pair=data.pairwise_api_comparison[0];
  const coverage=data.conditions.filter(c=>c.branch==='api').map(c=>[
   '#'+c.run_id,c.population,c.valid,pct(c.coverage),c.not_needed||0,
   c.errors.filter(e=>['error','interrupted'].includes(e.state)).length
  ]);
  return `<div class="flow-title"><b>${data.demo?T('Dữ liệu minh họa','Demo data'):T('Kết quả theo lượt','Run results')}</b>${btn(T('Tải JSON','Download JSON'),'context-study:download','sm','download')}</div>`+
   table([T('Lượt','Run'),T('Số mẫu','Items'),T('LLM hợp lệ','Valid LLM results'),T('Độ bao phủ','Coverage'),T('Miễn gọi LLM','LLM not needed'),T('Lỗi / gián đoạn','Failed / interrupted')],coverage)+
   (data.conditions.some(c=>c.inference_mode==='local_first')?note(T('Có lượt chạy Local trước. Các chỉ số LLM chỉ tính trên câu có kết quả LLM, có thể tập trung vào các câu khó.','Local-first routing is present. LLM metrics only include comments with LLM results and may overrepresent difficult examples.')):'')+
   (pair?.common_valid_n?compare(pair):coverage.length>1?note(T('Hai lượt chưa có dự đoán API hợp lệ trên cùng bình luận và nội dung.','No matching comments with valid API predictions in both runs.')):'')+
   data.review_impact.map(review).join('');
}
export function action(name){
 if(name==='download'&&result)download(JSON.stringify(result,null,2),'annotaflow-context-hitl.json');
}
