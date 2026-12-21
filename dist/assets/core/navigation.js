import {T} from './state.js?v=2942c5e24ac4';
import {icon} from './icons.js?v=2942c5e24ac4';

export const nav = [
 ['overview','Tổng quan','Overview','grid'],
 ['datasets','Dữ liệu','Data','database'],
 ['annotation','Gán nhãn sơ bộ','Auto labelling','spark'],
 ['human-review','Duyệt nhãn (HITL)','Human-in-the-loop','users'],
 ['manual-annotation','Gán thủ công','Manual annotation','edit'],
 ['label-management','Quản lý nhãn','Label management','layers'],
 ['budget','Kiểm tra theo ngân sách','Budgeted review','clock'],
 ['context-study','Đo hiệu quả','Measure impact','chart'],
 ['exports','Xuất dữ liệu','Export','download'],
 ['quality','Chất lượng & đồng thuận','Quality & agreement','shield'],
 ['versions','Phiên bản dữ liệu','Dataset versions','layers'],
 ['members','Thành viên','Members','users'],
 ['project-settings','Cài đặt dự án','Project settings','settings'],
 ['models','Mô hình & API','Models & API','brain'],
 ['evaluation','Đánh giá','Evaluation','chart'],
];

export function navigation(route) {
 const steps=['datasets','annotation','human-review','context-study','exports'];
 const tools=['manual-annotation','label-management','models'];
 const extra=nav.map(([id])=>id).filter(id=>!steps.includes(id)&&!tools.includes(id)&&id!=='overview');
 const link=id=>{
  const [,vi,en,ico]=nav.find(([key])=>key===id);
  const n=steps.indexOf(id);
  return `<a href="#${id}" class="nav-item ${route===id?'active':''}" ${route===id?'aria-current="page"':''}>${n<0?icon(ico,17):`<span class="nav-step">${n+1}</span>`}<span>${T(vi,en)}</span></a>`;
 };
 return `<nav aria-label="${T('Điều hướng dự án','Project navigation')}">
 ${link('overview')}<div class="nav-section-label">${T('Quy trình','Workflow')}</div>${steps.map(link).join('')}
 <div class="nav-section-label">${T('Công cụ','Tools')}</div>${tools.map(link).join('')}
 <details class="advanced-nav" ${extra.includes(route)?'open':''}><summary>${icon('settings',16)}<span>${T('Nâng cao','Advanced')}</span></summary>${extra.map(link).join('')}</details></nav>`;
}
