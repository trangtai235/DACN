import {state,DEMO} from '../../core/state.js?v=56abe01d4a2a';
import {heading,T,empty,num} from '../../core/ui.js?v=56abe01d4a2a';
import {sourceScopeBar} from '../../core/annotation-scope.js?v=56abe01d4a2a';
import {runTable,agreement,action,load as loadMetrics,metrics} from './index.js?v=56abe01d4a2a';
export {action};
export {changeSourceScope as change} from '../../core/annotation-scope.js?v=56abe01d4a2a';
let data={};
export async function load(){
 await loadMetrics();
 data=metrics();
}
const time=n=>n==null?'—':num(Math.round(n))+' ms';
export function render(){
 const head=heading(T('So sánh mô hình','Model comparison'),T('Tối đa 8 lượt HITL gần nhất. Tỷ lệ đồng thuận chỉ tính trên các câu có đủ hai kết quả.','Up to 8 recent HITL runs. Agreement uses only paired results.'),`<a class="btn" href="#evaluation">${T('Đánh giá trên tập chuẩn','Evaluate on reference data')}</a>`)+sourceScopeBar();
 if(!state.workspace.project.can_manage||data.blind||DEMO)return head+empty(T('Chưa thể mở báo cáo','Report unavailable'),T('Cần quyền quản lý và hoàn thành lượt độc lập.','Manager access and completed blind reviews required.'));
 const runs=data.runs||[];
 const paired=runs.find(r=>r.paired);
 return head+`<div class="studio-home"><div class="studio-columns"><section class="studio-box"><h2>Local &amp; LLM</h2>
 ${paired?agreement(paired):`<p>${T('Chưa có đủ cặp để so sánh.','No paired results yet.')}</p>`}</section>
 <section class="studio-box"><h2>${T('Phân tích chuyên sâu','Further analysis')}</h2><div class="report-links">
 ${[['context-study',T('Hiệu quả ngữ cảnh và HITL','Context and HITL impact')],['quality',T('Đồng thuận và phân xử','Agreement and adjudication')],['budget',T('Kiểm tra theo ngân sách','Budgeted review')],['annotation',T('Chạy và xem các lượt tự động','Run and view standalone jobs')]].map(([id,label])=>`<a href="#${id}">${label} →</a>`).join('')}</div></section></div>
 ${runs.length?`<section class="studio-box"><h2>${T('Hiệu suất theo lượt','Performance by run')}</h2><p>${T('Thời gian trung bình mỗi kết quả. Câu đạt ngưỡng Local được tính riêng với lỗi API.','Mean latency per result. Local threshold skips are counted separately from API errors.')}</p>
 <div class="table-wrap"><table><thead><tr>${[T('Lượt','Run'),T('Bất đồng / đủ cặp','Disagree / paired'),'Local','LLM',T('Lần thử API','API attempts'),T('Kết quả API','API results'),T('Lỗi API','API errors'),T('Không cần gọi','Calls avoided')].map(k=>`<th>${k}</th>`).join('')}</tr></thead>
 <tbody>${runs.map(r=>`<tr><td>#${r.id}</td><td>${r.paired?r.different+' / '+r.paired:'—'}</td><td>${time(r.local_ms)}</td><td>${time(r.api_ms)}</td><td>${r.attempts}</td><td>${r.api_results}</td><td>${r.api_errors}</td><td>${r.skipped}</td></tr>`).join('')}</tbody></table></div></section>${runTable(runs)}`:empty(T('Chưa có lượt HITL','No review runs'),T('Tạo lượt gán nhãn để bắt đầu.','Create a run to begin.'),`<a class="btn primary" href="#annotation">${T('Gán nhãn','Label data')}</a>`)}</div>`;
}
