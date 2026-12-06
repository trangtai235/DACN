const storedLang=typeof localStorage!=='undefined'?localStorage.getItem('annotaflow.language'):null;
const storedTheme=typeof localStorage!=='undefined'?localStorage.getItem('annotaflow.theme'):null;
export const state={workspace:null,route:'overview',data:null,language:storedLang==='en'?'en':'vi',theme:storedTheme==='dark'?'dark':'light',busy:false,loading:false};
export const DEMO=typeof document!=='undefined'?document.body.dataset.mode!=='api':true;
export const T=(vi,en)=>state.language==='en'?(en||vi):vi;
export const setWorkspace=value=>state.workspace=value;
export const currentModel=()=>state.workspace?.models?.find(m=>m.id===state.workspace.preferences?.active_model_id)||state.workspace?.models?.[0];
export function applyTheme(theme=state.theme){
 state.theme=theme==='dark'?'dark':'light';
 if(typeof localStorage!=='undefined')localStorage.setItem('annotaflow.theme',state.theme);
 if(typeof document!=='undefined'&&document.documentElement)document.documentElement.dataset.theme=state.theme;
 return state.theme;
}
applyTheme(state.theme);
