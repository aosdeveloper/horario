      const CONFIG = {

        latitude: -32.889,
        longitude: -68.845,
        solarTimeZone: "America/Argentina/Mendoza",
        holidayApi: "https://date.nager.at/api/v3/PublicHolidays",
        country: "AR",
        timeApis: [
          "https://utctime.app/api/now",
          "https://gateway.timeapi.world/timezone/Etc/UTC"
        ],
        cacheHours: 24,
        refreshInterval: 5 * 60 * 1000
      };

      const weekdays = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
      const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

      const diffContainer = document.getElementById("diff");
      const sunriseContainer = document.getElementById("sunrise");
      const sunsetContainer = document.getElementById("sunset");
      let calendarRenderVersion = 0;
      let lastRenderedLocalDate = getLocalDateKey();
      function getLocalDateKey(date = new Date()) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
      }
      /* ------------- RELOJ ------------- */
      const timeContainer=document.querySelector('.time-container');
      const dateContainer=document.querySelector('.date');
      const tzContainer=document.getElementById('timezone');
      function fitTime() {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        const style = getComputedStyle(timeContainer);
        context.font = `${style.fontWeight} 100px ${style.fontFamily}`;
        const width = context.measureText(timeContainer.textContent).width;
        if (width) timeContainer.style.fontSize = `${timeContainer.clientWidth * 95 / width}px`;
      }
      window.addEventListener('resize', fitTime);
      if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fitTime).observe(timeContainer);
      if (document.fonts) document.fonts.ready.then(fitTime);
      function updateTime(){
        const n = new Date();
        timeContainer.textContent = n.toLocaleTimeString('es-ES', { hour12: false });
        fitTime();
        dateContainer.textContent = `${weekdays[n.getDay()][0].toUpperCase() + weekdays[n.getDay()].slice(1)}: ${String(n.getDate()).padStart(2, "0")}/${months[n.getMonth()]}/${n.getFullYear()}`;
        tzContainer.textContent = Intl.DateTimeFormat().resolvedOptions().timeZone;

        const currentLocalDate = getLocalDateKey(n);
        if (lastRenderedLocalDate !== currentLocalDate) {
          lastRenderedLocalDate = currentLocalDate;
          renderCalendar();
        }

        setTimeout(updateTime, 1000);
      }
      updateTime();
      const { classify, getSolarTimes } = window.HorarioUtils;

      async function getNTPTime() {
        for (const timeApi of CONFIG.timeApis) {
          try {
            const response = await fetch(timeApi);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            const timestamp = data.unix_ms
              ?? (Number.isFinite(data.unixtime) ? data.unixtime * 1000 : null)
              ?? new Date(data.utc_iso ?? data.datetime).getTime();
            if (Number.isFinite(timestamp)) return timestamp;
          } catch (error) {
            console.warn(`No se pudo consultar ${timeApi}:`, error);
          }
        }

        return Date.now();
      }

      function updateSolarTimes() {
        const { sunrise, sunset } = getSolarTimes(
          new Date(), CONFIG.latitude, CONFIG.longitude, CONFIG.solarTimeZone
        );
        sunriseContainer.textContent = sunrise ?? "-";
        sunsetContainer.textContent = sunset ?? "-";
      }

      async function updateNTP() {
        try {
          const ntpTime = await getNTPTime();
          diffContainer.textContent = ((ntpTime - Date.now()) / 1000).toFixed(3);
        } catch (error) {
          console.error("No se pudo actualizar NTP:", error);
          diffContainer.textContent = "Error al obtener datos.";
        }
        setTimeout(updateNTP, CONFIG.refreshInterval);
      }

      /* ------------- THEME ------------- */
      const themeColorMeta = document.querySelector('meta[name="theme-color"]');
      const themeToggle = document.getElementById('themeToggle');

      function syncThemeColor(theme) {
        if (themeColorMeta) {
          themeColorMeta.setAttribute('content', theme === 'dark-mode' ? '#101923' : '#f2f6f7');
        }
      }

      function updateThemeToggle(theme) {
        const dark = theme === 'dark-mode';
        const label = dark ? 'Activar modo claro' : 'Activar modo oscuro';
        themeToggle.setAttribute('aria-label', label);
        themeToggle.setAttribute('title', label);
      }

      function toggleTheme() {
        const body = document.body;
        const dark = body.classList.contains('light-mode');
        const theme = dark ? 'dark-mode' : 'light-mode';

        body.classList.replace(dark ? 'light-mode' : 'dark-mode', theme);
        themeToggle.classList.replace(dark ? 'btn-success' : 'btn-secondary', dark ? 'btn-secondary' : 'btn-success');
        updateThemeToggle(theme);
        syncThemeColor(theme);
        localStorage.setItem('theme', body.className);
      }

      themeToggle.addEventListener('click', toggleTheme);
      window.addEventListener('load', () => {
        const saved = localStorage.getItem('theme') || 'light-mode';
        document.body.className = saved;
        updateThemeToggle(saved);
        syncThemeColor(saved);
      });

      /* ------------- FERIADOS ------------- */
      const { holidayApi, country, cacheHours } = CONFIG;
      const cache={
        load:y=>{const d=localStorage.getItem('holidays_'+y);if(!d) return null;try{const {ts,map}=JSON.parse(d);return Date.now()-ts<cacheHours*3600*1000?map:null}catch(e){return null}},
        save:(y,m)=>localStorage.setItem('holidays_'+y,JSON.stringify({ts:Date.now(),map:m}))
      };
      const holidaysByYear={};
      async function fetchHolidays(y){
        if(holidaysByYear[y]) return holidaysByYear[y];
        const c=cache.load(y);if(c){holidaysByYear[y]=c;return c;}
        try{
          const r=await fetch(`${holidayApi}/${y}/${country}`);
          if(!r.ok) throw new Error(`HTTP ${r.status}`);
          const d=await r.json();
          if(!Array.isArray(d)) throw new Error('Respuesta de feriados inválida');
          const map={};d.forEach(h=>map[h.date]=h.localName||h.name);
          holidaysByYear[y]=map;cache.save(y,map);return map;
        }catch(err){console.error('No se pudieron consultar los feriados:',err);throw err;}
      }
      /* ------------- CALENDARIO ------------- */
      let monthOffset=0;
      const calTitle=document.getElementById('calendar-title');
      document.getElementById('prevYear').onclick=()=>{monthOffset-=12;renderCalendar();};
      document.getElementById('nextYear').onclick=()=>{monthOffset+=12;renderCalendar();};
      document.getElementById('prevMonth').onclick=()=>{monthOffset--;renderCalendar();};
      document.getElementById('nextMonth').onclick=()=>{monthOffset++;renderCalendar();};
      document.getElementById('goToday').onclick=event=>{
        const button=event.currentTarget;
        button.classList.remove('today-clicked');
        void button.offsetWidth;
        button.classList.add('today-clicked');
        monthOffset=0;
        renderCalendar();
      };

      const holidayStatus=document.getElementById('holidayStatus');
      const retryHolidays=document.getElementById('retryHolidays');
      retryHolidays.onclick=()=>renderCalendar();
      const selectedHoliday=document.getElementById('selectedHoliday');
      let displayedHolidays={};
      document.getElementById('calendar').addEventListener('click', event=>{
        const button=event.target.closest('[data-holiday-date]');
        if(!button) return;
        const date=button.dataset.holidayDate;
        const [year,month,day]=date.split('-').map(Number);
        const label=new Date(year,month-1,day).toLocaleDateString('es-AR',{weekday:'long',day:'numeric',month:'long'});
        selectedHoliday.textContent=`${label}: ${displayedHolidays[date]}${date < getLocalDateKey() ? " (Ya pasó)" : date === getLocalDateKey() ? " (Hoy)" : ""}`;
        selectedHoliday.hidden=false;
      });

      function renderCalendar() {
        return renderCalendarInternal(++calendarRenderVersion);
      }

      async function renderCalendarInternal(version){
        const today=new Date();
        const todayKey=getLocalDateKey(today);
        const first=new Date(today.getFullYear(),today.getMonth()+monthOffset,1);
        const y=first.getFullYear(),m=first.getMonth();
        const monthName=`${months[m]} ${y}`;
        calTitle.textContent=monthName.charAt(0).toUpperCase()+monthName.slice(1);
        const fullMonth=first.toLocaleDateString('es-AR',{month:'long'});
        document.getElementById('holiday-list-title').textContent=`Feriados del mes · ${fullMonth.charAt(0).toUpperCase()+fullMonth.slice(1)} ${y}`;

        holidayStatus.textContent='Consultando feriados…';
        retryHolidays.hidden=true;
        selectedHoliday.hidden=true;
        document.getElementById('holidayList').innerHTML='<li class="holiday-list-empty">Consultando feriados…</li>';
        let holidayMap;
        try {
          holidayMap=await fetchHolidays(y);
          if(version!==calendarRenderVersion) return;
          holidayStatus.textContent='';
        } catch (error) {
          if(version!==calendarRenderVersion) return;
          holidayMap={};
          holidayStatus.textContent='No se pudieron cargar los feriados. Revisá tu conexión e intentá nuevamente.';
          retryHolidays.hidden=false;
        }
        displayedHolidays=holidayMap;
        const wdays = weekdays;
        let html="<table class='table table-bordered text-center'><thead class='table-light'><tr>"+wdays.map(d=>`<th>${d}</th>`).join('')+"</tr></thead><tbody><tr>";

        const firstWeekday = first.getDay();           // 0 = domingo, 1 = lunes…

        const daysPrev = new Date(y, m, 0).getDate();
        for (let i = 0; i < firstWeekday; i++) {
          const dayNum = daysPrev - firstWeekday + i + 1; // 30,31… según corresponda
          html += `<td class='prev-month'>${dayNum}</td>`;
        }

        const daysInMonth=new Date(y,m+1,0).getDate();
        const listMonth=[];
        for(let d=1;d<=daysInMonth;d++){
          const dateStr=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
          const name=holidayMap[dateStr];
          let cls=[],type="";
          const past=dateStr < todayKey, isToday=dateStr === todayKey;
          if(name){
            type=classify(name);
            cls.push('holiday-'+type);
            if(past) cls.push('holiday-past');
            listMonth.push({day:d,name,type,past,isToday,weekday:new Date(y,m,d).toLocaleDateString('es-AR',{weekday:'long'})});
          }
          if(isToday) cls.push('today');
          const status=past?' (Ya pasó)':isToday?' (Hoy)':'';
          html+=name?`<td class='${cls.join(' ')}'><button type='button' class='holiday-day-button' data-holiday-date='${dateStr}' aria-label='Ver feriado del ${d} de ${months[m]}${status}'><span>${d}</span></button></td>`:`<td class='${cls.join(' ')}'><span>${d}</span></td>`;
          if((firstWeekday+d)%7===0 && d!==daysInMonth) html+='</tr><tr>';
        }

        // Días mes siguiente
        const filled=(firstWeekday+daysInMonth)%7;
        for(let i=1;i<=((7-filled)%7);i++){html+=`<td class='next-month'>${i}</td>`;}

        html+='</tr></tbody></table>';
        document.getElementById('calendar').innerHTML=html;

        renderHolidayList(listMonth, !!holidayStatus.textContent);
        updateNextHolidayInfo();
      }

      function renderHolidayList(list, failed=false){
        const ul=document.getElementById('holidayList');
        ul.innerHTML=list.length?list.map(it=>{
          const state=it.past?' is-past':it.isToday?' is-today':'';
          const icon=it.past?'past':it.type;
          const badge=it.past?"<span class='holiday-state'>Ya pasó</span>":it.isToday?"<span class='holiday-state'>Hoy</span>":"";
          return `<li class='holiday-list-item${state}'><span class='holiday-list-day bullet-${icon}' aria-label='Día ${it.day}'>${it.day}</span><span class='holiday-list-name'><span class='holiday-list-weekday'>${it.weekday}</span>${it.name}</span>${badge}</li>`;
        }).join(''):`<li class="holiday-list-empty">${failed?'No se pudo cargar el listado.':'Sin feriados este mes'}</li>`;
      }

      async function updateNextHolidayInfo(){
        const card=document.getElementById('nextHolidayCard');
        card.textContent='Consultando próximo feriado…';
        const today=new Date();
        let cur=new Date(today);
        for(let i=0;i<400;i++){ // buscar próximo dentro de ~1 año
          const y=cur.getFullYear(),m=cur.getMonth(),d=cur.getDate();
          let map;
          try { map=await fetchHolidays(y); }
          catch (error) { card.textContent='No se pudo consultar el próximo feriado.'; return; }
          const dateStr=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
          if(map[dateStr]){
            const diff=Math.round((cur-today)/(1000*60*60*24));
            const name=map[dateStr];
            const type=classify(name);
            const monthTxt=months[m];
            const weekday=cur.toLocaleDateString('es-AR', {weekday:'long'});
            card.innerHTML=`<div class='holiday-date circle-${type}' aria-label='${weekday} ${d} de ${monthTxt}'><span class='holiday-weekday'>${weekday}</span><span class='holiday-day'>${d}</span><span class='holiday-month'>${monthTxt}</span></div><div class='holiday-details'><p class='holiday-label'>Próximo feriado</p><p class='holiday-count'>${diff === 0 ? 'Es hoy' : `Faltan ${diff} día${diff!==1?'s':''}`}</p><p class='holiday-title'>${name}</p></div>`;
            return;
          }
          cur.setDate(cur.getDate()+1);
        }
        card.textContent='No se encontró próximo feriado';
      }
      setInterval(renderCalendar, CONFIG.refreshInterval);
      // Inicializar
      renderCalendar();
      updateSolarTimes();
      setInterval(updateSolarTimes, 60 * 1000);
      updateNTP();

      /* ------------- PWA ------------- */
      let deferredInstallPrompt = null;
      const installBtn = document.getElementById("installAppBtn");

      window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        deferredInstallPrompt = event;
        installBtn.classList.remove("d-none");
      });

      installBtn.addEventListener("click", async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        installBtn.classList.add("d-none");
      });

      window.addEventListener("appinstalled", () => {
        deferredInstallPrompt = null;
        installBtn.classList.add("d-none");
      });

      // El registro y la comprobación de versiones se gestionan en horario-update.js.
