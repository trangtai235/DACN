import {state,DEMO} from '../../core/state.js?v=3ed830cee01e';
import {api} from '../../core/api.js?v=3ed830cee01e';
import {refresh} from '../../core/events.js?v=3ed830cee01e';
import {T,esc,icon,heading,btn,panel,field,select,formEnd,modal,closeModal,toast,nativeRequired} from '../../core/ui.js?v=3ed830cee01e';
let invitations = [];
let delivery = {};
export async function load() {
  const project = state.workspace.project;
  delivery = project.can_manage ? await api('studio/invite?project=' + project.id) : {};
  invitations = delivery.invitations || [];
}

function inviteForm() {
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(delivery.site_url || location.origin);
  const hint = delivery.online
    ? T('Liên kết chỉ hoạt động khi chủ máy giữ cửa sổ START_ONLINE mở.', 'The link works only while the host keeps START_ONLINE open.')
    : local ? T('Liên kết hiện chỉ dùng được trên máy này. Để mời từ xa, mở START_ONLINE.bat và tạo lời mời trong cửa sổ online.', 'This link is local to this PC. Launch START_ONLINE.bat and invite from the online window for remote access.') : '';
  const autoSend = delivery.online && delivery.smtp;
  const linkLabel = T('Chỉ tạo liên kết', 'Create link only');
  const sendLabel = T('Gửi lời mời', 'Send invitation');
  const setup = delivery.online
    ? T('Chưa bật gửi thư. Chủ máy cần chạy CONFIG_EMAIL.bat để kết nối Gmail, sau đó mở lại START_ONLINE.bat. Hiện bạn có thể tạo liên kết và tự gửi.', 'To enable email, run CONFIG_EMAIL.bat on the host, then restart START_ONLINE.bat. For now, create a link to share yourself.')
    : T('Chưa cấu hình gửi thư. Bạn có thể sao chép liên kết sau khi tạo.', 'Mail delivery is not configured. Copy the link after creating it.');
  const send = delivery.smtp
    ? `<label class="check-row"><input name="send_email" type="checkbox" ${autoSend ? 'checked' : ''}> ${T('Tự gửi liên kết đến email người được mời','Email the invitation link automatically')}</label>`
    : `<p class="form-hint">${setup}</p>`;
  modal(T('Mời vào dự án','Invite to project'), `<form data-submit="members:invite">
    ${hint ? `<p class="form-hint">${hint}</p>` : ''}
    ${field('email',T('Email người được mời','Invitee email'),'','email','required')}
    ${select('role',T('Vai trò','Role'),[['annotator',T('Người gán nhãn','Annotator')],['manager',T('Quản lý','Manager')]],'annotator')}
    ${send}
    ${formEnd(autoSend ? sendLabel : linkLabel)}
  </form>`);
  const form = document.querySelector('#modal-root form[data-submit="members:invite"]');
  form.elements.send_email?.addEventListener('change', event => {
    form.querySelector('[type=submit]').firstChild.textContent = event.target.checked ? sendLabel : linkLabel;
  });
}

function showInvitation(result, email) {
  const message = result.email_sent
    ? T('Máy chủ thư đã nhận lời mời. Người nhận có thể kiểm tra cả thư mục Spam.', 'The mail server accepted the invitation. The recipient can also check their spam folder.')
    : result.delivery === 'failed'
      ? T('Chưa xác nhận được việc gửi thư. Kiểm tra kết nối và cấu hình email. Bạn vẫn có thể tự chia sẻ liên kết bên dưới.', 'Email delivery could not be confirmed. Check the connection and email settings. You can still share the link below.')
      : T('Chưa gửi thư. Chỉ chia sẻ liên kết này với người được mời.', 'No email sent. Only share this link with the invitee.');
  const subject = T('Lời mời vào dự án AnnotaFlow', 'Invitation to AnnotaFlow');
  const body = T('Mở liên kết, đăng nhập hoặc đăng ký bằng đúng email này trong khi phiên online còn mở.', 'Open this link and sign in or register using this email while the session is online.');
  const href = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body + '\n\n' + result.url);
  modal(result.email_sent ? T('Đã gửi lời mời','Invitation sent') : T('Lời mời đã tạo','Invitation created'), `
    <p><strong>${esc(email)}</strong></p>
    <p role="status" class="${result.delivery === 'failed' ? 'form-error' : 'form-hint'}">${message}</p>
    ${result.email_sent ? `<details><summary>${T('Xem liên kết riêng','View private link')}</summary>` : ''}
    <textarea id="invite-link" aria-label="${T('Liên kết lời mời','Invitation link')}" readonly rows="4">${esc(result.url)}</textarea>
    <div class="modal-actions">
      ${result.email_sent ? '' : `<a class="btn" href="${esc(href)}">${T('Mở ứng dụng email','Open mail app')}</a>`}
      ${btn(T('Sao chép liên kết','Copy link'),'members:copy','primary')}
    </div>${result.email_sent ? '</details>' : ''}`);
}
export function render(){const s=state.workspace;return heading(T('Thành viên & phân quyền','Members & access'),T('Cộng tác bằng tài khoản riêng; quyền được giới hạn theo dự án.','Collaborate with separate accounts and project-scoped permissions.'),s.project.can_manage?btn(T('Thêm tài khoản có sẵn','Add existing account'),'members:add','','users')+btn(T('Mời qua liên kết / email','Invite by link / email'),'members:invite','primary','plus'):'')+panel(T('Nhóm dự án','Project team'),`<div class="members-grid">${s.members.map((m,i)=>`<article class="member-card"><span class="member-avatar">${esc(m.name.split(' ').slice(-2).map(s=>s[0]).join(''))}</span><div><h3>${esc(m.name)}</h3><p>@${esc(m.username)}</p><span class="badge ${m.role==='manager'?'blue':'green'}">${m.role==='manager'?T('Quản lý','Manager'):T('Người gán nhãn','Annotator')}</span></div>${s.project.can_manage&&m.id!==s.project.owner?btn(T('Quyền','Access'),'members:edit','sm','settings',`data-id="${m.id}"`):''}</article>`).join('')}</div>`,T('Người gán chỉ sửa quyết định của mình; quản lý cấu hình và phân xử.','Annotators edit their own decisions; managers configure and adjudicate.'))+(s.project.can_manage?panel(T('Lời mời của dự án','Project invitations'),invitations.length?`<div class="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>${T('Trạng thái','Status')}</th><th></th></tr></thead><tbody>${invitations.map(v=>`<tr><td>${esc(v.email)}</td><td>${esc(v.role)}</td><td>${v.revoked?T('Đã thu hồi','Revoked'):v.accepted?T('Đã nhận','Accepted'):T('Chờ / có hạn','Pending / time-limited')}</td><td>${!v.revoked&&!v.accepted?btn(T('Thu hồi','Revoke'),'members:revoke','sm danger','',`data-id="${v.id}"`):''}</td></tr>`).join('')}</tbody></table></div>`:`<p class="form-hint">${T('Chưa có lời mời.','No invitations yet.')}</p>`):'')+`<div class="info-banner mt24">${icon('users',18)}<span>${DEMO?T('Demo có TV1 quản lý, TV2/TV3 gán nhãn. Đổi tài khoản ở menu Tài khoản để thử độ đồng thuận và phân xử.','Demo roles: TV1 manages; TV2/TV3 annotate. Switch users in Account to test agreement and adjudication.'):T('Lời mời hết hạn sau 7 ngày. Chấp nhận bằng tài khoản có email trùng lời mời; xác minh email được áp dụng khi máy chủ yêu cầu.','Invites expire in seven days. Accept using an account with a matching email; verification is enforced when required by the server.')}</span></div>`;}
export async function action(name,el){
  if (name === 'invite') { inviteForm(); return; }
  if (name === 'copy') {
    const link = document.getElementById('invite-link');
    try {
      await navigator.clipboard.writeText(link.value);
      toast(T('Đã sao chép liên kết.','Link copied.'));
    } catch {
      link.focus();
      link.select();
      toast(T('Nhấn Ctrl+C để sao chép.', 'Press Ctrl+C to copy.'));
    }
    return;
  }
  if(name==='revoke'){await api('studio/invite',{project:state.workspace.project.id,action:'revoke',id:Number(el.dataset.id)});await refresh();return;}if(name==='add')modal(T('Thêm tài khoản vào dự án','Add an account to the project'),`<form data-submit="members:add">${field('username',T('Tên tài khoản đã đăng ký','Existing username'),'','text','required')}${formEnd(T('Thêm thành viên','Add member'))}</form>`);
  if(name==='edit'){const m=state.workspace.members.find(x=>x.id===Number(el.dataset.id));modal(T('Quyền thành viên','Member access'),`<form data-submit="members:edit" data-id="${m.id}"><h3 class="mb16">${esc(m.name)}</h3>${select('role',T('Vai trò','Role'),[['annotator',T('Người gán nhãn','Annotator')],['manager',T('Quản lý','Manager')]],m.role)}${formEnd()}</form><div class="modal-actions">${btn(T('Gỡ khỏi dự án','Remove from project'),'members:remove','danger','',`data-id="${m.id}"`)}</div>`);}if(name==='remove'){if(DEMO){nativeRequired();return;}await api('studio/members',{project:state.workspace.project.id,user_id:Number(el.dataset.id),action:'remove'});closeModal();await refresh();}}
export async function submit(name, f) {
  if (DEMO) { nativeRequired(); return; }
  const v = Object.fromEntries(new FormData(f)), project = state.workspace.project.id;
  if (name === 'add') await api('members',{project,...v});
  if (name === 'edit') await api('studio/members',{project,...v,user_id:Number(f.dataset.id)});
  if (name === 'invite') {
    const sendEmail = v.send_email === 'on';
    const button = f.querySelector('[type=submit]');
    const label = button.firstChild.textContent;
    if (sendEmail) button.firstChild.textContent = T('Đang gửi…', 'Sending…');
    const checkbox = f.elements.send_email;
    if (checkbox) checkbox.disabled = true;
    let result;
    try {
      result = await api('studio/invite',{project,...v,send_email:sendEmail});
    } finally {
      if (checkbox) checkbox.disabled = false;
      button.firstChild.textContent = label;
    }
    try { await refresh(); } finally { showInvitation(result, v.email); }
    return;
  }
  closeModal();
  await refresh();
  toast(T('Đã cập nhật thành viên.','Membership updated.'));
}
