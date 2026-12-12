export const searchKey = value => String(value ?? '').normalize('NFC').toLowerCase();
// Some input methods don't signal the start until the next key arrives.
const typingDelay = 215, compositionDelay = 250;

// The browser owns the draft, selection and IME marked range. Only publish a
// committed value. WebKit may send its final input on either side of compositionend.
export function bindSearch(input, apply) {
  let applied = input.value;
  let composing = false, ending = false, timer;
  const listeners = new AbortController();
  const listen = (type, fn) => input.addEventListener(type, fn, {signal:listeners.signal});

  function schedule(wait=compositionDelay) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      ending = false;
      if (composing || !input.isConnected || input.value === applied) return;
      applied = input.value;
      apply(applied);
    }, wait);
  }
  function begin() {
    composing = true;
    ending = false;
    clearTimeout(timer);
  }
  function edit(event) {
    if (composing || event.isComposing) {
      if (!ending) clearTimeout(timer);
      return;
    }
    const confirmed=!ending&&(event.type==='search'||event.inputType==='insertFromPaste'||event.inputType==='insertFromDrop');
    const wait=ending?compositionDelay:confirmed||!input.value?0:typingDelay;
    ending = false;
    schedule(wait);
  }
  listen('keydown',event=>{
    if(event.key==='Enter'&&!composing&&!ending&&!event.isComposing&&event.keyCode!==229)schedule(0);
  });
  listen('compositionstart', begin);
  listen('compositionupdate', begin);
  listen('compositionend', () => { composing = false; ending = true; schedule(); });
  listen('input', edit);
  listen('search', edit); // Native search-field clear on Safari.

  return {
    flush() {
      if(composing)return false;
      clearTimeout(timer);ending=false;
      if(input.value!==applied){applied=input.value;apply(applied)}
      return true;
    },
    reset(value = '') {
      clearTimeout(timer);
      composing = ending = false;
      applied = value;
      if (input.value !== value) input.value = value;
    },
    dispose() {
      clearTimeout(timer);
      listeners.abort();
    }
  };
}
