/* one anonymous count per page view for the admin panel (no cookies, no IP, no names). Add it to a page with:
   <script async src="https://codesxtalha.github.io/Projects/visits.js"></script>
   and add the page's link in the panel, under Projects. Open any page here once with ?notrack to leave your own visits out. */
(()=>{
const API='https://script.google.com/macros/s/AKfycbyQrv_TEvJHJY6AjIYmWtdm1pxTBBNv9jTJl702cmG730kERwYMkzOv-SIqD4iZIkQW/exec';
if(!/^https?:$/.test(location.protocol)||/^(localhost|127\.|\[::1\])/.test(location.hostname)||navigator.webdriver)return;
const q=new URLSearchParams(location.search);
let id='',isNew=false;
try{
  if(q.has('notrack'))localStorage.notrack='1';
  if(localStorage.notrack==='1')return;
  id=localStorage.visitor;if(!id){id=localStorage.visitor='v'+Math.random().toString(36).slice(2,12);isNew=true}
}catch{}
let from='',host='';
try{const r=new URL(document.referrer);if(r.host+r.pathname!==location.host+location.pathname){host=r.hostname.replace(/^www\./,'');from=host+(r.pathname==='/'?'':r.pathname)}}catch{}
// the same site under its different link addresses
for(const [k,n] of [['threads','Threads'],['instagram','Instagram'],['facebook','Facebook'],['linkedin','LinkedIn'],['google','Google'],['github','GitHub'],['youtube','YouTube'],['reddit','Reddit']])if(new RegExp('(^|\\.)'+k+'\\.[a-z.]{2,6}$').test(host))host=n;
if(/^(t\.co|x\.com|twitter\.com)$/.test(host))host='X';
const tz=Intl.DateTimeFormat().resolvedOptions().timeZone||'',ua=navigator.userAgent;
const places={'Asia/Karachi':'Pakistan','Asia/Kolkata':'India','Asia/Calcutta':'India','Asia/Dhaka':'Bangladesh','Asia/Dubai':'UAE','Asia/Riyadh':'Saudi Arabia','Asia/Qatar':'Qatar','Europe/London':'United Kingdom','Europe/Dublin':'Ireland','Europe/Berlin':'Germany','Europe/Paris':'France','Europe/Amsterdam':'Netherlands','Europe/Madrid':'Spain','Europe/Rome':'Italy','Europe/Stockholm':'Sweden','Europe/Istanbul':'Turkey','Europe/Moscow':'Russia','Asia/Kuala_Lumpur':'Malaysia','Asia/Bangkok':'Thailand','Asia/Saigon':'Vietnam','Asia/Ho_Chi_Minh':'Vietnam','Asia/Colombo':'Sri Lanka','Asia/Kathmandu':'Nepal','Asia/Katmandu':'Nepal','Asia/Hong_Kong':'Hong Kong','Asia/Seoul':'South Korea','Europe/Warsaw':'Poland','Europe/Lisbon':'Portugal','Europe/Zurich':'Switzerland','Europe/Vienna':'Austria','Europe/Brussels':'Belgium','Africa/Nairobi':'Kenya','America/Bogota':'Colombia','America/Buenos_Aires':'Argentina','Asia/Singapore':'Singapore','Asia/Shanghai':'China','Asia/Tokyo':'Japan','Asia/Jakarta':'Indonesia','Asia/Manila':'Philippines','Africa/Lagos':'Nigeria','Africa/Cairo':'Egypt','Africa/Johannesburg':'South Africa','America/Toronto':'Canada','America/Vancouver':'Canada','America/New_York':'United States','America/Chicago':'United States','America/Denver':'United States','America/Los_Angeles':'United States','America/Phoenix':'United States','America/Sao_Paulo':'Brazil','America/Mexico_City':'Mexico','Australia/Sydney':'Australia','Australia/Melbourne':'Australia','Pacific/Auckland':'New Zealand'};
fetch(API,{method:'POST',keepalive:true,mode:'no-cors',body:JSON.stringify({type:'pagevisit',page:location.host+location.pathname,visitor:id,isNew,
  source:q.get('utm_source')||q.get('ref')||host||'Direct',referrer:from,tz,country:places[tz]||tz,
  device:/iPad|Tablet/.test(ua)?'Tablet':/Mobi|Android/.test(ua)?'Phone':'Computer',
  browser:/Edg\//.test(ua)?'Edge':/OPR\//.test(ua)?'Opera':/Firefox\//.test(ua)?'Firefox':/Chrome\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':'Other'})}).catch(()=>{});
})();
