/**
 * Share a picture through the device's share sheet (Instagram, WhatsApp, …), or download it where
 * sharing files isn't supported.
 *
 * Browsers only open the share sheet right after a tap. Drawing a picture can take longer than that
 * allowance (Chrome: about 5 seconds), so when the browser refuses for that reason the picture is
 * offered again in a toast whose button is a fresh tap.
 */
import { t } from '../i18n/index.js';
import { toast } from './toast.js';

/** Whether this browser can share image files at all (decides if a Share button is shown). */
export function canShareFiles(){
  try{
    return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }));
  }catch(e){ return false; }
}

/** Save a blob as a file through a temporary link. */
export function downloadBlob(blob, name){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/** The address people should land on: the site itself, without any #state. */
const siteURL = () => location.origin + location.pathname;

/**
 * Open the share sheet for one picture. Resolves to 'shared', 'cancelled' (the user closed the
 * sheet), 'offered' (the browser wanted a fresh tap; a toast offers it) or 'downloaded' (sharing
 * failed or isn't available, so the file was saved instead).
 */
export async function sharePicture(blob, name, text){
  const file = new File([blob], name, { type: blob.type || 'image/png' });
  const data = { files: [file], text: `${text} ${siteURL()}` };
  if(!canShareFiles() || !navigator.canShare(data)){ downloadBlob(blob, name); return 'downloaded'; }
  try{
    await navigator.share(data);
    return 'shared';
  }catch(e){
    if(e && e.name === 'AbortError') return 'cancelled';
    if(e && e.name === 'NotAllowedError'){
      toast(t('share.ready'), { label: t('share.button'), fn: () => navigator.share(data).catch(() => {}) }, 12000);
      return 'offered';
    }
    console.error(e);
    downloadBlob(blob, name);
    return 'downloaded';
  }
}
