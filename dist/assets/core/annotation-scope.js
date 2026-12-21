import {state} from './state.js?v=19df18bdb4bb';
import {T,esc} from './ui.js?v=19df18bdb4bb';
import {refresh} from './events.js?v=19df18bdb4bb';

const storageKey=()=>`annotaflow.annotationSource.${state.workspace.project.id}`;
export const annotationSourceId=()=>sessionStorage.getItem(storageKey())||'';
export const annotationSource=()=>state.workspace.sources.find(s=>String(s.id)===annotationSourceId());
export const sourceQuery=()=>annotationSourceId()?'&source='+encodeURIComponent(annotationSourceId()):'';
export const scopeDraftKind=(kind,id=annotationSourceId())=>id?`${kind}.source.${id}`:kind;
export function selectAnnotationSource(value){
 const id=String(value||'');
 if(id&&!state.workspace.sources.some(s=>String(s.id)===id))throw new Error(T('Video/nguồn không thuộc dự án hiện tại.','Video/source does not belong to the current project.'));
 if(id)sessionStorage.setItem(storageKey(),id);else sessionStorage.removeItem(storageKey());
 sessionStorage.removeItem('annotaflow.openComment');
}
export async function changeSourceScope({target}){
 if(target.id!=='annotation-source-scope')return;
 if(state.busy||state.loading){target.value=annotationSourceId();return;}
 state.busy=true;
 try{selectAnnotationSource(target.value);await refresh();}
 finally{state.busy=false;}
}
export function sourceScopeBar(route){
 const selected=annotationSourceId();
 return `<div class="annotation-source-scope"><label for="annotation-source-scope">${T('Video / nguồn đang chọn','Active video / source')}</label><select id="annotation-source-scope"><option value="">${T('Toàn dự án','All project')}</option>${state.workspace.sources.map(s=>`<option value="${s.id}" ${String(s.id)===selected?'selected':''}>${esc(s.name)} · ${s.count} ${T('bình luận','comments')}</option>`).join('')}</select><a class="btn sm" href="#datasets">${T('Chọn video','Choose video')}</a>${route!=='human-review'?`<a class="btn sm" href="#human-review">${T('Duyệt gợi ý (HITL)','Review suggestions (HITL)')}</a>`:''}${route!=='manual-annotation'?`<a class="btn sm" href="#manual-annotation">${T('Gán thủ công','Manual annotation')}</a>`:''}</div>`;
}
