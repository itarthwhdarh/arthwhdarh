import { collection, doc, onSnapshot, orderBy, query, updateDoc, where }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const statuses = {new:'جديدة', pending:'قيد المتابعة', done:'تمت المعالجة'};
const dateFormat = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', {dateStyle:'medium', timeStyle:'short'});
const digits = text => text.replace(/[٠-٩۰-۹]/g, c => c.charCodeAt(0) % 16);
const pageSize = 20;

export function createInbox(db, esc, toast, onCount) {
  const messages = collection(db, 'contact_messages');
  const view = document.getElementById('view-inbox');
  let stopCount, stopList;

  function watch() {
    if (stopCount) return;
    stopCount = onSnapshot(query(messages, where('status','==','new')),
      snapshot => onCount(snapshot.size), () => {
        stopCount = null;
        onCount(null);
      });
  }

  function leave() {
    stopList?.();
    stopList = null;
    view.replaceChildren();
  }

  function stop() {
    leave();
    stopCount?.();
    stopCount = null;
    onCount(0);
  }

  function open() {
    leave();
    watch();
    view.innerHTML = `
      <h1>رسائل التواصل</h1>
      <div class="inbox-tools">
        <input type="search" aria-label="البحث في الرسائل" placeholder="ابحث بالاسم أو الجوال أو عنوان الرسالة">
        <select aria-label="تصفية حسب الحالة">
          <option value="">كل الحالات</option>
          ${Object.entries(statuses).map(([key,label]) => `<option value="${key}">${label}</option>`).join('')}
        </select>
      </div>
      <p class="inbox-count" role="status">جارٍ تحميل الرسائل…</p>
      <div class="inbox-list"></div>
      <div class="inbox-pages"></div>`;
    const search = view.querySelector('input');
    const filter = view.querySelector('select');
    const count = view.querySelector('.inbox-count');
    const list = view.querySelector('.inbox-list');
    const pages = view.querySelector('.inbox-pages');
    let rows = [], page = 0, ready = false;

    function render() {
      if (!ready) return;
      const term = digits(search.value.trim().toLowerCase());
      const matches = rows.filter(({data:m}) =>
        (!filter.value || filter.value === m.status) &&
        (!term || [m.name,m.phone,m.phone.replace(/^\+966/,'0'),m.subject,m.body]
          .some(value => digits(value.toLowerCase()).includes(term))));
      const total = Math.ceil(matches.length / pageSize);
      page = Math.max(0, Math.min(page, total - 1));
      count.textContent = matches.length ? 'عدد الرسائل  ' + matches.length :
        (rows.length ? 'لا توجد رسائل مطابقة.' : 'لم تصل رسائل بعد.');
      const expanded = new Set([...list.querySelectorAll('details[open]')].map(item => item.dataset.id));
      list.replaceChildren();
      for (const {ref,data:m} of matches.slice(page * pageSize, (page+1) * pageSize)) {
        const item = document.createElement('details');
        item.dataset.id = ref.id;
        item.open = expanded.has(ref.id);
        item.className = 'inbox-item';
        item.innerHTML = `
          <summary>
            <span class="inbox-title"><strong>${esc(m.subject)}</strong><span>${esc(m.name)}</span></span>
            <time>${dateFormat.format(m.createdAt.toDate())}</time>
            <span class="inbox-state ${m.status}">${statuses[m.status]}</span>
          </summary>
          <div class="inbox-content">
            <a dir="ltr" href="tel:${m.phone}">${m.phone}</a>
            <p dir="auto">${esc(m.body)}</p>
            <label>حالة الرسالة
              <select>${Object.entries(statuses).map(([key,label]) =>
                `<option value="${key}" ${key===m.status?'selected':''}>${label}</option>`).join('')}</select>
            </label>
          </div>`;
        const select = item.querySelector('select');
        select.addEventListener('change', async () => {
          select.disabled = true;
          try {
            await updateDoc(ref, {status:select.value});
            toast('تم تحديث حالة الرسالة');
          } catch {
            select.value = m.status;
            toast('تعذر تحديث حالة الرسالة', 'err');
          } finally { select.disabled = false; }
        });
        list.append(item);
      }
      pages.innerHTML = total > 1 ? `
        <button class="btn btn-ghost" ${page===0?'disabled':''}>السابق</button>
        <span>${page+1} من ${total}</span>
        <button class="btn btn-ghost" ${page===total-1?'disabled':''}>التالي</button>` : '';
      pages.querySelectorAll('button').forEach((button,i) => button.onclick = () => {
        page += i ? 1 : -1;
        render();
        search.focus();
      });
    }

    search.oninput = filter.onchange = () => { page = 0; render(); };
    stopList = onSnapshot(query(messages,orderBy('createdAt','desc')), {includeMetadataChanges:true}, snapshot => {
      if (snapshot.metadata.fromCache && snapshot.empty && !ready) {
        count.textContent = 'بانتظار الاتصال بقاعدة البيانات…';
        return;
      }
      rows = snapshot.docs.map(d => ({ref:d.ref, data:d.data()}));
      ready = true;
      render();
    }, error => {
      ready = false;
      list.replaceChildren();
      pages.replaceChildren();
      count.classList.add('inbox-error');
      count.textContent = error.code === 'permission-denied'
        ? 'تعذّر عرض الرسائل لأن الحساب الحالي لا يملك صلاحية قراءتها. بعد تحديث الصلاحيات اضغط «إعادة المحاولة».'
        : 'تعذّر تحميل الرسائل. تحقق من الاتصال ثم أعد المحاولة.';
      const retry = document.createElement('button');
      retry.className = 'btn btn-ghost';
      retry.textContent = 'إعادة المحاولة';
      retry.onclick = open;
      count.append(retry);
    });
  }
  return {watch, open, leave, stop};
}
