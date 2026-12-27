import {T,state} from './state.js?v=5b7b5bd78bec';
import {icon} from './icons.js?v=5b7b5bd78bec';

export const nav = [
 ['overview','Tổng quan','Overview','grid'],
 ['datasets','Dữ liệu','Data','database'],
 ['annotation','Gán nhãn sơ bộ','Auto labelling','spark'],
 ['human-review','Duyệt nhãn (HITL)','Human-in-the-loop','users'],
 ['manual-annotation','Gán thủ công','Manual annotation','edit'],
 ['label-management','Quản lý nhãn','Label management','layers'],
 ['budget','Kiểm tra theo ngân sách','Budgeted review','clock'],
 ['comparison','So sánh mô hình','Model comparison','chart'],
 ['context-study','Hiệu quả ngữ cảnh','Measure impact','chart'],
 ['ground-truth','Nhãn tham chiếu','Ground truth','shield'],
 ['exports','Kết quả & xuất','Results & export','download'],
 ['quality','Chất lượng & đồng thuận','Quality & agreement','shield'],
 ['versions','Phiên bản dữ liệu','Dataset versions','layers'],
 ['members','Thành viên','Members','users'],
 ['project-settings','Cài đặt dự án','Project settings','settings'],
 ['models','Mô hình & API','Models & API','brain'],
 ['evaluation','Đánh giá mô hình','Evaluation','chart'],
];

export function navigation(route) {
 const manage=state.workspace?.project?.can_manage;
 const steps=manage?['datasets','annotation','human-review','exports']:['datasets','manual-annotation','human-review'];
 const analysis=['comparison','context-study','ground-truth','evaluation','quality','budget'];
 const settings=['label-management','models','members','versions','project-settings'];
 const link=id=>{
  const [,vi,en,ico]=nav.find(([key])=>key===id),n=steps.indexOf(id);
  const active=route===id||(id==='human-review'&&route==='collaboration');
  return `<a href="#${id}" class="nav-item ${active?'active':''}" ${active?'aria-current="page"':''}>${n<0?icon(ico,17):`<span class="nav-step">${n+1}</span>`}<span>${T(vi,en)}</span></a>`;
 };
 const section=(label,ids,ico,open=false)=>`<details class="advanced-nav" ${open||ids.includes(route)?'open':''}><summary>${icon(ico,16)}<span>${label}</span></summary>${ids.map(link).join('')}</details>`;
 if(!state.workspace?.project)return '';
 return `<nav aria-label="${T('Điều hướng dự án','Project navigation')}">
 ${link('overview')}<div class="nav-section-label">${T('Quy trình','Workflow')}</div>${steps.map(link).join('')}
 ${manage?link('manual-annotation')+section(T('Phân tích','Analysis'),analysis,'chart')+section(T('Quản lý','Management'),settings,'settings',true):link('ground-truth')+link('label-management')+link('budget')}
 </nav>`;
}
