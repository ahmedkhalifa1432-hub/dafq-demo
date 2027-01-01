// أساس رسائل SMS: بنفتح تطبيق الرسائل بالنص جاهز، والإرسال بيتم بإيد المستخدم.
// مزود الإرسال التلقائي مقفول لحد ما يتعمل سيرفر وسيط واسم مرسل مسجل.
import { toWhatsAppNumber } from './whatsapp.js?v=629393f61049';

export const SMS_PROVIDER = null;

export function smsLink(phone, message) {
  return `sms:+${toWhatsAppNumber(phone)}?body=${encodeURIComponent(message)}`;
}

// العربي: 70 حرف للرسالة الواحدة، ولو أطول كل جزء 67. الإنجليزي: 160 ثم 153
export function smsParts(text) {
  const [one, many] = /[^\x00-\x7F]/.test(text) ? [70, 67] : [160, 153];
  return !text ? 0 : text.length <= one ? 1 : Math.ceil(text.length / many);
}
