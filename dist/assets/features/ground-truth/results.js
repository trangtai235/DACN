import {esc,T,panel,btn,pct,select} from '../../core/ui.js?v=3ed830cee01e';

const title=key=>key==='Local'?key:'LLM '+key;
const label=(labels,key)=>labels.find(l=>l.key===key)?.name||key||'—';
const outcomes=()=>({both_right:T('Cả hai đúng','Both correct'),both_wrong:T('Cả hai sai','Both wrong'),
 fixed:T('A sai, B đúng','A wrong, B correct'),harmed:T('A đúng, B sai','A correct, B wrong')});
function table(headers,rows){
 return `<div class="table-wrap"><table><thead><tr>${headers.map(v=>`<th scope="col">${esc(v)}</th>`).join('')}</tr></thead>
 <tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const tiles=rows=>`<div class="gt-tiles">${rows.map(([k,n])=>`<div><small>${esc(k)}</small><strong>${esc(n)}</strong></div>`).join('')}</div>`;
const delta=n=>Number.isFinite(n)?((n>0?'+':'')+(n*100).toFixed(2)+T(' điểm %',' pp')):'—';
function compare(ab){
 if(!ab)return '';
 if(!ab.n)return panel(T('Đối chiếu A/B','A/B comparison'),T('Chưa có cặp dự đoán hợp lệ.','No matching predictions.'));
 const byArm=arm=>{
  const v=ab[arm];
  return [title(arm),v.metrics.correct+'/'+ab.n,pct(v.metrics.accuracy),pct(v.metrics.macro_f1),v.input,v.output,v.usd==null?'—':v.usd.toFixed(6)];
 };
 return panel(T('So sánh LLM A và B','LLM A vs B')+' · '+ab.n+' '+T('cặp','pairs'),
  `<p>${ab.parent_only?T('A không có câu cha. B có thêm câu cha. Một lượt chạy trên một nguồn chỉ cho thấy kết quả của tập này.','B adds the parent comment. Results only describe this sample.'):
   T('Chỉ so sánh mô tả. Chưa xác nhận A và B chỉ khác nhau ở câu cha.','Descriptive comparison only. A parent-only change could not be verified.')}</p>
   ${tiles(Object.entries(outcomes()).map(([k,t])=>[t,ab[k]]))}
   ${table([T('Nhánh','Arm'),T('Đúng','Correct'),'Accuracy','Macro-F1','Tokens in','Tokens out',T('Ước tính USD','Est. USD')],[byArm('A'),byArm('B')])}
   <p>Δ Accuracy <b>${delta(ab.delta_accuracy)}</b> · Δ Macro-F1 <b>${delta(ab.delta_macro_f1)}</b></p>
   <small>${T('Dấu — ở cột chi phí nghĩa là thiếu thông tin giá. Số cặp A/B có thể khác số mẫu chung khi thiếu dự đoán Local.','A dash indicates unavailable pricing. Paired totals may exceed the common sample if Local is missing.')}</small>`);
}
function matrix(key,m,labels,keys){
 const names=keys.map(k=>label(labels,k));
 const rows=m.confusion_matrix.map((row,i)=>[esc(names[i]),...row.map((value,j)=>
  btn(String(value),'ground-truth:filter','sm '+(i===j?'gt-hit':''),'',`data-filter="cell:${key}:${i}:${j}" aria-label="${esc(title(key)+' · '+names[i]+' → '+names[j]+' · '+value)}"`))]);
 const tox=keys.indexOf('TOXIC');
 const errors=tox<0?'':`<p>${T('Báo nhầm độc hại','False positives')} <b>${m.confusion_matrix.reduce((sum,row,i)=>sum+(i===tox?0:row[tox]),0)}</b>
  · ${T('Bỏ sót độc hại','False negatives')} <b>${m.confusion_matrix[tox].reduce((sum,n,i)=>sum+(i===tox?0:n),0)}</b></p>`;
 return `<details><summary>${title(key)} · ${T('Ma trận nhầm lẫn','Confusion matrix')}</summary>
  <p>${T('Hàng là nhãn tham chiếu, cột là dự đoán. Bấm số đếm để xem từng câu.','Rows are references, columns are predictions. Select a count to inspect comments.')}</p>
  ${table([T('Tham chiếu ↓','Truth ↓'),...names],rows)}${errors}
  ${table([T('Nhãn','Label'),'Precision','Recall','F1'],keys.map((k,i)=>{
   const v=m.per_class[k];return [esc(names[i]),pct(v.precision),pct(v.recall),pct(v['f1-score'])];
  }))}</details>`;
}
function modelScores(r,labels){
 const rows=Object.entries(r.scores).map(([key,v])=>{
  const m=v.metrics;
  return [`<b>${title(key)}</b><small>${esc(v.models.join(', '))} ${v.runs.map(id=>'#'+id).join(' ')}</small>`,
   v.valid+'/'+r.n,v.missing,m?.correct??'—',m?.wrong??'—',pct(m?.accuracy),pct(m?.precision),pct(m?.recall),pct(m?.macro_f1)];
 });
 return panel(T('Đánh giá trên cùng bình luận','Matched model results')+' · '+r.common+'/'+r.n,
  `<p>${T('Chỉ tính điểm khi đủ dự đoán cho cùng mã câu và nội dung. Mẫu thiếu, bị lỗi hoặc đã thay đổi được tách riêng.','Only items matching all selected predictions by ID and content are scored. Missing, failed or changed items are excluded.')}</p>
   ${table([T('Mô hình','Model'),T('Hợp lệ','Valid'),T('Thiếu','Missing'),T('Đúng','Correct'),T('Sai','Wrong'),'Accuracy','Precision¹','Recall¹','Macro-F1'],rows)}
   ${r.common?`<small>${T('¹ Trung bình các lớp. Accuracy là tỷ lệ đúng. Mở từng ma trận để xem Precision, Recall và F1 riêng cho nhãn Độc hại.','¹ Macro averages. Accuracy is the share correct. Expand a matrix for per-label scores.')}</small>
   <div class="gt-bars">${Object.entries(r.scores).map(([key,v])=>`<div><b>${title(key)}</b><progress aria-label="${title(key)} Accuracy" max="1" value="${v.metrics.accuracy}"></progress><strong>${pct(v.metrics.accuracy)}</strong></div>`).join('')}</div>
   ${Object.entries(r.scores).map(([key,v])=>matrix(key,v.metrics,labels,r.keys)).join('')}`:
   `<p class="info-banner">${T('Không có mẫu chung để tính điểm. Kiểm tra lượt hoặc chọn một lượt khác.','No matched samples. Check the selected runs.')}</p>`}`);
}
function detailRows(r,labels,filter){
 const [kind,arm,i,j]=filter.split(':');
 const rows=r.details.filter(row=>{
  if(kind==='cell')return row.included&&row.truth===r.keys[i]&&row.predictions[arm]===r.keys[j];
  if(kind==='missing')return !row.included;
  if(kind==='wrong')return Object.values(row.predictions).some(k=>k&&k!==row.truth);
  if(kind==='ab')return row.outcome===arm;
  if(kind==='local'||kind==='api'||kind==='both'||kind==='neither'){
   const local=row.predictions.Local,api=row.predictions.A||row.predictions.B;
   if(!local||!api)return false;
   return (local===row.truth?(api===row.truth?'both':'local'):(api===row.truth?'api':'neither'))===kind;
  }
  return true;
 });
 const description=kind==='cell'?title(arm)+' · '+label(labels,r.keys[i])+' → '+label(labels,r.keys[j]):'';
 const headers=['ID',T('Bình luận','Comment'),T('Tham chiếu','Reference'),...Object.keys(r.scores).map(title)];
 const data=rows.map(row=>['#'+row.id,
  `<details><summary>${esc(row.text)}</summary><small>${T('Câu cha','Parent')} · ${esc(row.context||'—')}</small>
   <p>${[row.vote_a,row.vote_b,row.decision].filter(v=>v.label).map(v=>esc('#'+v.user+' · '+label(labels,v.label)+' · '+v.note)).join('<br>')}</p></details>`,
  esc(label(labels,row.truth)),...Object.values(row.predictions).map(k=>k?`<span class="${k===row.truth?'gt-right':'gt-wrong'}">${k===row.truth?'✓':'✗'} ${esc(label(labels,k))}</span>`:'—')]);
 return `<p>${description?esc(description)+' · ':''}${rows.length}/${r.n} ${T('bình luận','comments')}</p>${table(headers,data)}`;
}
export function filterRows(r,labels,filter){
 const box=document.querySelector('#gt-rows');
 box.innerHTML=detailRows(r,labels,filter);
 if(filter.startsWith('cell:')){
  const select=document.querySelector('[name="gt-filter"]');
  select.querySelector('[data-cell]')?.remove();
  const option=new Option(T('Theo ô ma trận','Matrix cell'),filter,true,true);
  option.dataset.cell='1';select.add(option);select.value=filter;
  box.scrollIntoView({block:'start'});
 }
}
export function judgeNotice(){
 return `<div class="gt-caution" data-judge-notice>${T(
  'Hai người chấm độc lập. Người phân xử đã xem gợi ý AI hoặc nhãn cũ trước khi được phân công. Điều này có thể ảnh hưởng đến nhãn cuối cùng. Độ đồng thuận chỉ tính trên hai phiếu ban đầu.',
  'The two readers rated independently. The adjudicator previously saw predictions or labels, which may bias the final labels. Agreement uses only the two original votes.'
 )}</div>`;
}
export function reportPanel(r,labels){
 const choices=[['all',T('Tất cả bình luận','All items')],['wrong',T('Có dự đoán sai','Any incorrect')],['missing',T('Thiếu dự đoán','Missing predictions')]];
 if(r.scores.Local&&(r.scores.A||r.scores.B)){
  const api=r.scores.A?'LLM A':'LLM B';
  choices.push(['both','Local + '+api+T(' cùng đúng',' both correct')],['neither','Local + '+api+T(' cùng sai',' both wrong')],
   ['local',T('Local đúng, ','Local correct, ')+api+T(' sai',' wrong')],['api',T('Local sai, ','Local wrong, ')+api+T(' đúng',' correct')]);
 }
 if(r.ab)choices.push(...Object.entries(outcomes()).map(([k,v])=>['ab:'+k,v]));
 return `<div id="gt-results" class="gt-row"><h2>${T('Kết quả đánh giá','Evaluation results')}</h2>
  ${btn(T('Xuất Excel · 7 trang','Excel · 7 sheets'),'ground-truth:export','primary','download')}</div>
  ${r.judge_prior_exposure?judgeNotice():''}
  ${modelScores(r,labels)}${compare(r.ab)}
  ${panel(T('Đối chiếu từng câu','Inspect comments'),select('gt-filter',T('Lọc kết quả','Filter'),choices,'all')+`<div id="gt-rows">${detailRows(r,labels,'all')}</div>`)}`;
}
