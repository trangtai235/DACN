import {T} from './state.js?v=f77ea0335386';
import {icon} from './icons.js?v=f77ea0335386';

export const nav = [
 ['overview','Tổng quan','Overview','grid'],
 ['datasets','Dữ liệu','Data','database'],
 ['annotation','Gán nhãn tự động','Auto labelling','spark'],
 ['human-review','Người duyệt nhãn (HITL)','Human-in-the-loop','users'],
 ['manual-annotation','Gán nhãn thủ công','Manual annotation','edit'],
 ['label-management','Quản lý nhãn','Label management','layers'],
 ['budget','Kiểm tra theo ngân sách','Budgeted review','clock'],
 ['exports','Xuất dữ liệu','Export','download'],
 ['quality','Chất lượng & đồng thuận','Quality & agreement','shield'],
 ['versions','Phiên bản dữ liệu','Dataset versions','layers'],
 ['members','Thành viên','Members','users'],
 ['project-settings','Cài đặt dự án','Project settings','settings'],
 ['models','Mô hình & API','Models & API','brain'],
 ['evaluation','Đánh giá','Evaluation','chart'],
];

export function navigation(route) {
 const link = ([id,vi,en,ico]) => `<a href="#${id}" class="nav-item ${route===id?'active':''}" ${route===id?'aria-current="page"':''}>${icon(ico,17)}<span>${T(vi,en)}</span></a>`;
 return `<nav aria-label="${T('Điều hướng dự án','Project navigation')}"><div class="nav-section-label">${T('Quy trình chính','Workflow')}</div>${nav.slice(0,6).map(link).join('')}<details class="advanced-nav" ${nav.slice(6).some(item=>item[0]===route)?'open':''}><summary>${icon('settings',16)}<span>${T('Nâng cao','Advanced')}</span></summary>${nav.slice(6).map(link).join('')}</details></nav>`;
}
