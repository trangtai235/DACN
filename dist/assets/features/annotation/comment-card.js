import {T,esc,icon} from '../../core/ui.js?v=3d477986e805';

export function commentCard(row,{compact=false,translation='',contextOpen={}}={}){
 const youtube=row.source_kind==='youtube';
 const hasAuthor=Boolean(row.author&&String(row.author).trim());
 const author=hasAuthor?row.author:T('Ẩn danh','Anonymous');
 const initial=hasAuthor?(Array.from(author.replace(/^@/,''))[0]||'?'):'';
 const date=row.published_at?new Date(row.published_at):null;
 const timestamp=date&&!Number.isNaN(date.getTime())?date.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}):'';
 const url=youtube&&row.video_id?`https://www.youtube.com/watch?v=${encodeURIComponent(row.video_id)}${row.external_id?'&lc='+encodeURIComponent(row.external_id):''}`:'';
 const sourceLink=url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${T('Xem trên YouTube','View on YouTube')} ${icon('arrow',14)}</a>`:'';
 const parent=row.context?.trim()?`<details class="yt-comment-parent" data-comment-context="parent" ${contextOpen.parent?'open':''}><summary>${T('Xem bình luận cha','View parent comment')}</summary><p>${esc(row.context)}</p></details>`:'';
 const video=row.video_title||row.video_channel||row.video_description?`<details class="yt-comment-parent" data-comment-context="video" ${contextOpen.video?'open':''}>
 <summary>${T('Xem ngữ cảnh video','View video context')}</summary>${row.video_title?`<b>${esc(row.video_title)}</b>`:''}${row.video_channel?`<p>${esc(row.video_channel)}</p>`:''}${row.video_description?`<p>${esc(row.video_description)}</p>`:''}</details>`:'';
 const avatar=hasAuthor?`<span class="yt-comment-avatar" aria-hidden="true">${esc(initial.toUpperCase())}</span>`:`<span class="yt-comment-avatar anonymous" aria-hidden="true">${icon('users',15)}</span>`;
 const reasons={
  reply_without_parent:T('Trả lời một bình luận chưa lấy được nội dung','Replies to a comment with no stored text'),
  too_short:T('Quá ngắn để tự quyết định nhãn','Too short to decide a label'),
  emoji_only:T('Chỉ có emoji hoặc ký tự, không có chữ','No words, only emoji or symbols')
 };
 const flagged=Array.isArray(row.context_reasons)?row.context_reasons:[];
 const contextFlag=row.needs_context&&!compact?`<p class="yt-context-flag" title="${esc(flagged.map(r=>reasons[r]||r).join('; '))}">${icon('help',14)}<span>${T('Cần ngữ cảnh để chấm chắc','Needs context to label reliably')}</span>${flagged.length?`<em>${esc(flagged.map(r=>reasons[r]||r).join(' · '))}</em>`:''}</p>`:'';
 return `<article class="yt-comment-card ${compact?'compact-comment':''}" aria-label="${T('Bình luận gốc','Original comment')}">
 ${compact?'':`<div class="yt-comment-source"><span>${youtube?icon('youtube',18):icon('message',18)}${youtube?'YouTube':T('Bình luận','Comment')}</span>${sourceLink}</div>`}
 <div class="yt-comment-main">${avatar}<div class="yt-comment-content"><div class="yt-comment-byline"><b>${esc(author)}</b>${timestamp?`<time datetime="${esc(row.published_at)}">${esc(timestamp)}</time>`:''}</div><p class="yt-comment-text">${esc(row.text)}</p>${contextFlag}${parent}${video}${translation}</div></div>
 ${compact?`<footer class="compact-comment-source"><span title="${esc(row.source||'')}">${icon(youtube?'youtube':'message',14)}${esc(row.source||T('Dữ liệu dự án','Project data'))}</span>${sourceLink}</footer>`:row.source?`<p class="yt-comment-video">${T('Nguồn','Source')}: ${esc(row.source)}</p>`:''}</article>`;
}
