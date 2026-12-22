// Send only fixed error codes. Never send messages, URLs, stacks, or form data.
const recentDiagnosticCodes=new Map();
function reportDiagnostic(code) {
  if(typeof user==='undefined'||!user||!navigator.onLine) return;
  const now=Date.now();
  if(now-(recentDiagnosticCodes.get(code)||0)<60000) return;
  recentDiagnosticCodes.set(code,now);
  supabaseClient.rpc('arise_report_diagnostic',{event_code:code}).then(()=>{},()=>{});
}
window.addEventListener('error',event=>{if(event instanceof ErrorEvent) reportDiagnostic('window_error');});
window.addEventListener('unhandledrejection',()=>reportDiagnostic('unhandled_rejection'));
