import {initializeApp,deleteApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  initializeAuth,inMemoryPersistence,createUserWithEmailAndPassword,deleteUser,
  GoogleAuthProvider,reauthenticateWithPopup,sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {collection,doc,onSnapshot,setDoc,updateDoc,deleteDoc,serverTimestamp}
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const ownerId = 'dDcYQljmYFR1gq6cD0lG3wBaHys2';
const ownerEmail = '2falilh2@gmail.com';
export const isOwner = user => user?.uid === ownerId && user.email?.toLowerCase() === ownerEmail;

const descriptions = {
  workshops:'تشمل إدارة جميع الورش وحذفها وحذف المسجلين والاستبيانات والأسئلة والشهادات والصور',
  notifications:'إشعارات التسجيل من جميع الأقسام',
  global_db:'يجمع سجلات الأقسام المسموح بها فقط',
  settings:'التحكم في وضع الصيانة وتغيير كلمة مرور الموظف نفسه'
};

function errorText(error) {
  const messages = {
    'auth/email-already-in-use':'البريد مسجل مسبقًا. اختر «حساب موجود» لربطه باللوحة.',
    'auth/invalid-email':'تحقق من عنوان البريد الإلكتروني.',
    'auth/weak-password':'اختر كلمة مرور أقوى.',
    'auth/popup-blocked':'اسمح بفتح نافذة Google ثم أعد المحاولة.',
    'auth/user-mismatch':'اختر حساب المدير الرئيسي في نافذة Google.',
    'auth/popup-closed-by-user':'أُغلقت نافذة التحقق قبل إتمام العملية.',
    'permission-denied':'تعذّر الوصول إلى سجل الإدارة. تحقق من نشر قواعد الصلاحيات.',
    'directory':'تعذّر الوصول إلى مستخدمي المشروع. تحقق من صلاحيات Firebase Authentication في حساب Google، أو اربط الحساب بمعرّفه.',
    'rollback':'تم إنشاء حساب المصادقة دون صلاحيات. اربطه من «حساب موجود».'
  };
  return messages[error.code] || 'تعذّر تنفيذ العملية. تحقق من الاتصال والصلاحيات ثم أعد المحاولة.';
}

// The secondary app uses memory only. Creating a staff user never replaces the owner's session.
async function provision(auth,email,password,save) {
  const app = initializeApp(auth.app.options,'panel-create-'+crypto.randomUUID());
  try {
    const secondary = initializeAuth(app,{persistence:inMemoryPersistence});
    const {user} = await createUserWithEmailAndPassword(secondary,email,password);
    try {
      await save(user.uid);
    } catch (error) {
      try { await deleteUser(user); } catch { throw {code:'rollback'}; }
      throw error;
    }
  } finally { await deleteApp(app); }
}

// A short-lived Google credential is requested only for project-wide Auth operations.
async function projectAccess(auth) {
  if (!isOwner(auth.currentUser)) throw {code:'permission-denied'};
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/identitytoolkit');
  provider.setCustomParameters({login_hint:ownerEmail});
  const result = await reauthenticateWithPopup(auth.currentUser,provider);
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!token || !isOwner(result.user)) throw {code:'directory'};
  const base = 'https://identitytoolkit.googleapis.com/v1/projects/'+auth.app.options.projectId+'/accounts:';
  return async (method,body) => {
    if (!isOwner(auth.currentUser)) throw {code:'permission-denied'};
    const response = await fetch(base+method,{
      method:body?'POST':'GET', cache:'no-store',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body ? JSON.stringify(body) : undefined
    });
    if (!response.ok) throw {code:'directory'};
    return response.json();
  };
}

export function createAccounts({db,auth,showModal,closeModal,toast,esc,escA,routes}) {
  const options = routes.filter(r=>!['home','accounts'].includes(r.id));
  const accounts = collection(db,'admin_accounts');
  let records = [], directory = [], unsubscribe, view;
  const ref = uid => doc(accounts,uid);
  const owner = {uid:ownerId,name:'المدير الرئيسي',email:ownerEmail,enabled:true};
  function leave() {
    unsubscribe?.();
    unsubscribe = null;
    view?.replaceChildren();
    records = [];
    directory = [];
    view = null;
  }

  function open(el) {
    leave();
    if (!isOwner(auth.currentUser)) return;
    view = el;
    el.innerHTML = `
      <div class="access-head">
        <div><h1>الحسابات والصلاحيات</h1>
          <p class="page-sub">إدارة الحسابات والحذف في بقية الأقسام متاحان لك وحدك. صلاحية ورش العمل تشمل الحذف داخل القسم.</p></div>
        <div class="access-actions">
          <button class="btn btn-outline" id="linkStaff">حساب موجود</button>
          <button class="btn btn-primary" id="newStaff">+ حساب جديد</button>
        </div>
      </div>
      <div class="access-toolbar">
        <input type="search" aria-label="البحث في الحسابات" placeholder="ابحث بالاسم أو البريد الإلكتروني">
        <select aria-label="حالة الحساب"><option value="">كل الحسابات</option><option value="on">نشط</option><option value="off">موقوف</option></select>
        <span role="status">جارٍ التحميل…</span>
      </div>
      <div class="access-list"></div>`;
    el.querySelector('#newStaff').onclick = () => editor('new');
    el.querySelector('#linkStaff').onclick = () => editor('link');
    el.querySelector('input').oninput = el.querySelector('select').onchange = render;
    el.querySelectorAll('button').forEach(b=>b.disabled=true);
    unsubscribe = onSnapshot(accounts, {includeMetadataChanges:true}, snap => {
      if (view!==el || snap.metadata.fromCache) return;
      records = snap.docs.filter(d=>d.id!==ownerId).map(d=>({...d.data(),uid:d.id}))
        .sort((a,b)=>a.name.localeCompare(b.name,'ar'));
      el.querySelectorAll('.access-head button').forEach(b=>b.disabled=false);
      render();
    }, error => {
      el.querySelector('[role=status]').textContent = errorText(error);
      el.querySelector('.access-list').replaceChildren();
    });
  }

  function render() {
    if (!view || !isOwner(auth.currentUser)) return;
    const term = view.querySelector('input').value.trim().toLowerCase();
    const status = view.querySelector('select').value;
    const list = view.querySelector('.access-list');
    const visible = [owner,...records].filter(a =>
      (a.name+' '+a.email).toLowerCase().includes(term) && (!status || (a.enabled?'on':'off')===status));
    view.querySelector('[role=status]').textContent = 'عدد الحسابات  '+visible.length;
    list.replaceChildren();
    if (!visible.length) list.textContent = 'لا توجد حسابات مطابقة.';
    for (const a of visible) {
      const main = a.uid===ownerId;
      const row = document.createElement('article');
      row.className = 'access-row';
      row.innerHTML = `
        <div class="access-person"><strong>${esc(a.name)}</strong><bdi dir="ltr">${esc(a.email)}</bdi></div>
        <div class="access-scope">${main?'جميع الأقسام والحذف':options.filter(r=>a.sections.includes(r.id)).map(r=>r.label).join('، ')}</div>
        <span class="access-status ${a.enabled?'':'off'}">${a.enabled?'نشط':'موقوف'}</span>
        ${main?'<span class="access-self">حسابك</span>':'<button class="btn btn-outline">إدارة الحساب</button>'}`;
      if (!main) row.querySelector('button').onclick=()=>editor('edit',a);
      list.append(row);
    }
  }

  function editor(mode,a={}) {
    if (!isOwner(auth.currentUser)) return;
    const edit=mode==='edit', link=mode==='link', fresh=mode==='new';
    const title=edit?'إدارة الحساب':link?'ربط حساب موجود':'إنشاء حساب جديد';
    showModal(`
      <form id="accessForm">
        <div class="modal-head"><h2>${title}</h2><button type="button" data-close class="close-btn" aria-label="إغلاق">×</button></div>
        ${link?`<div class="access-link">
          <button type="button" class="btn btn-outline" id="fetchDirectory">عرض حسابات Firebase عبر Google</button>
          <select id="directorySelect" aria-label="الحسابات غير المرتبطة" hidden></select>
          <label class="field">معرّف المستخدم في Firebase (UID)<input name="uid" dir="ltr" required maxlength="128" pattern="[A-Za-z0-9_\\-]+" autocomplete="off"></label>
          <small>اختر من القائمة أو أدخل المعرّف والبريد من صفحة Authentication. الربط يتيح دخول لوحة الإدارة فقط.</small>
        </div>`:''}
        <div class="access-fields">
          <label class="field">الاسم<input name="display" maxlength="100" required value="${escA(a.name||'')}" autocomplete="off"></label>
          <label class="field">البريد الإلكتروني<input name="email" dir="ltr" type="email" required value="${escA(a.email||'')}" ${edit?'readonly':''} autocomplete="off"></label>
        </div>
        ${fresh?`<label class="field">كلمة المرور<input name="password" dir="ltr" type="password" minlength="10" maxlength="128" required autocomplete="new-password" placeholder="١٠ أحرف على الأقل"></label>`:''}
        <label class="access-enabled"><input type="checkbox" name="enabled" role="switch" ${a.enabled!==false?'checked':''}> السماح بدخول لوحة الإدارة</label>
        <fieldset><legend>الأقسام المتاحة</legend>
          <div class="access-options">${options.map(r=>`
            <label><input type="checkbox" name="section" value="${r.id}" ${a.sections?.includes(r.id)?'checked':''}>
              <span>${r.label}${descriptions[r.id]?`<small>${descriptions[r.id]}</small>`:''}</span>
            </label>`).join('')}</div>
        </fieldset>
        ${edit?`<div class="access-more">
          <button type="button" id="resetStaff">إرسال رابط تعيين كلمة المرور</button>
          <button type="button" id="removeStaff">حذف من الإدارة</button>
        </div>`:''}
        <p role="alert"></p>
        <div class="access-footer">
          <button type="submit" class="btn btn-primary">${fresh?'إنشاء الحساب':link?'ربط الحساب':'حفظ التعديلات'}</button>
          <button type="button" class="btn btn-ghost" data-close>إلغاء</button>
        </div>
      </form>`);
    const form=document.getElementById('accessForm'), fields=form.elements;
    const error=form.querySelector('[role=alert]');
    const fail=message=>{ error.textContent=message; error.scrollIntoView({block:'nearest'}); };
    const busy=async task=>{
      if (form.ariaBusy==='true' || !isOwner(auth.currentUser)) return;
      form.ariaBusy='true';
      error.textContent='';
      form.querySelectorAll('button').forEach(b=>b.disabled=true);
      try { await task(); } catch(e) {fail(errorText(e));}
      finally {
        form.ariaBusy='false';
        form.querySelectorAll('button').forEach(b=>b.disabled=false);
      }
    };
    if (link) {
      const select=fields.directorySelect;
      fields.fetchDirectory.onclick=()=>busy(async()=>{
        const request=await projectAccess(auth);
        let page='', users=[];
        do {
          const data=await request('batchGet?maxResults=1000'+(page?'&nextPageToken='+encodeURIComponent(page):''));
          users.push(...(data.users||[]).filter(u=>u.email && u.localId!==ownerId && !u.disabled &&
            !records.some(r=>r.uid===u.localId)).map(u=>({uid:u.localId,email:u.email,name:u.displayName||''})));
          page=data.nextPageToken;
        } while(page);
        directory=users;
        select.replaceChildren(new Option(users.length?'اختر حسابًا':'لا توجد حسابات متاحة للربط',''));
        users.forEach((u,i)=>select.add(new Option(u.email,String(i))));
        select.hidden=false;
      });
      select.onchange=()=>{
        const user=directory[select.value];
        fields.uid.value=user?.uid||'';
        fields.email.value=user?.email||'';
        fields.display.value=user?.name||'';
      };
    }
    if (edit) {
      fields.resetStaff.onclick=()=>busy(async()=>{
        if (!confirm('إرسال رابط تعيين كلمة المرور إلى '+a.email+'؟')) return;
        await sendPasswordResetEmail(auth,a.email);
        toast('تم طلب إرسال الرابط إلى بريد الحساب');
      });
      fields.removeStaff.onclick=()=>remove(a);
    }
    form.onsubmit=event=>{
      event.preventDefault();
      busy(async()=>{
        const name=fields.display.value.trim(), email=fields.email.value.trim().toLowerCase();
        const sections=new FormData(form).getAll('section');
        if (!name || !sections.length) return fail('أدخل الاسم واختر قسمًا واحدًا على الأقل.');
        if (email===ownerEmail || a.uid===ownerId) return fail('حساب المدير الرئيسي محمي.');
        const changes={name,sections,enabled:fields.enabled.checked,updatedAt:serverTimestamp()};
        if (edit) await updateDoc(ref(a.uid),changes);
        else {
          const save=uid=>setDoc(ref(uid),{...changes,email,managed:fresh,createdAt:serverTimestamp()});
          if (fresh) {
            await provision(auth,email,fields.password.value,save);
            fields.password.value='';
          } else {
            const uid=fields.uid.value.trim();
            if (!uid || uid===ownerId || records.some(r=>r.uid===uid||r.email===email)) return fail('الحساب مرتبط بالفعل أو المعرّف غير صالح.');
            await save(uid);
          }
        }
        if (form.isConnected) closeModal();
        toast(edit?'حُفظت صلاحيات الحساب':'تمت إضافة الحساب إلى الإدارة');
      });
    };
  }

  function remove(a) {
    if (!isOwner(auth.currentUser) || a.uid===ownerId) return;
    showModal(`<div id="removeAccess">
      <h2>حذف حساب الإدارة</h2>
      <p>سيفقد <bdi>${esc(a.email)}</bdi> الدخول إلى لوحة الإدارة. ستبقى سجلات الجمعية محفوظة.</p>
      ${a.managed?'<label><input type="checkbox"> حذف حساب Firebase Authentication نهائيًا أيضًا. سيفقد الدخول إلى جميع خدمات المشروع، ويتطلب هذا تأكيد هويتك عبر Google.</label>':''}
      <p role="alert"></p>
      <div class="access-footer"><button class="btn btn-danger" id="confirmRemove">حذف من الإدارة</button>
      <button class="btn btn-ghost" data-close>إلغاء</button></div>
    </div>`);
    const dialog=document.getElementById('removeAccess'), button=dialog.querySelector('#confirmRemove');
    const permanent=dialog.querySelector('input');
    if(permanent) permanent.onchange=()=>button.textContent=permanent.checked?'حذف نهائي من جميع الخدمات':'حذف من الإدارة';
    button.onclick=async()=>{
      if (!isOwner(auth.currentUser) || a.uid===ownerId) return;
      button.disabled=true;
      try {
        if(a.managed && permanent?.checked){
          const request=await projectAccess(auth);
          await updateDoc(ref(a.uid),{enabled:false,updatedAt:serverTimestamp()});
          await request('delete',{localId:a.uid});
        }
        await deleteDoc(ref(a.uid));
        if(dialog.isConnected) closeModal();
        toast('تم حذف الحساب من الإدارة');
      } catch(e) {
        dialog.querySelector('[role=alert]').textContent=errorText(e);
        button.disabled=false;
      }
    };
  }
  return {open,leave};
}
