import {api} from '../../core/api.js?v=56abe01d4a2a';
import {T,esc,num,badge} from '../../core/ui.js?v=56abe01d4a2a';

async function jsonToCsv(file){
 if(file.size>20*1024*1024)throw new Error(T('Tệp tối đa 20 MB.','Maximum file size is 20 MB.'));
 let rows;
 try{rows=JSON.parse(await file.text());}catch{throw new Error(T('JSON không hợp lệ.','Invalid JSON.'));}
 if(!Array.isArray(rows)||!rows.length||rows.length>100000)throw new Error(T('Chọn mảng JSON từ 1 đến 100.000 dòng.','Use an array with 1 to 100,000 items.'));
 const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
 const lines=rows.map(r=>{
  const item=typeof r==='string'?{text:r}:r;
  return [typeof item?.text==='string'?item.text:'',item?.label,item?.author,item?.id].map(quote).join(',');
 });
 return new File([['text,label,author,id',...lines].join('\r\n')],file.name,{type:'text/csv'});
}

// Use the same form and mapping for validation and import. Any edit invalidates the preview.
export async function submitImport(f,project){
 const v=Object.fromEntries(new FormData(f)),kind=f.dataset.kind;
 const preview=f.dataset.validated!=='yes';
 const revision=f.dataset.revision;
 let result;
 if(kind==='text'){
  result=await api('import',{...v,project,preview});
 }else{
  const fd=new FormData(f);
  if(kind==='json')fd.set('file',await jsonToCsv(v.file));
  fd.set('project',project);
  fd.set('mapping',JSON.stringify({text:v.text_column,label:v.label_column,author:v.author_column,id:v.id_column}));
  if(preview)fd.set('preview','1');
  result=await api('studio/import-csv',fd);
 }
 if(!preview)return result;
 if(!f.isConnected||revision!==f.dataset.revision)return;
 const output=f.querySelector('.import-preview'),submit=f.querySelector('[type=submit]');
 output.innerHTML=`<b>${num(result.count)} ${T('mới','new')} · ${num(result.duplicates)} ${T('trùng','duplicates')} · ${num(result.rejected)} ${T('lỗi','invalid')}</b>
 ${result.rejected?`<p>${T('Kiểm tra nội dung trống, quá 20.000 ký tự hoặc mã nhãn sai.','Check for empty text, over 20,000 characters or invalid labels.')}</p>`:''}
 ${result.examples.map(r=>`<p>${esc(r.text)} ${r.label?badge(r.label):''}</p>`).join('')}
 ${kind==='text'?'':`<small>${T('Nhãn trong tệp là gợi ý máy.','Imported labels are suggestions.')}</small>`}`;
 f.dataset.validated=result.count&&(kind!=='text'||!result.rejected)?'yes':'no';
 if(f.dataset.validated==='yes')submit.textContent=T('Nhập dữ liệu','Import data')+' ('+num(result.count)+')';
 output.scrollIntoView({block:'nearest'});
}
