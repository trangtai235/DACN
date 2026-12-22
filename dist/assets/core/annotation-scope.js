import {state} from './state.js?v=56abe01d4a2a';
import {T,esc} from './ui.js?v=56abe01d4a2a';
import {refresh} from './events.js?v=56abe01d4a2a';

const storageKey=()=>`annotaflow.annotationSource.${state.workspace.project.id}`;
export function annotationSourceId(){
 const id=sessionStorage.getItem(storageKey())||'';
 if(!id||state.workspace.sources.some(s=>String(s.id)===id))return id;
 sessionStorage.removeItem(storageKey());
 return '';
}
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
export function sourceScopeBar(){
 const selected=annotationSourceId();
 return `<div class="annotation-source-scope"><label for="annotation-source-scope">${T('Nguồn dữ liệu','Data scope')}</label><select id="annotation-source-scope"><option value="">${T('Toàn dự án','All project')}</option>${state.workspace.sources.map(s=>`<option value="${s.id}" ${String(s.id)===selected?'selected':''}>${esc(s.name)} · ${s.count} ${T('bình luận','comments')}</option>`).join('')}</select><a class="btn sm link" href="#datasets">${T('Quản lý nguồn','Manage sources')}</a></div>`;
}
