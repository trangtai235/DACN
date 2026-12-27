import {state,DEMO,T} from '../../core/state.js?v=5b7b5bd78bec';
import {api,exportFile,projectQuery} from '../../core/api.js?v=5b7b5bd78bec';
import {esc,btn,heading,panel,select,field,modal,closeModal,formEnd,toast,pct} from '../../core/ui.js?v=5b7b5bd78bec';
import {repaint,refresh} from '../../core/events.js?v=5b7b5bd78bec';
import {reportPanel,filterRows} from './results.js?v=5b7b5bd78bec';

const root='studio/ground-truth';
let catalog,selected,project,user,detail,result,query='',confirmed=false;
const button=(label,action,kind='',ico='',attr='')=>btn(label,'ground-truth:'+action,kind,ico,attr);
const member=id=>state.workspace.members.find(m=>m.id===id)?.name||'#'+id;
const roles=()=>({reader_a:T('Người chấm 1','Reader 1'),reader_b:T('Người chấm 2','Reader 2'),judge:T('Người phân xử','Adjudicator')});
const status=s=>({draft:T('Chờ phân công','Draft'),active:T('Đang chấm','Active'),locked:T('Đã khóa','Locked'),cancelled:T('Đã hủy','Cancelled')})[s];
const footer=label=>`<div class="form-error-slot" role="alert"></div><button type="submit" class="btn primary">${label}</button>`;
const path=()=>root+'/'+selected;
const resultsPath=()=>path()+'/results'+projectQuery()+'&runs='+encodeURIComponent(query);

export async function load(){
 if(DEMO)return;
 if(project!==state.workspace.project.id||user!==state.workspace.user.id){
  project=state.workspace.project.id;user=state.workspace.user.id;selected=null;confirmed=false;
 }
 catalog=await api(root+projectQuery());
 if(!catalog.sets.some(d=>d.id===selected)){
  selected=(catalog.sets.find(d=>d.status==='active'&&d.role)||catalog.sets[0])?.id;
  confirmed=false;
 }
 await readSet();
}
async function readSet(){
 const id=selected,scope=project;
 result=null;query='';
 detail=null;
 if(!selected)return;
 const d=await api(path()+projectQuery());
 if(id!==selected||scope!==project)return;
 detail=d;
 if(d.archive&&d.can_measure){
  const saved=await api(resultsPath());
  if(detail===d)result=saved;
 }
}
function steps(d){
 const p=d?.progress;
 const step=!d?0:d.status==='draft'?1:d.status==='locked'?4:p.reader_a===d.total&&p.reader_b===d.total?3:2;
 return `<ol class="gt-steps">${[T('Chọn dữ liệu','Sample'),T('Phân công','Assign'),T('Chấm độc lập','Rate'),T('Phân xử & khóa','Resolve & lock'),T('Đánh giá','Evaluate')].map((t,i)=>
  `<li class="${i<step?'done':''}" ${i===step?'aria-current="step"':''}><b>${i<step?'✓':i+1}</b>${t}</li>`).join('')}</ol>`;
}
function creation(archive){
 const sources=state.workspace.sources.filter(s=>s.count).map(s=>[s.id,s.name+' · '+s.count]);
 const body=archive?
  `<p>${T('Dùng bản lưu của lượt gốc và 44 dự đoán trong Minh_chung_AnnotaFlow.zip hoặc doi_chieu_ab.jsonl. Hệ thống chỉ đọc dữ liệu đã lưu.','Use the original run and the 44 saved predictions in the evidence ZIP or JSONL file.')}</p>
   ${field('run',T('Mã lượt gốc','Original run ID'),19,'number','min="1" required')}
   ${field('archive',T('Tệp minh chứng','Evidence file'),'','file','accept=".zip,.jsonl" required')}`:
  `${select('source',T('Nguồn dữ liệu','Source'),[['',T('Chọn nguồn','Choose source')],...sources],'','required')}
   ${field('size',T('Số câu lấy ngẫu nhiên · để trống để lấy tất cả','Random sample size · leave blank for all'),'','number','min="1" max="2000"')}
   <small>${T('Tối đa 2.000 câu. Nên chọn nguồn mới trước khi chạy mô hình.','Up to 2,000 comments. Prefer new data before running models.')}</small>`;
 modal(archive?T('Dùng lại 22 lời đáp','Use 22 saved replies'):T('Tạo bộ nhãn tham chiếu','Create reference set'),
  `<form data-submit="ground-truth:create"><input type="hidden" name="mode" value="${archive?'archive':'source'}">
   ${field('name',T('Tên bộ đánh giá','Set name'),archive?T('22 lời đáp YouTube · A/B','22 YouTube replies · A/B'):'','text','required maxlength="160"')}
   ${body}<p>${T('Bộ nháp giữ riêng dữ liệu khỏi các lần tạo ví dụ và tập huấn luyện từ phản hồi sau này.','Drafts reserve samples from future retrieval and feedback training.')}</p>
   ${formEnd(T('Lưu bộ nháp','Save draft'))}</form>`);
}
function assign(d){
 const people=state.workspace.members.filter(m=>!d.seen.includes(m.id));
 const seen=d.seen.map(id=>esc(member(id))).join(', ');
 const options=[['',T('Chọn thành viên','Choose member')],...people.map(m=>[m.id,m.name+' · @'+m.username])];
 return panel(T('Phân công ba người khác nhau','Assign three different people'),
  `<p>${T('Hai người chấm cùng các câu theo một hướng dẫn. Người thứ ba xử lý bất đồng và kiểm tra ngẫu nhiên 10% số câu đồng thuận, làm tròn lên. Ba tài khoản tạm ẩn gợi ý AI trong dự án đến khi khóa hoặc hủy bộ.','Two readers use the same guidelines. A third person resolves conflicts and checks 10% of agreements, rounded up. AI suggestions are hidden until the set is locked or cancelled.')}</p>
   ${seen?`<p class="info-banner">${T('Đã xem gợi ý hoặc nhãn trước đó','Prior exposure')} · ${seen}</p>`:''}
   ${people.length<3?`<p class="info-banner">${T('Số thành viên có thể phân công','Eligible members')} · ${people.length}/3. <a href="#members">${T('Quản lý thành viên','Manage members')}</a></p>`:
     `<form data-submit="ground-truth:assign"><div class="gt-grid">${Object.entries(roles()).map(([id,title])=>select(id,title,options,'','required')).join('')}</div>
      ${footer(T('Bắt đầu chấm độc lập','Begin independent review'))}</form>`}`);
}
function task(d){
 const item=d.item,judge=d.role==='judge';
 if(!item)return '';
 return panel(roles()[d.role]+' · #'+item.code,`<form data-submit="ground-truth:vote">
  <input type="hidden" name="item" value="${item.id}">
  <details><summary>${T('Hướng dẫn và định nghĩa nhãn','Label guidelines')}</summary><p>${esc(d.guidelines)}</p>
   ${d.labels.map(l=>`<p><b>${esc(l.name)}</b> · ${esc(l.description)} ${esc(l.exclusions||'')}</p>`).join('')}</details>
  ${item.context?`<div class="gt-context"><small>${T('Bình luận cha','Parent comment')}</small><p>${esc(item.context)}</p></div>`:''}
  <p class="gt-text">${esc(item.text)}</p>
  <fieldset class="gt-choices"><legend>${T('Chỉ chấm bình luận đang xét','Rate the target comment only')}</legend>
   ${d.labels.map(l=>`<label><input type="radio" name="label" value="${esc(l.key)}" required> ${esc(l.name)}</label>`).join('')}</fieldset>
  <div class="form-row"><label for="gt-note">${judge?T('Căn cứ quyết định (bắt buộc)','Reason (required)'):T('Ghi chú khi phân vân','Optional note')}</label>
   <textarea id="gt-note" name="note" maxlength="2000" rows="2" ${judge?'required':''}></textarea></div>
  <label class="gt-confirm"><input type="checkbox" name="independent" required ${confirmed?'checked':''}> ${T('Tôi chưa xem dự đoán hoặc nhãn cũ của các câu trong bộ này.','I have not seen predictions or prior labels for these items.')}</label>
  ${footer(T('Nộp và chuyển câu · không sửa lại','Submit and continue · final'))}</form>`);
}
function progress(d){
 const p=d.progress,a=d.agreement;
 const meter=role=>`<div><b>${roles()[role]}</b>${d.roles?`<small>${esc(member(d.roles[role]))}</small>`:''}
 <strong>${p[role]} / ${d.total}</strong><progress aria-label="${roles()[role]}" value="${p[role]}" max="${d.total}"></progress></div>`;
 return panel(T('Tiến độ chấm độc lập','Independent review'),
 `<div class="gt-grid">${meter('reader_a')}${meter('reader_b')}
  <div><b>${roles().judge}</b>${d.roles?`<small>${esc(member(d.roles.judge))}</small>`:''}
   <strong>${p.remaining==null?T('Chờ hai phiếu','Awaiting readers'):p.judge+' / '+(p.judge+p.remaining)}</strong></div></div>
  ${a?`<h3>${T('Đồng thuận trước phân xử','Agreement before adjudication')}</h3>
   <p>${a.same}/${a.n} · <b>${pct(a.agreement)}</b> · Cohen’s κ <b>${a.kappa==null?T('không xác định','undefined'):a.kappa.toFixed(3)}</b></p>
   <p>${a.different} ${T('câu bất đồng','disagreements')} · ${p.checks} ${T('câu kiểm tra ngẫu nhiên','spot checks')} · ${p.remaining} ${T('câu chờ xử lý','pending')}</p>
   <small>${T('Kappa điều chỉnh phần trùng hợp do ngẫu nhiên. Đồng thuận cao chưa bảo đảm cả hai cùng đúng.','Kappa adjusts for chance. High agreement does not guarantee correctness.')}</small>`:''}
  ${d.status==='active'&&!d.item?`<p class="flow-note">${p.resolved===d.total?T('Đã đủ nhãn. Quản lý có thể khóa bộ để đánh giá.','All labels ready. Ask the manager to lock the set.'):T('Chưa có câu cần bạn chấm. Bấm cập nhật để xem tiến độ mới.','No pending item for you. Refresh to check progress.')}</p>`:''}
  ${catalog.manage&&d.status==='active'&&p.resolved===d.total?button(T('Khóa bộ nhãn','Lock labels'),'lock','primary','check'):''}`);
}
function measure(d){
 if(!catalog.manage)return '';
 if(!d.can_measure)return `<p class="info-banner">${T('Hoàn tất phiên chấm độc lập đang mở để xem kết quả.','Finish open blind tasks before viewing results.')}</p>`;
 if(d.archive)return '';
 const choices=d.runs.map(r=>[r.id,'#'+r.id+' · '+[r.local?'Local':'',r.api?'LLM':'',...(r.fields||[])].filter(Boolean).join(' · ')]);
 return panel(T('Đối chiếu dự đoán đã lưu','Evaluate saved predictions'),choices.length?
  `<form data-submit="ground-truth:compare"><div class="form-columns">
   ${select('a',T('Lượt A','Run A'),choices,query.split(',')[0])}
   ${select('b',T('Lượt B · tùy chọn','Run B · optional'),[['',T('Không chọn','None')],...choices],query.split(',')[1]||'')}</div>
   <p>${T('Chọn cùng mô hình LLM cho A và B, chỉ thêm câu cha ở B. Local lấy từ lượt đầu có nhánh này. Không gọi lại API.','Use the same LLM and add only the parent to B. Local comes from the first run with that branch. No new API calls.')}</p>
   ${footer(T('Tính kết quả','Evaluate'))}</form>`:
  `<p>${T('Chưa có lượt cùng mã bình luận và bộ nhãn. Hãy tạo lượt trên nguồn đã chọn.','No runs with matching IDs and schema yet.')}</p><a class="btn" href="#annotation">${T('Gán nhãn sơ bộ','Auto labelling')}</a>`);
}
export function render(){
 const title=T('Nhãn tham chiếu','Ground truth');
 if(DEMO)return heading(title,T('Mở ứng dụng Django để chấm bằng các tài khoản riêng.','Use the Django app with separate accounts.'));
 const d=detail;
 const actions=catalog.manage?button(T('Dùng 22 câu A/B','Use 22 A/B items'),'archive')+button(T('Tạo bộ nhãn','New set'),'create','primary','plus'):'';
 const header=heading(title,T('Chấm độc lập, chốt nhãn và đo độ chính xác trên cùng dữ liệu.','Collect independent votes, lock labels and evaluate on matched examples.'),actions);
 const picker=d?`<div class="gt-picker">${select('gt-set',T('Bộ đánh giá','Evaluation set'),catalog.sets.map(s=>[s.id,`#${s.id} · ${s.name} · v${s.version} · ${status(s.status)}`]),d.id)}
  ${button(T('Cập nhật','Refresh'),'refresh','','refresh')}</div>`:'';
 if(!d)return header+steps(null)+panel(T('Chưa có bộ đánh giá','No evaluation sets'),catalog.manage?
  T('Chọn Tạo bộ nhãn cho một nguồn mới hoặc Dùng 22 câu A/B để nhập file minh chứng của nhóm.','Create a set from a source or use the existing 22-pair study.'):
  T('Quản lý sẽ phân công bộ cần chấm cho bạn.','Your manager will assign a set.'));
 const cancel=catalog.manage&&['draft','active'].includes(d.status)?button(T('Hủy bộ','Cancel set'),'cancel','sm danger'):'';
 const version=catalog.manage&&d.status==='locked'&&!d.next_version?button(T('Tạo phiên bản mới','New version'),'version','sm','plus'):'';
 return header+`<div class="gt-page">${picker}
  ${d.status==='cancelled'?'':steps(d)}
  <div class="gt-row"><b>${esc(d.source)} · ${d.total} ${T('bình luận','comments')}</b>${cancel}${version}</div>
  ${d.retrospective?`<small>${T('Đánh giá hồi cứu · dự đoán đã có trước khi chấm. Chỉ phân công người chưa xem kết quả.','Retrospective study. Assign people who have not seen the results.')}</small>`:''}
  ${d.status==='draft'?assign(d):d.status==='cancelled'?T('Đã hủy bộ này.','Cancelled.'):task(d)+progress(d)}
  ${d.status==='locked'?measure(d):''}<div class="gt-report">${result?reportPanel(result,d.labels):''}</div></div>`;
}
const confirmations=()=>({
 lock:[T('Khóa bộ nhãn','Lock labels'),T('Nhãn và phiếu gốc sẽ được giữ nguyên. Muốn chấm lại, hãy tạo phiên bản mới.','Original ballots and labels will be frozen. Repeat review in a new version.')],
 cancel:[T('Hủy bộ','Cancel set'),T('Dừng chấm và giữ lịch sử. Bộ này không dùng để đánh giá.','Stop collection and keep history. This set will not be scored.')],
 version:[T('Tạo phiên bản mới','New version'),T('Sao chép câu và ngữ cảnh sang bộ nháp. Hai phiếu mới sẽ trống.','Copy the samples to a draft with empty ballots.')]
});
export async function action(name,el){
 if(name==='create'||name==='archive')return creation(name==='archive');
 if(name==='refresh')return refresh();
 if(name==='export')return exportFile(resultsPath()+'&format=xlsx','GroundTruth-'+selected+'-v'+detail.version+'.xlsx');
 if(name==='filter')return filterRows(result,detail.labels,el.dataset.filter);
 const [title,body]=confirmations()[name];
 modal(title,`<form data-submit="ground-truth:${name}"><p>${body}</p>${formEnd(title)}</form>`);
}
export async function change(e){
 if(e.target.closest('[data-submit="ground-truth:compare"]')){
  result=null;
  document.querySelector('.gt-report')?.replaceChildren();
 }else if(e.target.name==='gt-set'){
  selected=Number(e.target.value);confirmed=false;
  await readSet();await repaint();
 }else if(e.target.name==='gt-filter')filterRows(result,detail.labels,e.target.value);
}
export async function submit(name,form){
 const values=new FormData(form);
 if(name==='compare'){
  query=[values.get('a'),values.get('b')].filter(Boolean).join(',');
  const next=await api(resultsPath());
  if(!form.isConnected||query!==[form.elements.a.value,form.elements.b.value].filter(Boolean).join(','))return;
  result=next;await repaint();document.querySelector('#gt-results')?.scrollIntoView();return;
 }
 let response;
 if(name==='create'){
  values.set('project',project);
  response=await api(root+'/create',values);
 }else{
  const payload={...Object.fromEntries(values),action:name,project,independent:values.has('independent')};
  response=await api(path()+'/change',payload);
 }
 selected=response.id;confirmed=name==='vote';
 closeModal();
 if(confirmed){
  await readSet();await repaint();
  if(!detail.item)toast(T('Đã nộp đủ các câu được giao.','All assigned items submitted.'));
 }else await refresh();
}
