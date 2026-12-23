const form = document.getElementById('contact-form');
const result = document.getElementById('contact-result');
const button = form.querySelector('button');
const fields = [...form.querySelectorAll('input,textarea')];

function notice(text, error = false) {
  result.classList.toggle('error', error);
  result.textContent = text;
}

function normalizePhone(value) {
  const number = value.replace(/[٠-٩۰-۹]/g, c => c.charCodeAt(0) % 16)
    .replace(/[\s()\u200e\u200f-]/g, '').replace(/^00/, '+');
  if (/^(?:\+?966|0)?5\d{8}$/.test(number)) return '+966' + number.slice(-9);
  return /^\+(?!966)[1-9]\d{7,14}$/.test(number) ? number : '';
}

form.addEventListener('input', event => {
  event.target.setCustomValidity('');
  notice('');
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  const data = {};
  for (const field of fields) {
    const phone = field.name === 'phone';
    data[field.name] = phone ? normalizePhone(field.value) : field.value.trim();
    if (!data[field.name]) {
      field.setCustomValidity(phone ? 'أدخل رقم جوال صحيحًا يبدأ بـ 05 أو برمز الدولة.' : 'يرجى تعبئة هذا الحقل.');
      field.reportValidity();
      return;
    }
  }
  if (!navigator.onLine) return notice('تحقق من اتصالك بالإنترنت ثم أعد الإرسال.', true);
  button.disabled = true;
  button.textContent = 'جارٍ الإرسال…';
  fields.forEach(field => field.readOnly = true);
  const timer = setTimeout(() => notice('بانتظار تأكيد الاستلام. تحقق من اتصالك واترك الصفحة مفتوحة.'), 10000);
  try {
    await import('/maintenance.js');
    const { getFirestore, collection, addDoc, serverTimestamp } =
      await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
    await addDoc(collection(getFirestore(), 'contact_messages'), {
      ...data, status: 'new', createdAt: serverTimestamp()
    });
    form.reset();
    notice('وصلت رسالتك إلى الجمعية. شكرًا لتواصلك معنا.');
  } catch {
    notice('تعذّر إرسال الرسالة. حاول مرة أخرى أو تواصل معنا عبر الهاتف.', true);
  } finally {
    clearTimeout(timer);
    fields.forEach(field => field.readOnly = false);
    button.disabled = false;
    button.textContent = 'إرسال الرسالة';
  }
});
button.disabled = false;
