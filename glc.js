'use strict';
const apiBase=['localhost','127.0.0.1'].includes(location.hostname)?'http://127.0.0.1:8787':'https://lkp-global-course-api.globalcourseokus.workers.dev';
window.glc = async function(action, fields = {}, token) {
  if(!apiBase)throw Error('Alamat API belum dikonfigurasi.');
  if(action.startsWith('exam')){
    const key='glc-attempt-'+fields.code.toLowerCase().replace(/[^a-z0-9]/g,'');
    let proof=localStorage.getItem(key);
    if(!proof){proof=crypto.randomUUID();localStorage.setItem(key,proof);}
    fields={...fields,proof};
  }
  let response;
  try {
    response = await fetch(apiBase+'/api/' + action, {
      method:'POST', keepalive:action==='exam-save'||action==='exam', credentials:'same-origin', signal:AbortSignal.timeout(95000),
      headers:{'Content-Type':'application/json', ...(token ? {Authorization:'Bearer '+token} : {})},
      body:JSON.stringify(fields)
    });
  } catch { throw Error('Koneksi terputus. Coba kembali dengan data yang sama.'); }
  const result = await response.json().catch(()=>({error:'Backend belum tersedia.'}));
  if (!response.ok || result.error) throw Object.assign(Error(result.error || 'Permintaan gagal.'),{status:response.status});
  return result;
};
