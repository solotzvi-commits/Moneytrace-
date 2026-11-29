/* CSV helpers shared by personal and Business Mode exports. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MoneytraceCsv=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 function safeCell(value){
  if(typeof value==='number'&&Number.isFinite(value))return String(value);
  const text=String(value??'');
  const first=text.replace(/^[\s\u0000-\u001f\u007f-\u009f\uFEFF]+/,'');
  return /^[=+@-]/.test(first)?"'"+text:text;
 }
 function encode(rows){
  return '\uFEFF'+rows.map(row=>row.map(value=>'"'+safeCell(value).replace(/"/g,'""')+'"').join(',')).join('\n');
 }
 return Object.freeze({safeCell,encode});
});
