/* ================================================================
   BREATH. — client-side app logic
   Data lives in a real Supabase (hosted Postgres) database — see
   supabase/schema.sql for the tables and security policies. Customers
   can create bookings but never read the full list; only an
   authenticated admin (logged in via Supabase Auth) can see and
   manage reservations, services, and blocked hours.
================================================================ */

const OPEN_HOUR = 9, CLOSE_HOUR = 17; // last slot start = 16:00, appt = 1hr, closes 17
const HOURS = [9,10,11,12,13,14,15,16];

const SVC_ICONS = {'Haircut':'✂','Hair + Beard':'✂','Beard':'🪒','Nails':'💅','Spa':'♨'};

let services = [];
let bookings = [];
let blocked = []; // {id, date:'YYYY-MM-DD', hour: 9|null(=allday), reason}
let adminSession = false;

let selectedServiceIds = [];
let bookCalDate = new Date();
let selectedDate = null;
let selectedTime = null;
let cancelTab = 'phone';
let pendingCancelBooking = null; // {id, phone, code}
let pendingDeleteResId = null;
let editingResId = null;
let adminCalDate = new Date();
let resPage = 1;
const RES_PER_PAGE = 6;

/* ---------------- DB <-> APP FIELD MAPPING ---------------- */
function svcFromDb(r){ return {id:r.id, name:r.name, desc:r.description, price:Number(r.price), duration:r.duration, active:r.active}; }
function svcToDb(s){ return {id:s.id, name:s.name, description:s.desc, price:s.price, duration:s.duration, active:s.active}; }

function blkFromDb(r){ return {id:r.id, date:r.date, allDay:r.all_day, hour:r.hour, recurringHour:r.recurring_hour, reason:r.reason}; }

function bkgFromDb(r){
  return {id:r.id, code:r.code, name:r.name, phone:r.phone, services:r.services,
    totalPrice:Number(r.total_price), totalDuration:r.total_duration,
    date:r.date, time:r.time, notes:r.notes, status:r.status, createdAt:r.created_at};
}

/* ---------------- DATA LOADING ---------------- */
async function loadAll(){
  try{
    const { data, error } = await sb.from('services').select('*').order('name');
    if(error) throw error;
    services = (data||[]).map(svcFromDb);
  }catch(e){ services = []; toast('Could not load services — check your Supabase config','error'); }

  try{
    const { data, error } = await sb.from('blocked_hours').select('*');
    if(error) throw error;
    blocked = (data||[]).map(blkFromDb);
  }catch(e){ blocked = []; }

  bookings = [];
  if(adminSession){
    await loadBookingsForAdmin();
  }
}
async function loadBookingsForAdmin(){
  try{
    const { data, error } = await sb.from('bookings').select('*').order('created_at',{ascending:false});
    if(error) throw error;
    bookings = (data||[]).map(bkgFromDb);
  }catch(e){ bookings = []; toast('Could not load reservations','error'); }
}

/* ---------------- HELPERS ---------------- */
function fmtDate(d){ // YYYY-MM-DD
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function fmtHour(h){ return String(h).padStart(2,'0')+':00'; }
function fmtDateNice(dateStr){
  const [y,m,d] = dateStr.split('-').map(Number);
  const dt = new Date(y,m-1,d);
  return dt.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
}
function money(n){ return '$'+Number(n).toFixed(0); }
function genCode(){
  const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s='';
  for(let i=0;i<6;i++) s+=chars[Math.floor(Math.random()*chars.length)];
  return 'BR-'+s;
}
function todayStr(){ return fmtDate(new Date()); }
function isPastDate(dateStr){ return dateStr < todayStr(); }

function toast(msg, type='default'){
  const wrap = document.getElementById('toastWrap');
  const el = document.createElement('div');
  el.className = 'toast '+(type==='success'?'success':type==='error'?'error':'');
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(()=>{ el.classList.add('out'); setTimeout(()=>el.remove(),400); }, 3200);
}
function openModal(id){ document.getElementById(id).classList.add('open'); }
function closeModal(id){ document.getElementById(id).classList.remove('open'); }

/* ---------------- ROUTING ---------------- */
function go(page){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('adminLogin').classList.add('hidden');
  document.getElementById('adminShell').classList.remove('active');
  document.getElementById('mainNav').style.display = 'flex';

  if(page==='admin'){
    document.getElementById('mainNav').style.display='none';
    if(adminSession){
      document.getElementById('adminShell').classList.add('active');
      refreshAdmin();
    } else {
      document.getElementById('adminLogin').classList.remove('hidden');
    }
  } else {
    document.getElementById('page-'+page).classList.add('active');
    if(page==='booking') resetBooking(true);
    if(page==='cancel'){ document.getElementById('cancelResults').innerHTML=''; }
  }
  window.scrollTo({top:0,behavior:'instant' in document.documentElement.style ? 'instant':'auto'});
  triggerReveals();
}
function scrollToSection(id){
  go('site');
  setTimeout(()=>{
    const el = document.getElementById(id);
    if(el) el.scrollIntoView({behavior:'smooth', block:'start'});
  },50);
}

/* ---------------- NAV SCROLL / MOBILE ---------------- */
window.addEventListener('scroll', ()=>{
  const nav = document.getElementById('mainNav');
  if(window.scrollY>40) nav.classList.add('scrolled'); else nav.classList.remove('scrolled');
});
const navToggle = document.getElementById('navToggle');
navToggle.addEventListener('click', ()=>{
  document.getElementById('mobileMenu').classList.toggle('open');
});
function closeMobile(){ document.getElementById('mobileMenu').classList.remove('open'); }

/* ---------------- REVEAL ON SCROLL ---------------- */
let revealObserver;
function triggerReveals(){
  if(revealObserver) revealObserver.disconnect();
  revealObserver = new IntersectionObserver((entries)=>{
    entries.forEach(e=>{ if(e.isIntersecting){ e.target.classList.add('in'); revealObserver.unobserve(e.target);} });
  },{threshold:.12});
  document.querySelectorAll('.reveal').forEach(el=>revealObserver.observe(el));
}

/* ================================================================
   SITE: SERVICES RENDER
================================================================ */
function renderSiteServices(){
  const grid = document.getElementById('siteServiceGrid');
  grid.innerHTML = services.filter(s=>s.active).map(s=>`
    <div class="svc-card reveal" onclick="go('booking')">
      <div class="svc-icon">${SVC_ICONS[s.name]||'✦'}</div>
      <h3>${s.name}</h3>
      <p>${s.desc}</p>
      <div class="svc-meta"><span class="svc-price">${money(s.price)}</span><span class="svc-dur">${s.duration} min</span></div>
    </div>
  `).join('');
}

/* ================================================================
   BOOKING FLOW
================================================================ */
function resetBooking(silent){
  selectedServiceIds = [];
  selectedDate = null;
  selectedTime = null;
  bookCalDate = new Date();
  document.getElementById('fName').value='';
  document.getElementById('fPhone').value='';
  document.getElementById('fNotes').value='';
  document.getElementById('confirmScreen').style.display='none';
  document.querySelectorAll('.book-panel').forEach(p=>p.style.display='');
  goToStep(1);
  renderBookServices();
  renderCalendar();
  updateSummaryBar();
  if(!silent) toast('Ready for a new booking');
}
function goToStep(n){
  document.querySelectorAll('.book-panel').forEach(p=>p.classList.remove('active'));
  document.getElementById('bookStep'+n).classList.add('active');
  document.querySelectorAll('.step-dot').forEach(d=>{
    const s = Number(d.dataset.step);
    d.classList.toggle('active', s===n);
    d.classList.toggle('done', s<n);
  });
  window.scrollTo({top:document.querySelector('.book-hero').offsetTop-100, behavior:'smooth'});
}
function nextStep(n){ if(n===2 && !selectedServiceIds.length) return; goToStep(n); }
function prevStep(n){ goToStep(n); }

function renderBookServices(){
  const grid = document.getElementById('bookServiceGrid');
  grid.innerHTML = services.filter(s=>s.active).map(s=>`
    <button class="svc-select ${selectedServiceIds.includes(s.id)?'picked':''}" onclick="toggleService('${s.id}')">
      <span class="check">✓</span>
      <b>${s.name}</b>
      <small>${s.desc}</small>
      <span class="p">${money(s.price)} · ${s.duration} min</span>
    </button>
  `).join('');
}
function toggleService(id){
  if(selectedServiceIds.includes(id)) selectedServiceIds = selectedServiceIds.filter(x=>x!==id);
  else selectedServiceIds.push(id);
  renderBookServices();
  updateSummaryBar();
}
function getSelectedServices(){ return services.filter(s=>selectedServiceIds.includes(s.id)); }
function calcTotals(){
  const chosen = getSelectedServices();
  const price = chosen.reduce((a,s)=>a+s.price,0);
  const duration = chosen.reduce((a,s)=>a+s.duration,0);
  return {price, duration};
}
function updateSummaryBar(){
  const bar = document.getElementById('summaryBar');
  const {price,duration} = calcTotals();
  if(selectedServiceIds.length){
    bar.style.display='flex';
    document.getElementById('sumPrice').textContent = money(price);
    document.getElementById('sumDuration').textContent = duration+' min';
    document.getElementById('toStep2').disabled = false;
  } else {
    bar.style.display='none';
    document.getElementById('toStep2').disabled = true;
  }
}

/* ---- calendar (booking) ---- */
function renderCalendar(){
  const label = document.getElementById('calMonthLabel');
  const grid = document.getElementById('calGrid');
  const y = bookCalDate.getFullYear(), m = bookCalDate.getMonth();
  label.textContent = bookCalDate.toLocaleDateString('en-US',{month:'long',year:'numeric'});
  const first = new Date(y,m,1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y,m+1,0).getDate();
  let html = ['Su','Mo','Tu','We','Th','Fr','Sa'].map(d=>`<div class="dow">${d}</div>`).join('');
  for(let i=0;i<startDow;i++) html += `<div class="cal-day empty"></div>`;
  for(let d=1; d<=daysInMonth; d++){
    const dateObj = new Date(y,m,d);
    const dateStr = fmtDate(dateObj);
    const past = isPastDate(dateStr);
    const isToday = dateStr===todayStr();
    const isSel = dateStr===selectedDate;
    html += `<div class="cal-day ${past?'disabled':''} ${isToday?'today':''} ${isSel?'selected':''}" ${past?'':`onclick="pickDate('${dateStr}')"`}>${d}</div>`;
  }
  grid.innerHTML = html;
}
function calShift(dir){ bookCalDate.setMonth(bookCalDate.getMonth()+dir); renderCalendar(); }
let takenTimesForSelectedDate = [];
async function pickDate(dateStr){
  selectedDate = dateStr;
  selectedTime = null;
  renderCalendar();
  document.getElementById('toStep3').disabled = true;
  document.getElementById('slotsGrid').innerHTML = '<div class="slots-empty">Loading available times…</div>';
  try{
    const { data, error } = await sb.rpc('get_taken_times', { p_date: dateStr });
    if(error) throw error;
    takenTimesForSelectedDate = data || [];
  }catch(e){
    takenTimesForSelectedDate = [];
    toast('Could not check availability — please retry','error');
  }
  renderSlots();
}
function isSlotBlocked(dateStr, hour){
  return blocked.some(b=>{
    if(b.date===dateStr && b.allDay) return true;
    if(b.date===dateStr && b.hour===hour) return true;
    if(!b.date && b.recurringHour===hour) return true; // recurring e.g. lunch
    return false;
  });
}
function isSlotTaken(dateStr, hour){
  return takenTimesForSelectedDate.includes(fmtHour(hour));
}
function renderSlots(){
  const grid = document.getElementById('slotsGrid');
  if(!selectedDate){ grid.innerHTML = '<div class="slots-empty">Select a date to see open times.</div>'; return; }
  const isToday = selectedDate===todayStr();
  const nowHour = new Date().getHours();
  let html = '';
  let anyOpen = false;
  HOURS.forEach(h=>{
    const blockedSlot = isSlotBlocked(selectedDate,h);
    const taken = isSlotTaken(selectedDate,h);
    const pastToday = isToday && h<=nowHour;
    const disabled = blockedSlot || taken || pastToday;
    if(!disabled) anyOpen = true;
    html += `<button class="slot-btn ${selectedTime===fmtHour(h)?'picked':''}" ${disabled?'disabled':''} onclick="pickTime(${h})">${fmtHour(h)}</button>`;
  });
  grid.innerHTML = html;
  if(!anyOpen) grid.innerHTML += '<div class="slots-empty" style="grid-column:1/-1;">No open times this day — try another date.</div>';
}
function pickTime(h){
  selectedTime = fmtHour(h);
  renderSlots();
  document.getElementById('toStep3').disabled = false;
}

/* ---- step 3 validation / step 4 review ---- */
function reviewStep(){
  const name = document.getElementById('fName').value.trim();
  const phone = document.getElementById('fPhone').value.trim();
  let valid = true;
  document.getElementById('errName').textContent='';
  document.getElementById('errPhone').textContent='';
  document.getElementById('fName').classList.remove('invalid');
  document.getElementById('fPhone').classList.remove('invalid');
  if(name.length<2){ document.getElementById('errName').textContent='Please enter your full name.'; document.getElementById('fName').classList.add('invalid'); valid=false; }
  if(phone.replace(/[^0-9]/g,'').length<7){ document.getElementById('errPhone').textContent='Please enter a valid phone number.'; document.getElementById('fPhone').classList.add('invalid'); valid=false; }
  if(!valid) return;
  renderRecap();
  goToStep(4);
}
function renderRecap(){
  const {price,duration} = calcTotals();
  const chosen = getSelectedServices();
  document.getElementById('recapBox').innerHTML = `
    <div class="recap-row"><span>Client</span><b>${escapeHtml(document.getElementById('fName').value.trim())}</b></div>
    <div class="recap-row"><span>Phone</span><b>${escapeHtml(document.getElementById('fPhone').value.trim())}</b></div>
    <div class="recap-row"><span>Services</span><b>${chosen.map(s=>s.name).join(', ')}</b></div>
    <div class="recap-row"><span>Date</span><b>${fmtDateNice(selectedDate)}</b></div>
    <div class="recap-row"><span>Time</span><b>${selectedTime}</b></div>
    <div class="recap-row"><span>Duration</span><b>${duration} min</b></div>
    <div class="recap-row"><span>Total Price</span><b>${money(price)}</b></div>
  `;
}
function escapeHtml(s){ const d=document.createElement('div'); d.textContent=s; return d.innerHTML; }

async function submitBooking(){
  const btn = document.getElementById('confirmBtn');
  btn.disabled = true; btn.textContent = 'Booking…';
  const {price,duration} = calcTotals();
  const chosen = getSelectedServices();
  const booking = {
    id: 'res_'+Date.now()+'_'+Math.random().toString(36).slice(2,8),
    code: genCode(),
    name: document.getElementById('fName').value.trim(),
    phone: document.getElementById('fPhone').value.trim(),
    services: chosen.map(s=>s.name),
    total_price: price,
    total_duration: duration,
    date: selectedDate,
    time: selectedTime,
    notes: document.getElementById('fNotes').value.trim() || null,
    status: 'confirmed',
  };
  const { error } = await sb.from('bookings').insert(booking);
  btn.disabled = false; btn.textContent = 'Book Appointment';
  if(error){
    toast('Could not save your booking — please try again','error');
    return;
  }
  document.querySelectorAll('.book-panel').forEach(p=>p.style.display='none');
  document.getElementById('confirmScreen').style.display='block';
  document.getElementById('confirmCard').innerHTML = `
    <div class="confirm-code">${booking.code}</div>
    <span class="status-pill status-confirmed">Confirmed</span>
    <div class="recap" style="margin-top:var(--space-3);border:none;background:transparent;padding:0;">
      <div class="recap-row"><span>Customer</span><b>${escapeHtml(booking.name)}</b></div>
      <div class="recap-row"><span>Phone</span><b>${escapeHtml(booking.phone)}</b></div>
      <div class="recap-row"><span>Date</span><b>${fmtDateNice(booking.date)}</b></div>
      <div class="recap-row"><span>Time</span><b>${booking.time}</b></div>
      <div class="recap-row"><span>Services</span><b>${booking.services.join(', ')}</b></div>
      <div class="recap-row"><span>Total Price</span><b>${money(booking.total_price)}</b></div>
    </div>`;
  toast('Booking confirmed — see you soon!','success');
  window.scrollTo({top:0,behavior:'smooth'});
}

/* ================================================================
   CANCEL FLOW
================================================================ */
function switchCancelTab(tab){
  cancelTab = tab;
  document.getElementById('tabPhone').classList.toggle('active', tab==='phone');
  document.getElementById('tabCode').classList.toggle('active', tab==='code');
  document.getElementById('cancelPhoneField').style.display = tab==='phone'?'flex':'none';
  document.getElementById('cancelCodeField').style.display = tab==='code'?'flex':'none';
}
async function lookupBooking(){
  const results = document.getElementById('cancelResults');
  results.innerHTML = '<div class="empty-state">Searching…</div>';
  let matches = [];
  try{
    if(cancelTab==='phone'){
      const v = document.getElementById('cancelPhone').value.trim();
      if(!v){ toast('Enter a phone number','error'); results.innerHTML=''; return; }
      const { data, error } = await sb.rpc('lookup_bookings_by_phone', { p_phone: v });
      if(error) throw error;
      matches = (data||[]).map(bkgFromDb);
    } else {
      const v = document.getElementById('cancelCode').value.trim().toUpperCase();
      if(!v){ toast('Enter a booking code','error'); results.innerHTML=''; return; }
      const { data, error } = await sb.rpc('lookup_bookings_by_code', { p_code: v });
      if(error) throw error;
      matches = (data||[]).map(bkgFromDb);
    }
  }catch(e){
    results.innerHTML = `<div class="empty-state">Something went wrong looking that up — please try again.</div>`;
    return;
  }
  if(!matches.length){
    results.innerHTML = `<div class="empty-state">No matching, active bookings found.</div>`;
    return;
  }
  results.innerHTML = matches.map(b=>`
    <div class="confirm-card" style="margin-top:0;margin-bottom:12px;">
      <div class="confirm-code" style="font-size:20px;">${b.code}</div>
      <span class="status-pill status-${b.status}">${b.status}</span>
      <div class="recap" style="border:none;background:transparent;padding:0;margin-top:var(--space-2);">
        <div class="recap-row"><span>Customer</span><b>${escapeHtml(b.name)}</b></div>
        <div class="recap-row"><span>Date</span><b>${fmtDateNice(b.date)}</b></div>
        <div class="recap-row"><span>Time</span><b>${b.time}</b></div>
        <div class="recap-row"><span>Services</span><b>${b.services.join(', ')}</b></div>
        <div class="recap-row"><span>Total Price</span><b>${money(b.totalPrice)}</b></div>
      </div>
      <button class="btn btn-sm" style="background:var(--error);color:#fff;margin-top:var(--space-2);" onclick='askCancel(${JSON.stringify({id:b.id,phone:b.phone,code:b.code})})'>Cancel This Booking</button>
    </div>
  `).join('');
}
function askCancel(ref){ pendingCancelBooking = ref; openModal('cancelModal'); }
async function confirmCancelBooking(){
  if(!pendingCancelBooking) return;
  try{
    const { error } = await sb.rpc('cancel_booking_public', {
      p_id: pendingCancelBooking.id,
      p_phone: pendingCancelBooking.phone || '',
      p_code: pendingCancelBooking.code || ''
    });
    if(error) throw error;
    toast('Booking cancelled','success');
  }catch(e){
    toast('Could not cancel — please try again','error');
  }
  closeModal('cancelModal');
  lookupBooking();
}

/* ================================================================
   ADMIN
================================================================ */
async function doAdminLogin(){
  const email = document.getElementById('adminEmail').value.trim();
  const pass = document.getElementById('adminPass').value;
  if(!email || !pass){ toast('Enter your email and password','error'); return; }
  const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
  if(error || !data.session){
    toast('Invalid credentials','error');
    return;
  }
  adminSession = true;
  document.getElementById('adminLogin').classList.add('hidden');
  document.getElementById('adminShell').classList.add('active');
  await loadAll(); // reload with authenticated access (sees inactive services too)
  refreshAdmin();
  toast('Welcome back','success');
}
async function adminLogout(){
  await sb.auth.signOut();
  adminSession = false;
  bookings = []; // clear sensitive data from memory
  go('site');
  toast('Logged out');
}

function switchAdminPanel(name){
  document.querySelectorAll('.admin-nav button').forEach(b=>b.classList.toggle('active', b.dataset.panel===name));
  document.querySelectorAll('.admin-panel').forEach(p=>p.classList.remove('active'));
  document.getElementById('panel-'+name).classList.add('active');
  const titles = {dashboard:'Dashboard',reservations:'Reservations',calendar:'Calendar',services:'Services',schedule:'Schedule',completed:'Completed'};
  document.getElementById('adminPanelTitle').textContent = titles[name];
  document.getElementById('adminSidebar').classList.remove('open');
  if(name==='reservations') renderReservations();
  if(name==='services') renderServiceAdmin();
  if(name==='schedule') renderBlockList();
  if(name==='calendar') renderAdminCalendar();
  if(name==='completed') renderCompleted();
}

function refreshAdmin(){
  document.getElementById('adminToday').textContent = new Date().toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'});
  renderDashboard();
  renderReservations();
  renderServiceAdmin();
  renderBlockList();
  renderAdminCalendar();
  renderCompleted();
}

function renderDashboard(){
  const t = todayStr();
  const active = bookings.filter(b=>b.status!=='cancelled');
  const today = active.filter(b=>b.date===t && b.status!=='completed');
  const upcoming = active.filter(b=>b.date>t && b.status!=='completed');
  const completed = bookings.filter(b=>b.status==='completed');
  const pending = active.filter(b=>b.status==='pending');
  const revenue = completed.reduce((a,b)=>a+b.totalPrice,0);
  document.getElementById('statToday').textContent = today.length;
  document.getElementById('statUpcoming').textContent = upcoming.length;
  document.getElementById('statCompleted').textContent = completed.length;
  document.getElementById('statRevenue').textContent = money(revenue);
  document.getElementById('statPending').textContent = pending.length;

  const recent = bookings.slice().sort((a,b)=> new Date(b.createdAt)-new Date(a.createdAt)).slice(0,6);
  document.getElementById('recentBookingsBody').innerHTML = recent.map(b=>`
    <tr class="tr-hover"><td>${escapeHtml(b.name)}</td><td>${b.services.join(', ')}</td><td>${fmtDateNice(b.date)}</td><td>${b.time}</td>
    <td><span class="pill status-${b.status}">${b.status}</span></td></tr>
  `).join('');
  document.getElementById('recentEmpty').style.display = recent.length? 'none':'block';

  renderMiniCal();
}
function renderMiniCal(){
  const now = new Date();
  const y=now.getFullYear(), m=now.getMonth();
  const first = new Date(y,m,1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y,m+1,0).getDate();
  let html = ['S','M','T','W','T','F','S'].map(d=>`<div class="dow">${d}</div>`).join('');
  for(let i=0;i<startDow;i++) html += `<div class="d empty"></div>`;
  for(let d=1; d<=daysInMonth; d++){
    const dateStr = fmtDate(new Date(y,m,d));
    const has = bookings.some(b=>b.date===dateStr && b.status!=='cancelled');
    html += `<div class="d ${has?'has':''}">${d}${has?'<b></b>':''}</div>`;
  }
  document.getElementById('miniCal').innerHTML = html;
}

/* ---- reservations table ---- */
function renderReservations(){
  const search = document.getElementById('resSearch').value.trim().toLowerCase();
  const filter = document.getElementById('resFilter').value;
  const sort = document.getElementById('resSort').value;
  let list = bookings.filter(b=>{
    const matchSearch = !search || b.name.toLowerCase().includes(search) || b.phone.toLowerCase().includes(search);
    const matchFilter = filter==='all' || b.status===filter;
    return matchSearch && matchFilter;
  });
  list.sort((a,b)=>{
    if(sort==='date_desc') return (b.date+b.time).localeCompare(a.date+a.time);
    if(sort==='date_asc') return (a.date+a.time).localeCompare(b.date+b.time);
    if(sort==='price_desc') return b.totalPrice-a.totalPrice;
    if(sort==='price_asc') return a.totalPrice-b.totalPrice;
  });
  const totalPages = Math.max(1, Math.ceil(list.length/RES_PER_PAGE));
  if(resPage>totalPages) resPage = totalPages;
  const pageList = list.slice((resPage-1)*RES_PER_PAGE, resPage*RES_PER_PAGE);

  document.getElementById('resTableBody').innerHTML = pageList.map(b=>`
    <tr class="tr-hover">
      <td>${escapeHtml(b.name)}</td><td>${escapeHtml(b.phone)}</td><td>${b.services.join(', ')}</td>
      <td>${money(b.totalPrice)}</td><td>${fmtDateNice(b.date)}</td><td>${b.time}</td>
      <td><span class="pill status-${b.status}">${b.status}</span></td>
      <td><div class="row-actions">
        <button class="icon-btn" title="View" onclick="viewReservation('${b.id}')">👁</button>
        <button class="icon-btn" title="Complete" onclick="markComplete('${b.id}')" ${b.status==='completed'||b.status==='cancelled'?'disabled':''}>✓</button>
        <button class="icon-btn" title="Cancel" onclick="cancelReservation('${b.id}')" ${b.status==='cancelled'?'disabled':''}>✕</button>
        <button class="icon-btn" title="Delete" onclick="askDeleteRes('${b.id}')">🗑</button>
      </div></td>
    </tr>
  `).join('');
  document.getElementById('resEmpty').style.display = pageList.length? 'none':'block';

  let pagHtml = '';
  for(let i=1;i<=totalPages;i++) pagHtml += `<button class="${i===resPage?'active':''}" onclick="resPage=${i};renderReservations()">${i}</button>`;
  document.getElementById('resPagination').innerHTML = totalPages>1?pagHtml:'';
}
function viewReservation(id){
  const b = bookings.find(x=>x.id===id);
  if(!b) return;
  document.getElementById('viewResContent').innerHTML = `
    <h3>${b.code}</h3>
    <span class="status-pill status-${b.status}" style="margin-top:6px;display:inline-flex;">${b.status}</span>
    <div class="recap" style="margin-top:var(--space-3);">
      <div class="recap-row"><span>Customer</span><b>${escapeHtml(b.name)}</b></div>
      <div class="recap-row"><span>Phone</span><b>${escapeHtml(b.phone)}</b></div>
      <div class="recap-row"><span>Services</span><b>${b.services.join(', ')}</b></div>
      <div class="recap-row"><span>Date</span><b>${fmtDateNice(b.date)}</b></div>
      <div class="recap-row"><span>Time</span><b>${b.time}</b></div>
      <div class="recap-row"><span>Duration</span><b>${b.totalDuration} min</b></div>
      <div class="recap-row"><span>Total Price</span><b>${money(b.totalPrice)}</b></div>
      ${b.notes?`<div class="recap-row"><span>Notes</span><b>${escapeHtml(b.notes)}</b></div>`:''}
    </div>
    <div class="modal-actions"><button class="btn btn-primary" style="flex:1;" onclick="closeModal('viewResModal')">Close</button></div>
  `;
  openModal('viewResModal');
}
async function markComplete(id){
  const { error } = await sb.from('bookings').update({status:'completed'}).eq('id', id);
  if(error){ toast('Could not update — please try again','error'); return; }
  const b = bookings.find(x=>x.id===id);
  if(b) b.status='completed';
  renderReservations(); renderDashboard(); renderCompleted();
  toast('Marked as completed','success');
}
async function cancelReservation(id){
  const { error } = await sb.from('bookings').update({status:'cancelled'}).eq('id', id);
  if(error){ toast('Could not update — please try again','error'); return; }
  const b = bookings.find(x=>x.id===id);
  if(b) b.status='cancelled';
  renderReservations(); renderDashboard();
  toast('Reservation cancelled');
}
function askDeleteRes(id){ pendingDeleteResId=id; openModal('deleteResModal'); }
async function confirmDeleteRes(){
  const { error } = await sb.from('bookings').delete().eq('id', pendingDeleteResId);
  if(error){ toast('Could not delete — please try again','error'); closeModal('deleteResModal'); return; }
  bookings = bookings.filter(x=>x.id!==pendingDeleteResId);
  closeModal('deleteResModal');
  renderReservations(); renderDashboard(); renderCompleted();
  toast('Reservation deleted','success');
}

/* ---- admin calendar ---- */
function renderAdminCalendar(){
  const y = adminCalDate.getFullYear(), m = adminCalDate.getMonth();
  document.getElementById('adminCalLabel').textContent = adminCalDate.toLocaleDateString('en-US',{month:'long',year:'numeric'});
  const first = new Date(y,m,1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y,m+1,0).getDate();
  let html = ['Su','Mo','Tu','We','Th','Fr','Sa'].map(d=>`<div class="dow">${d}</div>`).join('');
  for(let i=0;i<startDow;i++) html += `<div class="cal-day empty"></div>`;
  for(let d=1; d<=daysInMonth; d++){
    const dateStr = fmtDate(new Date(y,m,d));
    const dayBookings = bookings.filter(b=>b.date===dateStr && b.status!=='cancelled');
    const hasCompleted = dayBookings.some(b=>b.status==='completed');
    const hasBooked = dayBookings.some(b=>b.status!=='completed');
    const hasBlocked = blocked.some(b=>b.date===dateStr && b.allDay);
    let color = 'var(--ink-soft)';
    if(hasBlocked) color = 'var(--error)';
    else if(hasCompleted && !hasBooked) color='var(--success)';
    else if(hasBooked) color='var(--gold-deep)';
    html += `<div class="cal-day" style="border:1px solid var(--border);color:${color};font-weight:${dayBookings.length?'700':'400'};" onclick="showAdminDay('${dateStr}')">${d}</div>`;
  }
  document.getElementById('adminCalGrid').innerHTML = html;
}
function adminCalShift(dir){ adminCalDate.setMonth(adminCalDate.getMonth()+dir); renderAdminCalendar(); }
function showAdminDay(dateStr){
  const dayBookings = bookings.filter(b=>b.date===dateStr && b.status!=='cancelled');
  const box = document.getElementById('adminCalDayDetail');
  box.style.display='block';
  if(!dayBookings.length){
    box.innerHTML = `<div class="card-head"><h3>${fmtDateNice(dateStr)}</h3></div><div class="empty-state">No appointments this day.</div>`;
    return;
  }
  box.innerHTML = `<div class="card-head"><h3>${fmtDateNice(dateStr)}</h3></div>` + dayBookings.sort((a,b)=>a.time.localeCompare(b.time)).map(b=>`
    <div class="block-item" style="margin-bottom:8px;">
      <div><b>${b.time} — ${escapeHtml(b.name)}</b><br><span>${b.services.join(', ')}</span></div>
      <span class="pill status-${b.status}">${b.status}</span>
    </div>
  `).join('');
}

/* ---- services admin ---- */
function renderServiceAdmin(){
  document.getElementById('svcAdminGrid').innerHTML = services.map(s=>`
    <div class="svc-admin-card ${s.active?'':'disabled'}">
      <h4>${s.name}</h4>
      <div class="meta">${money(s.price)} · ${s.duration} min</div>
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div class="row-actions">
          <button class="icon-btn" onclick="openServiceEditor('${s.id}')">✎</button>
          <button class="icon-btn" onclick="deleteService('${s.id}')">🗑</button>
        </div>
        <div class="toggle ${s.active?'on':''}" onclick="toggleServiceActive('${s.id}')"></div>
      </div>
    </div>
  `).join('');
}
function openServiceEditor(id){
  editingResId = null;
  document.getElementById('svcEditId').value = id||'';
  if(id){
    const s = services.find(x=>x.id===id);
    document.getElementById('svcModalTitle').textContent='Edit Service';
    document.getElementById('svcName').value=s.name;
    document.getElementById('svcDesc').value=s.desc;
    document.getElementById('svcPrice').value=s.price;
    document.getElementById('svcDurationInput').value=s.duration;
  } else {
    document.getElementById('svcModalTitle').textContent='New Service';
    document.getElementById('svcName').value='';
    document.getElementById('svcDesc').value='';
    document.getElementById('svcPrice').value='';
    document.getElementById('svcDurationInput').value='';
  }
  openModal('serviceModal');
}
async function saveService(){
  const id = document.getElementById('svcEditId').value;
  const name = document.getElementById('svcName').value.trim();
  const desc = document.getElementById('svcDesc').value.trim();
  const price = Number(document.getElementById('svcPrice').value);
  const duration = Number(document.getElementById('svcDurationInput').value);
  if(!name || !price || !duration){ toast('Fill in all fields','error'); return; }
  if(id){
    const { error } = await sb.from('services').update({name, description:desc, price, duration}).eq('id', id);
    if(error){ toast('Could not save — please try again','error'); return; }
    const s = services.find(x=>x.id===id);
    Object.assign(s,{name,desc,price,duration});
  } else {
    const newId = 'svc_'+Date.now();
    const { error } = await sb.from('services').insert({id:newId, name, description:desc, price, duration, active:true});
    if(error){ toast('Could not save — please try again','error'); return; }
    services.push({id:newId, name, desc, price, duration, active:true});
  }
  closeModal('serviceModal');
  renderServiceAdmin();
  renderSiteServices();
  toast('Service saved','success');
}
async function deleteService(id){
  const { error } = await sb.from('services').delete().eq('id', id);
  if(error){ toast('Could not delete — please try again','error'); return; }
  services = services.filter(x=>x.id!==id);
  renderServiceAdmin();
  renderSiteServices();
  toast('Service deleted');
}
async function toggleServiceActive(id){
  const s = services.find(x=>x.id===id);
  const newActive = !s.active;
  const { error } = await sb.from('services').update({active:newActive}).eq('id', id);
  if(error){ toast('Could not update — please try again','error'); return; }
  s.active = newActive;
  renderServiceAdmin();
  renderSiteServices();
}

/* ---- schedule / blocked hours ---- */
function toggleBlockHourField(){
  const allDay = document.getElementById('blockAllDay').value==='yes';
  document.getElementById('blockHourField').style.display = allDay?'none':'block';
}
function openBlockEditor(){
  document.getElementById('blockDate').value='';
  document.getElementById('blockAllDay').value='yes';
  toggleBlockHourField();
  const sel = document.getElementById('blockHour');
  sel.innerHTML = HOURS.map(h=>`<option value="${h}">${fmtHour(h)}</option>`).join('');
  openModal('blockModal');
}
async function saveBlock(){
  const date = document.getElementById('blockDate').value;
  const allDay = document.getElementById('blockAllDay').value==='yes';
  const reason = document.getElementById('blockReason').value;
  if(!date){ toast('Choose a date','error'); return; }
  const hour = allDay ? null : Number(document.getElementById('blockHour').value);
  const newId = 'blk_'+Date.now();
  const { error } = await sb.from('blocked_hours').insert({id:newId, date, all_day:allDay, hour, recurring_hour:null, reason});
  if(error){ toast('Could not block that time — please try again','error'); return; }
  blocked.push({id:newId, date, allDay, hour, recurringHour:null, reason});
  closeModal('blockModal');
  renderBlockList();
  renderAdminCalendar();
  toast('Time blocked','success');
}
async function removeBlock(id){
  const { error } = await sb.from('blocked_hours').delete().eq('id', id);
  if(error){ toast('Could not remove — please try again','error'); return; }
  blocked = blocked.filter(x=>x.id!==id);
  renderBlockList();
  renderAdminCalendar();
  toast('Block removed');
}
function renderBlockList(){
  const list = blocked;
  document.getElementById('blockList').innerHTML = list.map(b=>`
    <div class="block-item">
      <div><b>${b.reason}</b><br><span>${b.date?fmtDateNice(b.date):'Recurring daily'} ${b.allDay?'· All day':(b.hour!=null?'· '+fmtHour(b.hour):'')}</span></div>
      <button class="icon-btn" onclick="removeBlock('${b.id}')">✕</button>
    </div>
  `).join('');
  document.getElementById('blockEmpty').style.display = list.length?'none':'block';
}

/* ---- completed ---- */
function renderCompleted(){
  const list = bookings.filter(b=>b.status==='completed').sort((a,b)=>b.date.localeCompare(a.date));
  document.getElementById('completedBody').innerHTML = list.map(b=>`
    <tr class="tr-hover"><td>${escapeHtml(b.name)}</td><td>${b.services.join(', ')}</td><td>${fmtDateNice(b.date)}</td><td>${money(b.totalPrice)}</td></tr>
  `).join('');
  document.getElementById('completedEmpty').style.display = list.length?'none':'block';
}

/* ================================================================
   INIT
================================================================ */
async function init(){
  try{
    const { data: { session } } = await sb.auth.getSession();
    adminSession = !!session;
  }catch(e){ adminSession = false; }
  await loadAll();
  renderSiteServices();
  triggerReveals();
  // If we land directly on an active admin session (e.g. refreshed
  // while on the admin panel), keep the dashboard rendered correctly.
  if(adminSession && document.getElementById('adminShell').classList.contains('active')){
    refreshAdmin();
  }
}
init();
